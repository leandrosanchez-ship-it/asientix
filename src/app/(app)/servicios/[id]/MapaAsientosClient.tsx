"use client";

import { useMemo, useState } from "react";
import type {
  Asiento,
  AsistenciaViajero,
  Cliente,
  CobroInicial,
  Hotel,
  Observacion,
  Pago,
  RegimenComida,
  Reserva,
  ReservaPasajero,
  Servicio,
  TipoHabitacion,
} from "@/lib/types";
import { layoutDeServicio } from "@/lib/seat-layout";
import { formatLugar } from "@/lib/embarque";
import { cambiarEmbarque } from "./actions";
import { SeatMap, type SeatVM } from "./SeatMap";
import { ReservationWizard, type PasajeroForm } from "./ReservationWizard";
import { SeatDetailModal, habitacionLabel, type GrupoInfo } from "./SeatDetailModal";
import { ReemplazarPasajeroModal } from "./ReemplazarPasajeroModal";
import { crearReservaGrupal, marcarPagado as marcarPagadoAction, reemplazarPasajero as reemplazarPasajeroAction } from "./actions";
import { descargarBoletoPdf } from "@/lib/descargar-boleto";
import { Toast } from "@/components/Toast";
import { limpiarDni, formatTelefonoWhatsapp, capitalizarPalabras } from "@/lib/format";
import { ACCENT } from "@/lib/theme";
const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

