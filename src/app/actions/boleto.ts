"use server";

import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/current-user";
import { ACCENT } from "@/lib/theme";
import { layoutDeServicio, tipoAsiento, type SeatCell } from "@/lib/seat-layout";
import { habitacionLabel as habitacionLabelFn } from "@/lib/habitacion";
import { regimenLabel } from "@/lib/regimen";
import { formatMonto } from "@/lib/format";
import type { Moneda } from "@/lib/types";
const INK = "#1C1F27";
const INK_SOFT = "#4B5563";
const INK_FAINT = "#6B7280";
const LINE = "#E3E5EA";

const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

function fechaLarga(iso: string) {
  const d = new Date(`${iso}T00:00:00`);
  return `${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}`;
}

// Plano del piso, vertical como el coche (frente arriba): casilleros grandes,
// con el número de butaca y el nombre de la escalera, el café o las puertas
// adentro. Sale de seat-layout.ts, la misma fuente que el mapa interactivo; las
// butacas del grupo van en color.
// El plano se estira hasta llenar la hoja: el alto de las filas sale del lugar
// que dejan los pasajeros y las observaciones, y el ancho acompaña. Por debajo
// del mínimo no se lee y conviene pasar de hoja.
const SEPARACION = 2.5;
const PASILLO = 10;
const ALTO_BUTACA_MAX = 46;
const ALTO_BUTACA_MIN = 8.5;
const EXTRA_PLANO = 45; // título del piso, lados y las barras de frente y fondo
const altoButaca = (filas: number, disponible: number) => Math.min(ALTO_BUTACA_MAX, (disponible - EXTRA_PLANO) / filas - 2);
const anchoButaca = (alto: number) => Math.min(34, Math.max(27, alto));
const anchoPlano = (butaca: number) => 4 * butaca + PASILLO + 4 * SEPARACION;

function dibujarPlano(
  doc: PDFKit.PDFDocument,
  rows: SeatCell[][],
  numerosDelGrupo: Set<number>,
  x: number,
  y: number,
  nombrePiso: string,
  alto: number,
  butaca: number,
) {
  const letra = Math.min(10, alto * 0.62);
  const total = anchoPlano(butaca);

  function centrado(texto: string, cx: number, cy: number, size: number, color: string) {
    doc.font("Helvetica-Bold").fontSize(size).fillColor(color);
    doc.text(texto, cx - doc.widthOfString(texto) / 2, cy - size * 0.38, { lineBreak: false });
  }
  function barra(texto: string, barraY: number) {
    doc.roundedRect(x, barraY, total, 10, 2.5).fillColor(ACCENT).fill();
    centrado(texto, x + total / 2, barraY + 5, 6.5, "#FFFFFF");
  }

  centrado(nombrePiso, x + total / 2, y + 4, 8, INK);
  centrado("CALLE", x + butaca + SEPARACION / 2, y + 15, 6.5, "#B4592A");
  centrado("VEREDA", x + total - butaca - SEPARACION / 2, y + 15, 6.5, "#B4592A");
  barra("FRENTE", y + 20);

  let curY = y + 33;
  rows.forEach((row) => {
    let curX = x;
    row.forEach((c) => {
      if (c.type === "gap") {
        curX += PASILLO + SEPARACION;
        return;
      }
      const ancho = c.wide ? butaca * 2 + SEPARACION : butaca;
      const cx = curX + ancho / 2;
      const cy = curY + alto / 2;
      if (c.type === "seat") {
        const propio = numerosDelGrupo.has(c.numero);
        doc.roundedRect(curX, curY, ancho, alto, 2.5).fillColor(propio ? ACCENT : "#E3E5EA").fill();
        centrado(String(c.numero), cx, cy, letra, propio ? "#FFFFFF" : "#4B5563");
      } else if (c.type === "amenity" && c.label) {
        doc.roundedRect(curX, curY, ancho, alto, 2.5).lineWidth(0.6).strokeColor("#B8BDC6").stroke();
        centrado(c.label, cx, cy, letra, "#4B5563");
      }
      curX += ancho + SEPARACION;
    });
    curY += alto + 2;
  });
  barra("FONDO", curY + 1);

  return curY + 11;
}

function slug(s: string) {
  return s
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export async function generarBoletoPdf(input: { reservaPasajeroId: string }) {
  const usuario = await getCurrentUser();
  if (!usuario) throw new Error("No autorizado");

  const supabase = await createClient();

  const { data: rp } = await supabase
    .from("reserva_pasajeros")
    .select("id, reserva_id, asiento_id, cliente_id, precio, es_responsable, embarque")
    .eq("id", input.reservaPasajeroId)
    .single();
  if (!rp) throw new Error("No se encontró la reserva de este pasajero");

  const { data: reserva } = await supabase
    .from("reservas")
    .select("id, servicio_id, habitacion_tipo, regimen_comida, codigo_validacion")
    .eq("id", rp.reserva_id)
    .single();
  if (!reserva) throw new Error("No se encontró la reserva");

  const { data: servicio } = await supabase
    .from("servicios")
    .select(
      "origen, destino, fecha, hora, tipo_coche, unidad, moneda, hotel_id, asistencia_id, coordinador_id, transporte_id, observaciones_ids, esquema, incluye_hotel, incluye_asistencia, incluye_excursion, excursion_observaciones, agencia_id",
    )
    .eq("id", reserva.servicio_id)
    .single();
  if (!servicio) throw new Error("No se encontró el servicio");

  const { data: agencia } = await supabase.from("agencias").select("nombre").eq("id", servicio.agencia_id).single();

  // Todo el grupo (mismos compañeros de reserva), no solo este pasajero.
  const { data: grupoRp } = await supabase
    .from("reserva_pasajeros")
    .select("id, asiento_id, cliente_id, precio, es_responsable, embarque")
    .eq("reserva_id", rp.reserva_id)
    .eq("estado", "activo")
    .order("es_responsable", { ascending: false });
  const grupo = grupoRp && grupoRp.length > 0 ? grupoRp : [rp];

  const asientoIds = grupo.map((g) => g.asiento_id);
  const clienteIds = grupo.map((g) => g.cliente_id);
  const [
    { data: asientosData },
    { data: clientesData },
    { data: hotel },
    { data: asistencia },
    { data: coordinador },
    { data: transporte },
    { data: obsData },
  ] = await Promise.all([
    supabase.from("asientos").select("id, numero, piso").in("id", asientoIds),
    supabase.from("clientes").select("id, nombre, apellido, dni").in("id", clienteIds),
    servicio.hotel_id
      ? supabase.from("hoteles").select("nombre, direccion").eq("id", servicio.hotel_id).single()
      : Promise.resolve({ data: null }),
    servicio.asistencia_id
      ? supabase
          .from("asistencias_viajero")
          .select("nombre, tope_cobertura_moneda, tope_cobertura_monto")
          .eq("id", servicio.asistencia_id)
          .single()
      : Promise.resolve({ data: null }),
    servicio.coordinador_id
      ? supabase.from("coordinadores").select("nombre, apellido, telefono").eq("id", servicio.coordinador_id).single()
      : Promise.resolve({ data: null }),
    servicio.transporte_id
      ? supabase.from("transportes").select("nombre").eq("id", servicio.transporte_id).single()
      : Promise.resolve({ data: null }),
    servicio.observaciones_ids?.length > 0
      ? supabase.from("observaciones").select("titulo, texto").in("id", servicio.observaciones_ids)
      : Promise.resolve({ data: [] }),
  ]);

  const { data: asientosServicio } = await supabase.from("asientos").select("numero, piso").eq("servicio_id", reserva.servicio_id);
  const layout = layoutDeServicio(
    servicio.tipo_coche,
    (asientosServicio ?? []).map((a) => ({ numero: a.numero as number, piso: a.piso as string })),
    servicio.esquema as number | null,
  );

  const asientoPorId = new Map((asientosData ?? []).map((a) => [a.id, a]));
  const clientePorId = new Map((clientesData ?? []).map((c) => [c.id, c]));

  const pasajeros = grupo
    .map((g) => {
      const cliente = clientePorId.get(g.cliente_id);
      const asiento = asientoPorId.get(g.asiento_id);
      if (!cliente || !asiento) return null;
      return {
        asiento: asiento.numero as number,
        // El tipo de butaca es el de ESTE asiento puntual (piso superior =
        // semi-cama, piso inferior = cama en la disposición real del coche),
        // no el `tipo_coche` genérico del servicio — un mismo servicio
        // "Ambos" puede vender asientos de los dos tipos en la misma salida.
        tipoAsiento: tipoAsiento(servicio.tipo_coche, asiento.piso),
        piso: asiento.piso as string,
        nombre: `${cliente.apellido}, ${cliente.nombre}`,
        dni: cliente.dni || "—",
        esResponsable: g.es_responsable,
        precio: Number(g.precio),
        embarque: (g.embarque as string | null) || null,
      };
    })
    .filter((p): p is NonNullable<typeof p> => p !== null)
    .sort((a, b) => a.asiento - b.asiento);

  const responsable = pasajeros.find((p) => p.esResponsable) ?? pasajeros[0];
  const precioTotal = pasajeros.reduce((s, p) => s + p.precio, 0);
  const moneda = (servicio.moneda as Moneda | null) ?? "ARS";
  const habitacionLabel = habitacionLabelFn(reserva.habitacion_tipo);
  const regimen = regimenLabel(reserva.regimen_comida);

  // El QR ahora codifica un link real a una página pública de verificación
  // (sin login) en vez del código pelado — quien lo escanea ve directamente
  // qué incluye la reserva, no solo un string sin sentido para un humano.
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://asientix.com.ar";
  const urlVerificacion = `${siteUrl}/verificar/${encodeURIComponent(reserva.codigo_validacion || reserva.id)}`;
  const qrDataUrl = await QRCode.toDataURL(urlVerificacion, {
    margin: 1,
    width: 240,
    color: { dark: "#1C1F27", light: "#FFFFFF" },
  });
  const qrBuffer = Buffer.from(qrDataUrl.split(",")[1], "base64");

  const chunks: Buffer[] = [];
  const doc = new PDFDocument({ size: "A5", margin: 32 });
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  const pageWidth = doc.page.width - 64;
  const limite = () => doc.page.height - doc.page.margins.bottom;

  // Cada bloque pide su alto antes de dibujarse: si no entra, pasa entero a la
  // hoja siguiente (con una referencia de la reserva arriba), en vez de partirse.
  function asegurar(alto: number) {
    if (doc.y + alto <= limite()) return;
    doc.addPage();
    doc
      .fillColor(INK_FAINT)
      .fontSize(7.5)
      .font("Helvetica-Bold")
      .text(`${servicio!.origen} -> ${servicio!.destino} · ${fechaLarga(servicio!.fecha)} · ${reserva!.codigo_validacion ?? ""} (continúa)`, 32, 32, {
        width: pageWidth,
      });
    doc.moveDown(0.8);
  }

  // Header
  const emitido = new Date().toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
  function dato(titulo: string, valor: string, x: number) {
    doc.fillColor(INK_FAINT).fontSize(7.5).font("Helvetica-Bold").text(titulo, x, 33, { width: 82, align: "right" });
    doc.fillColor(INK).fontSize(12).font("Helvetica-Bold").text(valor, x, 45, { width: 82, align: "right" });
  }
  dato("PRECIO TOTAL", formatMonto(precioTotal, moneda), 32 + pageWidth - 170);
  dato("EMITIDO", emitido, 32 + pageWidth - 82);
  doc.x = 32;
  doc.y = 32;

  doc.fillColor(INK_FAINT).fontSize(8).font("Helvetica-Bold").text(pasajeros.length > 1 ? "VOUCHER DE VIAJE · RESERVA GRUPAL" : "VOUCHER DE VIAJE", { characterSpacing: 0.5 });
  doc.moveDown(0.15);
  doc.fillColor(INK).fontSize(15).font("Helvetica-Bold").text(agencia?.nombre ?? "Asientix");
  doc.moveDown(0.6);

  // "→" (U+2192) no existe en WinAnsiEncoding (la única codificación que
  // soportan las fuentes estándar de pdfkit) — pdfkit lo reemplaza en
  // silencio por un glifo cualquiera de esa tabla, así salía "!'" en vez de
  // la flecha. "->" es ASCII puro, se ve bien en cualquier fuente.
  doc.fillColor(INK).fontSize(14).font("Helvetica-Bold").text(`${servicio.origen} -> ${servicio.destino}`);
  // El tipo de coche del servicio ("Ambos", por ejemplo) no dice qué butaca
  // compró cada pasajero — eso ahora se muestra por pasajero (Semi-Cama o
  // Cama según el piso real del asiento vendido), no acá arriba.
  doc.fillColor(INK_SOFT).fontSize(9).font("Helvetica").text(
    `${fechaLarga(servicio.fecha)} · Salida ${(servicio.hora ?? "").slice(0, 5)} hs${servicio.unidad ? " · " + servicio.unidad : ""}`,
  );
  doc.moveDown(0.7);

  // Pasajeros — cada fila usa un alto fijo (rowH) y todo se posiciona con
  // coordenadas explícitas relativas a `rowY0`, en vez de encadenar llamadas
  // a .text() que dependen de dónde haya quedado el cursor de la anterior —
  // eso es lo que producía superposiciones cuando una fila tenía RESPONSABLE
  // o un nombre largo.
  doc.fillColor(INK_FAINT).fontSize(8).font("Helvetica-Bold").text(`PASAJEROS (${pasajeros.length})`, { characterSpacing: 0.5 });
  doc.moveDown(0.3);
  // Con 4 o más pasajeros el embarque va al lado del DNI, así sigue entrando
  // todo en una hoja.
  const compacto = pasajeros.length >= 4;
  const rowH = compacto ? 30 : 42;
  pasajeros.forEach((p) => {
    asegurar(rowH + 4);
    const rowY0 = doc.y;

    doc.fillColor(ACCENT).roundedRect(32, rowY0, 28, 20, 4).fillOpacity(0.12).fill();
    doc.fillOpacity(1).fillColor(ACCENT).fontSize(10).font("Helvetica-Bold").text(String(p.asiento), 32, rowY0 + 6, {
      width: 28,
      align: "center",
    });

    const nombreWidth = p.esResponsable ? pageWidth - 38 - 92 : pageWidth - 38;
    doc.fillColor(INK).fontSize(11).font("Helvetica-Bold").text(p.nombre, 68, rowY0, { width: nombreWidth, lineBreak: false });
    const detalle = `DNI ${p.dni} · ${p.tipoAsiento}`;
    doc.fillColor(INK_SOFT).fontSize(8.5).font("Helvetica").text(detalle, 68, rowY0 + 14, { lineBreak: false });
    if (p.embarque) {
      // Dónde y a qué hora sube: es lo que el pasajero busca.
      const x = compacto ? 68 + doc.widthOfString(detalle) + 8 : 68;
      doc
        .fillColor(INK)
        .fontSize(compacto ? 8.5 : 10)
        .font("Helvetica-Bold")
        .text(`Embarque: ${p.embarque}`, x, rowY0 + (compacto ? 14 : 26), { width: 32 + pageWidth - x, height: 12, ellipsis: true });
    }

    if (p.esResponsable) {
      doc
        .fillColor("#92400E")
        .fontSize(7)
        .font("Helvetica-Bold")
        // "★" (U+2605) tampoco existe en WinAnsiEncoding — mismo problema
        // que la flecha de arriba, se mostraba como "&". "•" (bullet,
        // U+2022) sí está en esa tabla de caracteres.
        .text("• RESPONSABLE", 32 + pageWidth - 92, rowY0 + 2, { width: 92, align: "right" });
    }

    doc.y = rowY0 + rowH;
    doc
      .moveTo(32, doc.y)
      .lineTo(32 + pageWidth, doc.y)
      .strokeColor(LINE)
      .lineWidth(0.5)
      .stroke();
    doc.moveDown(0.25);
  });

  // Mini-mapa de ubicación — al margen de que la numeración de la butaca
  // pueda no coincidir con la del coche real que finalmente sale, esto
  // ubica el lugar por posición física (fila, lado, piso). Solo se dibuja
  // el/los piso(s) donde el grupo realmente tiene butacas.
  const numerosSuperior = new Set(pasajeros.filter((p) => p.piso === "superior").map((p) => p.asiento));
  const numerosInferior = new Set(pasajeros.filter((p) => p.piso === "inferior").map((p) => p.asiento));
  const pisos = [
    { nombre: "PISO SUPERIOR", rows: layout.superiorRows, numeros: numerosSuperior },
    { nombre: "PISO INFERIOR", rows: layout.inferiorRows, numeros: numerosInferior },
  ].filter((p) => p.numeros.size > 0);
  // Adicionales. Manda lo que el servicio INCLUYE: aunque todavía no se haya
  // elegido el proveedor, el pasajero tiene que ver que lo tiene (y su
  // habitación y régimen), con el nombre "a confirmar". Nunca van datos de
  // contacto del hotel ni de la asistencia: son proveedores de la agencia.
  type Caja = { titulo: string; principal: string; detalle?: string | null };
  const cajas: Caja[] = [];
  if (servicio.incluye_hotel || hotel) {
    const habitacion = [habitacionLabel ? "Habitación " + habitacionLabel : null, regimen].filter(Boolean).join(" · ");
    cajas.push({
      titulo: "HOTEL INCLUIDO",
      principal: [hotel?.nombre ?? "Hotel a confirmar", habitacion].filter(Boolean).join(" · "),
      detalle: hotel?.direccion,
    });
  }
  if (servicio.incluye_asistencia || asistencia) {
    const tope =
      asistencia?.tope_cobertura_monto && asistencia.tope_cobertura_moneda
        ? ` · Tope ${asistencia.tope_cobertura_moneda} ${Number(asistencia.tope_cobertura_monto).toLocaleString("es-AR")}`
        : "";
    cajas.push({ titulo: "ASISTENCIA AL VIAJERO INCLUIDA", principal: asistencia ? `${asistencia.nombre}${tope}` : "Cobertura a confirmar" });
  }
  if (servicio.incluye_excursion) {
    cajas.push({ titulo: "EXCURSIÓN INCLUIDA", principal: servicio.excursion_observaciones?.trim() || "Detalle a confirmar" });
  }
  const contactos = [
    coordinador ? `Coordinador: ${coordinador.apellido}, ${coordinador.nombre}${coordinador.telefono ? " · " + coordinador.telefono : ""}` : null,
    transporte ? `Transporte: ${transporte.nombre}` : null,
  ]
    .filter((x): x is string => !!x)
    .join("\n");
  const observaciones = obsData ?? [];
  const pie =
    contactos || (cajas.length === 0 && observaciones.length === 0 ? "Este servicio no incluye adicionales — solo el pasaje." : "");

  function altoCaja(c: Caja, w: number) {
    doc.fontSize(9).font("Helvetica-Bold");
    const altoPrincipal = doc.heightOfString(c.principal, { width: w - 16 });
    doc.fontSize(7.5).font("Helvetica");
    const altoDetalle = c.detalle ? doc.heightOfString(c.detalle, { width: w - 16 }) + 1 : 0;
    return 18 + altoPrincipal + altoDetalle;
  }
  function dibujarCaja(c: Caja, x: number, y: number, w: number) {
    const alto = altoCaja(c, w);
    doc.rect(x, y, w, alto).fillColor("#F4F5F7").fill();
    doc.fillColor(INK_FAINT).fontSize(7).font("Helvetica-Bold").text(c.titulo, x + 8, y + 6, { width: w - 16 });
    doc.fillColor(INK).fontSize(9).font("Helvetica-Bold").text(c.principal, x + 8, y + 15, { width: w - 16 });
    if (c.detalle) doc.fillColor(INK_SOFT).fontSize(7.5).font("Helvetica").text(c.detalle, x + 8, doc.y + 1, { width: w - 16 });
    return alto;
  }
  function altoPie(w: number) {
    if (!pie) return 0;
    doc.fontSize(8).font("Helvetica");
    return doc.heightOfString(pie, { width: w }) + 6;
  }
  function dibujarPie(x: number, y: number, w: number) {
    doc.fillColor(INK_SOFT).fontSize(8).font("Helvetica").text(pie, x, y + 2, { width: w });
  }
  function altoObservaciones() {
    if (observaciones.length === 0) return 0;
    let alto = 24;
    observaciones.forEach((o) => {
      doc.fontSize(8.5).font("Helvetica-Bold");
      alto += doc.heightOfString(o.titulo, { width: pageWidth });
      doc.fontSize(8).font("Helvetica");
      alto += doc.heightOfString(o.texto, { width: pageWidth }) + 4;
    });
    return alto;
  }

  // QR + código, en un recuadro que ocupa el alto que le den: apilado y grande
  // si hay lugar, o el QR a un costado si es bajo. pdfkit no pagina las
  // imágenes solo, por eso quien llama ya reservó el alto.
  const ALTO_MINIMO_QR = 90;
  let qrDibujado = false;
  function dibujarQr(x: number, y: number, w: number, h: number) {
    const codigo = reserva!.codigo_validacion || "—";
    const nota = "Al escanear se abre la página con los datos de la reserva, para validarla.";
    doc.roundedRect(x, y, w, h, 4).lineWidth(0.8).strokeColor("#DDE1E6").stroke();
    if (h >= 170) {
      const lado = Math.min(w - 30, h - 76, 165);
      const arriba = y + (h - (lado + 62)) / 2;
      const opciones = { width: w - 16, align: "center" as const };
      doc.fillColor(INK_FAINT).fontSize(7.5).font("Helvetica-Bold").text("VALIDACIÓN DE LA RESERVA", x + 8, arriba, opciones);
      doc.image(qrBuffer, x + (w - lado) / 2, arriba + 13, { width: lado, height: lado });
      doc.fillColor(INK).fontSize(11).font("Courier-Bold").text(codigo, x + 8, arriba + lado + 19, opciones);
      doc.fillColor(INK_FAINT).fontSize(7.5).font("Helvetica").text(nota, x + 8, arriba + lado + 35, opciones);
    } else {
      const lado = Math.min(h - 12, 100);
      const textoX = x + lado + 16;
      const textoAncho = w - lado - 24;
      const arriba = y + (h - 62) / 2;
      doc.image(qrBuffer, x + 6, y + (h - lado) / 2, { width: lado, height: lado });
      doc.fillColor(INK_FAINT).fontSize(7.5).font("Helvetica-Bold").text("VALIDACIÓN DE LA RESERVA", textoX, arriba, { width: textoAncho });
      // Courier mide 0,6 del cuerpo por letra: el código entra en un renglón.
      doc.fillColor(INK).fontSize(Math.min(10, textoAncho / (codigo.length * 0.6))).font("Courier-Bold").text(codigo, textoX, doc.y + 4, { width: textoAncho });
      doc.fillColor(INK_FAINT).fontSize(7.5).font("Helvetica").text(nota, textoX, doc.y + 4, { width: textoAncho });
    }
    qrDibujado = true;
  }

  // Lo que no entre al lado del plano sigue debajo, a todo el ancho.
  let pendientes = cajas;
  let piePendiente = !!pie;

  if (pisos.length > 0) {
    const filas = pisos[0].rows.length;
    const obs = altoObservaciones();
    const calcularAlto = () => {
      const conObservaciones = altoButaca(filas, limite() - doc.y - 4 - obs);
      return conObservaciones >= ALTO_BUTACA_MIN ? conObservaciones : altoButaca(filas, limite() - doc.y - 4);
    };
    let alto = calcularAlto();
    if (alto < ALTO_BUTACA_MIN) {
      asegurar(limite()); // no entra legible: pasa a otra hoja
      alto = calcularAlto();
    }
    const butaca = anchoButaca(alto);
    const y0 = doc.y + 4;
    const finPlano = dibujarPlano(doc, pisos[0].rows, pisos[0].numeros, 32, y0, pisos[0].nombre, alto, butaca);

    const colX = 32 + anchoPlano(butaca) + 14;
    const colW = 32 + pageWidth - colX;
    let y = y0;
    if (pisos[1]) {
      // El segundo piso se achica lo necesario para dejar lugar a lo demás.
      const resto = cajas.reduce((s, c) => s + altoCaja(c, colW) + 4, 0) + altoPie(colW) + ALTO_MINIMO_QR;
      const alto2 = Math.max(10, Math.min(alto, altoButaca(pisos[1].rows.length, finPlano - y0 - resto - 8)));
      y = dibujarPlano(doc, pisos[1].rows, pisos[1].numeros, colX + (colW - anchoPlano(butaca)) / 2, y0, pisos[1].nombre, alto2, butaca) + 8;
    }
    pendientes = [];
    for (const c of cajas) {
      if (pendientes.length === 0 && y + altoCaja(c, colW) <= finPlano) y += dibujarCaja(c, colX, y, colW) + 4;
      else pendientes.push(c);
    }
    if (pie && pendientes.length === 0 && y + altoPie(colW) <= finPlano) {
      dibujarPie(colX, y, colW);
      y += altoPie(colW);
      piePendiente = false;
    }
    // El QR estira la columna hasta el pie del plano: las dos terminan parejas.
    if (pendientes.length === 0 && !piePendiente && finPlano - y - 2 >= ALTO_MINIMO_QR) {
      dibujarQr(colX, y + 2, colW, finPlano - y - 2);
    }
    doc.y = finPlano + 8;
  }

  pendientes.forEach((c) => {
    asegurar(altoCaja(c, pageWidth) + 4);
    const y = doc.y;
    doc.y = y + dibujarCaja(c, 32, y, pageWidth) + 4;
  });
  if (piePendiente) {
    asegurar(altoPie(pageWidth));
    const y = doc.y;
    dibujarPie(32, y, pageWidth);
    doc.y = y + altoPie(pageWidth);
  }
  if (observaciones.length > 0) {
    asegurar(40);
    doc.fillColor(INK_FAINT).fontSize(7).font("Helvetica-Bold").text("OBSERVACIONES", 32, doc.y + 2, { characterSpacing: 0.5 });
    doc.moveDown(0.2);
    observaciones.forEach((o) => {
      doc.fontSize(8).font("Helvetica");
      asegurar(doc.heightOfString(o.texto, { width: pageWidth }) + 14);
      doc.fillColor(INK).fontSize(8.5).font("Helvetica-Bold").text(o.titulo, 32, doc.y, { width: pageWidth });
      doc.fillColor(INK_SOFT).fontSize(8).font("Helvetica").text(o.texto, 32, doc.y, { width: pageWidth });
      doc.y += 4;
    });
  }
  if (!qrDibujado) {
    asegurar(ALTO_MINIMO_QR + 4);
    // anclado al pie de la hoja, sin dejar un hueco debajo
    dibujarQr(32, limite() - ALTO_MINIMO_QR, pageWidth, ALTO_MINIMO_QR);
  }

  doc.end();
  const buffer = await done;

  const archivo =
    pasajeros.length > 1
      ? `boleto-grupal-${slug(responsable.nombre)}-asientos-${pasajeros.map((p) => p.asiento).join("-")}.pdf`
      : `boleto-${slug(responsable.nombre)}-asiento${responsable.asiento}.pdf`;

  return { base64: buffer.toString("base64"), filename: archivo };
}