function formatFecha(iso: string) {
  const d = new Date(`${iso}T00:00:00`);
  return `${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}`;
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

let idCounter = 0;
function nextId(prefix: string) {
  idCounter += 1;
  return `${prefix}-${Date.now()}-${idCounter}`;
}

export function MapaAsientosClient({
  servicio,
  asientosIniciales,
  clientesIniciales,
  reservasIniciales,
  reservaPasajerosIniciales,
  pagosIniciales,
  hotel,
  asistencia,
  observaciones,
}: {
  servicio: Servicio;
  asientosIniciales: Asiento[];
  clientesIniciales: Cliente[];
  reservasIniciales: Reserva[];
  reservaPasajerosIniciales: ReservaPasajero[];
  pagosIniciales: Pago[];
  hotel: Hotel | null;
  asistencia: AsistenciaViajero | null;
  observaciones: Observacion[];
}) {
  const [asientos, setAsientos] = useState(asientosIniciales);
  const [clientes, setClientes] = useState(clientesIniciales);
  const [reservas, setReservas] = useState(reservasIniciales);
  const [reservaPasajeros, setReservaPasajeros] = useState(reservaPasajerosIniciales);
  const [pagos, setPagos] = useState<Pago[]>(pagosIniciales);

  const [floor, setFloor] = useState<"superior" | "inferior">("superior");
  const [cart, setCart] = useState<number[]>([]);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [modalNumero, setModalNumero] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // Evita que "Marcar como pagado" se dispare dos veces para la misma
  // reserva (doble clic, doble tap) mientras el pago anterior todavía está
  // en camino al servidor.
  const [pagosEnCurso, setPagosEnCurso] = useState<Set<string>>(new Set());
  const [generandoBoleto, setGenerandoBoleto] = useState(false);
  const [reemplazandoNumero, setReemplazandoNumero] = useState<number | null>(null);
  const [guardandoReemplazo, setGuardandoReemplazo] = useState(false);

  const clientesById = useMemo(() => new Map(clientes.map((c) => [c.id, c])), [clientes]);
  const rpByAsientoId = useMemo(
    () => new Map(reservaPasajeros.map((rp) => [rp.asientoId, rp])),
    [reservaPasajeros],
  );
  const reservasById = useMemo(() => new Map(reservas.map((r) => [r.id, r])), [reservas]);

  const seatsByNumero = useMemo(() => {
    const map = new Map<number, SeatVM>();
    asientos.forEach((asiento) => {
      const rp = rpByAsientoId.get(asiento.id);
      const cliente = rp ? clientesById.get(rp.clienteId) ?? null : null;
      map.set(asiento.numero, { asiento, cliente, esResponsable: rp?.esResponsable ?? false });
    });
    return map;
  }, [asientos, rpByAsientoId, clientesById]);

  function pagadoDe(reservaPasajeroId: string) {
    return pagos
      .filter((p) => p.reservaPasajeroId === reservaPasajeroId)
      .reduce((sum, p) => sum + p.monto, 0);
  }

  function onCambiarEmbarque(reservaPasajeroId: string, texto: string) {
    cambiarEmbarque({ servicioId: servicio.id, reservaPasajeroId, embarque: texto })
      .then(({ embarque }) => {
        setReservaPasajeros((prev) => prev.map((x) => (x.id === reservaPasajeroId ? { ...x, embarque } : x)));
        setToast("✓ Embarque actualizado");
      })
      .catch((e) => setToast(`✕ No se pudo cambiar el embarque: ${e instanceof Error ? e.message : "error"}`));
  }

  const layout = useMemo(() => layoutDeServicio(servicio.tipoCoche, asientos, servicio.esquema), [servicio.tipoCoche, asientos, servicio.esquema]);
  const superiorLibres = layout.superiorIds.filter((n) => seatsByNumero.get(n)?.asiento.estado === "libre").length;
  const inferiorLibres = layout.inferiorIds.filter((n) => seatsByNumero.get(n)?.asiento.estado === "libre").length;
  const superiorSena = layout.superiorIds.filter((n) => seatsByNumero.get(n)?.asiento.estado === "pendiente").length;
  const inferiorSena = layout.inferiorIds.filter((n) => seatsByNumero.get(n)?.asiento.estado === "pendiente").length;

  // Totales del encabezado: del SERVICIO completo (los dos pisos juntos), no
  // solo del piso que se está mirando — la seña se sacó de acá y se ve
  // desglosada por piso más abajo, al lado de cada pestaña.
  const totalGeneral = asientos.length;
  const ocupadosGeneral = asientos.filter((a) => a.estado === "ocupado").length;
  const libresGeneral = asientos.filter((a) => a.estado === "libre").length;

  const cartSet = useMemo(() => new Set(cart), [cart]);

  function onSeatClick(numero: number) {
    const seat = seatsByNumero.get(numero);
    if (!seat) return;
    if (seat.asiento.estado === "libre") {
      setCart((prev) => (prev.includes(numero) ? prev.filter((n) => n !== numero) : [...prev, numero]));
    } else {
      setModalNumero(numero);
    }
  }

  function onWizardFinish(
    forms: PasajeroForm[],
    responsableIdx: number,
    habitacionTipo: TipoHabitacion | null,
    regimenComida: RegimenComida | null,
    cobro: CobroInicial,
    precioPasajeUsado: number,
  ) {
    const reservaId = nextId("reserva");
    const codigoValidacion = `AXT-${slug(servicio.destino).slice(0, 3).toUpperCase()}${servicio.fecha.replace(/-/g, "")}-${nextId("").slice(-5).toUpperCase()}`;

    const nuevaReserva: Reserva = {
      id: reservaId,
      agenciaId: servicio.agenciaId,
      servicioId: servicio.id,
      habitacionTipo,
      regimenComida,
      vendedorId: null, // lo fija el server action con el usuario logueado
      codigoValidacion,
    };

    // El cobro es uno solo por toda la reserva grupal — se reparte
    // proporcionalmente entre los pasajeros (todos con el mismo precio en la
    // práctica), con el resto del redondeo cargado al último para que la
    // suma cierre exacto contra `cobro.montoAbonado`. `precioPasajeUsado` es
    // el precio del servicio, o el que se cargó al vender si no tenía uno fijo.
    const precioTotalGrupo = precioPasajeUsado * cart.length;
    const saldoTotal = Math.max(precioTotalGrupo - cobro.montoAbonado, 0);
    const estadoAsiento: "ocupado" | "pendiente" = saldoTotal > 0 ? "pendiente" : "ocupado";

    const nuevosClientes: Cliente[] = [];
    const nuevosRP: ReservaPasajero[] = [];
    const nuevosPagos: Pago[] = [];
    const asientoIds: string[] = [];
    let montoRepartido = 0;

    cart.forEach((numero, idx) => {
      const form = forms[idx];
      const asiento = seatsByNumero.get(numero)!.asiento;
      const clienteId = nextId("cliente");
      const rpId = nextId("rp");
      asientoIds.push(asiento.id);
      nuevosClientes.push({
        id: clienteId,
        agenciaId: servicio.agenciaId,
        ...form,
        // Mismo formateo que aplica el server action al guardar — así la
        // vista optimista ya muestra "Maria Gaetan" y no cambia de golpe
        // cuando se recarga la página.
        nombre: capitalizarPalabras(form.nombre),
        apellido: capitalizarPalabras(form.apellido),
        localidad: capitalizarPalabras(form.localidad),
        emerNombre: capitalizarPalabras(form.emerNombre),
        email: form.email.trim().toLowerCase(),
        dni: limpiarDni(form.dni),
        telefono: form.telefono ? formatTelefonoWhatsapp(form.telefono) : "",
        emerTelefono: form.emerTelefono ? formatTelefonoWhatsapp(form.emerTelefono) : "",
      });
      nuevosRP.push({
        id: rpId,
        reservaId,
        asientoId: asiento.id,
        clienteId,
        esResponsable: idx === responsableIdx,
        precio: precioPasajeUsado,
        embarque: formatLugar(form.embarque),
      });

      if (cobro.montoAbonado > 0) {
        const esUltimo = idx === cart.length - 1;
        const montoPasajero = esUltimo
          ? Math.round((cobro.montoAbonado - montoRepartido) * 100) / 100
          : Math.round((cobro.montoAbonado / cart.length) * 100) / 100;
        montoRepartido += montoPasajero;
        if (montoPasajero > 0) {
          nuevosPagos.push({
            id: nextId("pago"),
            reservaPasajeroId: rpId,
            monto: montoPasajero,
            medioPago: cobro.medioPago,
            moneda: cobro.moneda,
            fecha: new Date().toISOString(),
          });
        }
      }
    });

    setClientes((prev) => [...prev, ...nuevosClientes]);
    setReservas((prev) => [...prev, nuevaReserva]);
    setReservaPasajeros((prev) => [...prev, ...nuevosRP]);
    setPagos((prev) => [...prev, ...nuevosPagos]);
    setAsientos((prev) =>
      prev.map((a) => (cart.includes(a.numero) ? { ...a, estado: estadoAsiento } : a)),
    );

    setCart([]);
    setWizardOpen(false);

    const clienteIdsOptimistas = nuevosClientes.map((c) => c.id);
    const rpIdsOptimistas = nuevosRP.map((rp) => rp.id);

    crearReservaGrupal({
      servicioId: servicio.id,
      asientoIds,
      forms,
      responsableIdx,
      habitacionTipo,
      regimenComida,
      precioPasaje: precioPasajeUsado,
      codigoValidacion,
      cobro,
    })
      .then((real) => {
        // Reemplaza los IDs optimistas (locales) por los reales de Supabase,
        // para que acciones posteriores (ej. marcar como pagado) usen IDs válidos.
        setReservas((prev) =>
          prev.map((r) => (r.id === reservaId ? { ...r, id: real.reservaId } : r)),
        );
        setClientes((prev) =>
          prev.map((c) => {
            const i = clienteIdsOptimistas.indexOf(c.id);
            return i === -1 ? c : { ...c, id: real.clienteIds[i] };
          }),
        );
        setReservaPasajeros((prev) =>
          prev.map((rp) => {
            const i = rpIdsOptimistas.indexOf(rp.id);
            if (i === -1) return rp;
            return { ...rp, id: real.reservaPasajeroIds[i], reservaId: real.reservaId, clienteId: real.clienteIds[i] };
          }),
        );
        setPagos((prev) =>
          prev.map((p) => {
            const i = rpIdsOptimistas.indexOf(p.reservaPasajeroId);
            return i === -1 ? p : { ...p, reservaPasajeroId: real.reservaPasajeroIds[i] };
          }),
        );
      })
      .catch((e) => {
        setToast(`✕ No se pudo guardar la reserva en el servidor: ${e instanceof Error ? e.message : "error"}`);
      });
  }

  // La deuda de una reserva de varios asientos es del grupo entero, no de
  // un asiento suelto — si alguien abonó la mitad al reservar, "cuánto
  // falta" y "marcar como pagado" tienen que mirar la reserva completa,
  // no el asiento puntual que se tocó en el mapa.
  function datosGrupo(numero: number) {
    const seat = seatsByNumero.get(numero);
    const rp = seat && rpByAsientoId.get(seat.asiento.id);
    if (!rp) return { rpsDelGrupo: [] as ReservaPasajero[], total: 0, saldo: 0 };
    const rpsDelGrupo = reservaPasajeros.filter((x) => x.reservaId === rp.reservaId);
    const total = rpsDelGrupo.reduce((s, x) => s + x.precio, 0);
    const pagado = rpsDelGrupo.reduce((s, x) => s + pagadoDe(x.id), 0);
    return { rpsDelGrupo, total, saldo: Math.max(total - pagado, 0) };
  }

  function onMarcarPagado(numero: number) {
    const seat = seatsByNumero.get(numero);
    const rp = seat && rpByAsientoId.get(seat.asiento.id);
    if (!seat || !rp) return;
    if (pagosEnCurso.has(rp.reservaId)) return; // ya se está procesando este pago
    const { rpsDelGrupo, saldo } = datosGrupo(numero);
    if (saldo <= 0) return;

    setPagosEnCurso((prev) => new Set(prev).add(rp.reservaId));

    // Salda lo que le falta a cada pasajero del grupo (no un reparto
    // proporcional de un monto — cada uno paga exactamente lo suyo) y pasa
    // todos sus asientos de "pendiente" a "ocupado".
    const nuevosPagos: Pago[] = [];
    rpsDelGrupo.forEach((x) => {
      const debe = x.precio - pagadoDe(x.id);
      if (debe > 0) {
        nuevosPagos.push({
          id: nextId("pago"),
          reservaPasajeroId: x.id,
          monto: debe,
          medioPago: "efectivo",
          moneda: null,
          fecha: new Date().toISOString(),
        });
      }
    });
    setPagos((prev) => [...prev, ...nuevosPagos]);

    const asientoIdsGrupo = new Set(rpsDelGrupo.map((x) => x.asientoId));
    setAsientos((prev) =>
      prev.map((a) => (asientoIdsGrupo.has(a.id) && a.estado === "pendiente" ? { ...a, estado: "ocupado" } : a)),
    );

    marcarPagadoAction({
      servicioId: servicio.id,
      reservaId: rp.reservaId,
    })
      .catch((e) => {
        setToast(`✕ No se pudo guardar el pago en el servidor: ${e instanceof Error ? e.message : "error"}`);
      })
      .finally(() => {
        setPagosEnCurso((prev) => {
          const next = new Set(prev);
          next.delete(rp.reservaId);
          return next;
        });
      });
  }

  function grupoDe(numero: number): GrupoInfo | null {
    const seat = seatsByNumero.get(numero);
    const rp = seat && rpByAsientoId.get(seat.asiento.id);
    const reserva = rp && reservasById.get(rp.reservaId);
    if (!rp || !reserva) return null;

    const asientosDelGrupo = reservaPasajeros
      .filter((x) => x.reservaId === reserva.id)
      .map((x) => asientos.find((a) => a.id === x.asientoId)?.numero)
      .filter((n): n is number => n !== undefined)
      .sort((a, b) => a - b);

    if (asientosDelGrupo.length <= 1) return null;

    const responsableRP = reservaPasajeros.find((x) => x.reservaId === reserva.id && x.esResponsable);
    const responsableCliente = responsableRP && clientesById.get(responsableRP.clienteId);

    return {
      cantidad: asientosDelGrupo.length,
      asientos: asientosDelGrupo,
      responsableNombre: responsableCliente ? `${responsableCliente.nombre} ${responsableCliente.apellido}` : null,
      habitacionLabel: habitacionLabel(reserva.habitacionTipo),
    };
  }

  function onDescargarBoleto(numero: number) {
    const seat = seatsByNumero.get(numero);
    const rp = seat && rpByAsientoId.get(seat.asiento.id);
    if (!seat || !rp) return;
    if (generandoBoleto) return; // ya se está generando este mismo boleto
    setGenerandoBoleto(true);
    setToast("Generando boleto…");
    descargarBoletoPdf(rp.id)
      .then((filename) => setToast(`✓ Se descargó ${filename}`))
      .catch((e) => setToast(`✕ No se pudo generar el boleto: ${e instanceof Error ? e.message : "error"}`))
      .finally(() => setGenerandoBoleto(false));
  }

  function onConfirmarReemplazo(form: PasajeroForm) {
    if (reemplazandoNumero === null) return;
    const seat = seatsByNumero.get(reemplazandoNumero);
    const rp = seat && rpByAsientoId.get(seat.asiento.id);
    if (!seat || !rp) return;
    setGuardandoReemplazo(true);
    reemplazarPasajeroAction({ servicioId: servicio.id, reservaPasajeroId: rp.id, form })
      .then(({ clienteId }) => {
        // Mismo formateo que aplica el server action al guardar, para que
        // la vista optimista ya muestre el dato prolijo.
        const datosCliente = {
          agenciaId: servicio.agenciaId,
          nombre: capitalizarPalabras(form.nombre),
          apellido: capitalizarPalabras(form.apellido),
          dni: limpiarDni(form.dni),
          nacimiento: form.nacimiento || null,
          telefono: form.telefono ? formatTelefonoWhatsapp(form.telefono) : "",
          email: form.email.trim().toLowerCase(),
          localidad: capitalizarPalabras(form.localidad),
          emerNombre: capitalizarPalabras(form.emerNombre),
          emerTelefono: form.emerTelefono ? formatTelefonoWhatsapp(form.emerTelefono) : "",
          emerParentesco: form.emerParentesco,
          obraSocial: form.obraSocial,
          obraSocialNro: form.obraSocialNro,
        };
        setClientes((prev) => {
          const existe = prev.some((c) => c.id === clienteId);
          return existe
            ? prev.map((c) => (c.id === clienteId ? { ...c, ...datosCliente } : c))
            : [...prev, { id: clienteId, ...datosCliente }];
        });
        setReservaPasajeros((prev) =>
          prev.map((x) => (x.id === rp.id ? { ...x, clienteId, embarque: formatLugar(form.embarque) } : x)),
        );
        setToast(`✓ Se reemplazó el pasajero del asiento ${reemplazandoNumero}`);
        setReemplazandoNumero(null);
      })
      .catch((e) => setToast(`✕ No se pudo reemplazar el pasajero: ${e instanceof Error ? e.message : "error"}`))
      .finally(() => setGuardandoReemplazo(false));
  }

  const modalSeat = modalNumero !== null ? seatsByNumero.get(modalNumero) : null;
  const modalRP = modalSeat && rpByAsientoId.get(modalSeat.asiento.id);

  return (
    <div className="flex min-h-[calc(100vh-64px)] flex-col">
      <div className="flex items-center justify-between border-b border-line bg-white px-8 py-5">
        <div className="flex items-center gap-4">
          <div>
            <h1 className="text-[19px] font-extrabold text-ink">
              {servicio.origen} → {servicio.destino}
            </h1>
            <div className="mt-0.5 text-[13px] text-ink-soft">
              {formatFecha(servicio.fecha)} · {servicio.hora} hs · {servicio.tipoCoche} · {servicio.unidad}
            </div>
            {(hotel || asistencia || observaciones.length > 0 || servicio.precioPasaje === null) && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {hotel && <Badge>🏨 {hotel.nombre}</Badge>}
                {asistencia && <Badge>🛟 {asistencia.nombre}</Badge>}
                {observaciones.length > 0 && (
                  <Badge>
                    📋 {observaciones.length} observación{observaciones.length === 1 ? "" : "es"}
                  </Badge>
                )}
                {servicio.precioPasaje === null && (
                  <span className="rounded-full bg-[#FEF3C7] px-2.5 py-1 text-[11px] font-semibold text-[#92400E]">
                    💲 Sin precio fijo — se carga al vender
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="flex gap-2.5">
          <Stat label="Total" value={totalGeneral} bg="#F4F5F7" fg="#1C1F27" />
          <Stat label="Libres" value={libresGeneral} bg="#DCFCE7" fg="#15803D" />
          <Stat label="Ocupados" value={ocupadosGeneral} bg="#FEE2E2" fg="#B91C1C" />
        </div>
      </div>

      {toast && <Toast message={toast} onClose={() => setToast(null)} />}

      {cart.length > 0 && (
        <div className="flex items-center justify-between bg-[#1C1F27] px-8 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#2563EB] text-xs font-extrabold">
              {cart.length}
            </span>
            <span className="text-[13px] font-semibold">
              {cart.length === 1 ? "asiento" : "asientos"} seleccionado{cart.length === 1 ? "" : "s"} · asientos{" "}
              {cart.slice().sort((a, b) => a - b).join(", ")}
            </span>
          </div>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setCart([])}
              className="rounded-lg border border-[#3A3F4A] px-4 py-2 text-xs font-bold text-[#C7CBD1]"
            >
              Vaciar
            </button>
            <button
              type="button"
              onClick={() => setWizardOpen(true)}
              className="rounded-lg bg-[#2563EB] px-[18px] py-2 text-xs font-bold text-white"
            >
              Reservar
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center justify-center gap-2.5 border-b border-line bg-white px-8 py-3.5">
        <FloorTab active={floor === "superior"} onClick={() => setFloor("superior")}>
          Piso superior · {layout.superiorTipo === "Cama" ? "Cama" : "Semi cama"}{" "}
          <span className="opacity-75">
            ({superiorLibres} libres{superiorSena > 0 ? ` · ${superiorSena} seña` : ""})
          </span>
        </FloorTab>
        <FloorTab active={floor === "inferior"} onClick={() => setFloor("inferior")}>
          Piso inferior · Cama{" "}
          <span className="opacity-75">
            ({inferiorLibres} libres{inferiorSena > 0 ? ` · ${inferiorSena} seña` : ""})
          </span>
        </FloorTab>
      </div>

      <div className="flex flex-1 justify-center p-9">
        <SeatMap piso={floor} rows={floor === "superior" ? layout.superiorRows : layout.inferiorRows} seatsByNumero={seatsByNumero} cartSet={cartSet} onSeatClick={onSeatClick} accent={ACCENT} />
      </div>

      {wizardOpen && (
        <ReservationWizard
          cart={cart}
          precioPasaje={servicio.precioPasaje}
          monedaServicio={servicio.moneda}
          tiposHabitacionDisponibles={servicio.incluyeHotel ? servicio.tiposHabitacionDisponibles : []}
          onCancel={() => setWizardOpen(false)}
          onFinish={onWizardFinish}
        />
      )}

      {modalSeat && modalRP && modalSeat.cliente && (
        <SeatDetailModal
          numero={modalNumero!}
          cliente={modalSeat.cliente}
          saldo={datosGrupo(modalNumero!).saldo}
          precioTotal={datosGrupo(modalNumero!).total}
          moneda={servicio.moneda}
          embarque={modalRP.embarque}
          onCambiarEmbarque={(texto) => onCambiarEmbarque(modalRP.id, texto)}
          grupo={grupoDe(modalNumero!)}
          accent={ACCENT}
          servicioId={servicio.id}
          reservaPasajeroId={modalRP.id}
          procesandoPago={pagosEnCurso.has(modalRP.reservaId)}
          generandoBoleto={generandoBoleto}
          onClose={() => setModalNumero(null)}
          onMarcarPagado={() => onMarcarPagado(modalNumero!)}
          onDescargarBoleto={() => onDescargarBoleto(modalNumero!)}
          onReemplazarPasajero={() => setReemplazandoNumero(modalNumero!)}
        />
      )}

      {reemplazandoNumero !== null && (
        <ReemplazarPasajeroModal
          numero={reemplazandoNumero}
          accent={ACCENT}
          isPending={guardandoReemplazo}
          embarqueActual={rpByAsientoId.get(seatsByNumero.get(reemplazandoNumero)?.asiento.id ?? "")?.embarque ?? ""}
          onCancel={() => setReemplazandoNumero(null)}
          onConfirmar={onConfirmarReemplazo}
        />
      )}
    </div>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-full bg-[#F4F5F7] px-2.5 py-1 text-[11px] font-semibold text-ink-soft">
      {children}
    </span>
  );
}

function Stat({ label, value, bg, fg }: { label: string; value: number; bg: string; fg: string }) {
  return (
    <div style={{ background: bg, color: fg }} className="min-w-[76px] rounded-[10px] px-3.5 py-2 text-center">
      <div className="text-[17px] font-bold">{value}</div>
      <div className="mt-0.5 text-[10px] font-bold uppercase">{label}</div>
    </div>
  );
}

function FloorTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={active ? { background: ACCENT, color: "#fff" } : { color: "#6B7280" }}
      className={`rounded-[10px] px-[18px] py-2.5 text-[13px] font-bold ${active ? "" : "border border-line bg-white"}`}
    >
      {children}
    </button>
  );
}
