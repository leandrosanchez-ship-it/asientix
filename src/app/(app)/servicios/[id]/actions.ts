"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser, tienePermiso } from "@/lib/current-user";
import { limpiarDni, formatTelefonoWhatsapp, capitalizarPalabras } from "@/lib/format";
import { formatLugar } from "@/lib/embarque";
import type { PasajeroForm } from "./ReservationWizard";
import type { CobroInicial, RegimenComida, TipoHabitacion } from "@/lib/types";

export interface CrearReservaGrupalInput {
  servicioId: string;
  asientoIds: string[]; // mismo orden que `forms`
  forms: PasajeroForm[];
  responsableIdx: number;
  habitacionTipo: TipoHabitacion | null;
  regimenComida: RegimenComida | null;
  precioPasaje: number;
  codigoValidacion: string;
  cobro: CobroInicial;
}

export async function crearReservaGrupal(input: CrearReservaGrupalInput) {
  const usuario = await getCurrentUser();
  if (!usuario || !usuario.agenciaId || !tienePermiso(usuario, "salidas")) throw new Error("No autorizado");
  if (!input.precioPasaje || input.precioPasaje <= 0) {
    throw new Error("El precio del pasaje tiene que ser mayor a 0");
  }

  const supabase = await createClient();

  const { data: reserva, error: reservaError } = await supabase
    .from("reservas")
    .insert({
      agencia_id: usuario.agenciaId,
      servicio_id: input.servicioId,
      habitacion_tipo: input.habitacionTipo,
      regimen_comida: input.regimenComida,
      vendedor_id: usuario.id,
      codigo_validacion: input.codigoValidacion,
    })
    .select("id")
    .single();
  if (reservaError || !reserva) throw new Error(reservaError?.message ?? "No se pudo crear la reserva");

  // Se insertan pasajero por pasajero (no en bloque) para poder devolver, en el
  // mismo orden que `input.asientoIds`, los IDs reales de cada cliente/reserva_pasajero
  // creado — así el cliente puede reemplazar sus IDs optimistas locales por los
  // reales sin depender de que un insert masivo devuelva las filas en orden.
  const clienteIds: string[] = [];
  const reservaPasajeroIds: string[] = [];

  for (let idx = 0; idx < input.asientoIds.length; idx++) {
    const f = input.forms[idx];
    const datosCliente = {
      // Nombre, apellido, localidad y contacto de emergencia se guardan
      // siempre en Mayúscula Inicial por palabra, sin importar cómo se
      // haya tipeado ("MARIA GAETAN"/"maria gaetan" → "Maria Gaetan") —
      // pedido explícito para no depender de que quien carga los datos
      // use mayúsculas de forma consistente.
      nombre: capitalizarPalabras(f.nombre),
      apellido: capitalizarPalabras(f.apellido),
      dni: limpiarDni(f.dni),
      nacimiento: f.nacimiento || null,
      telefono: f.telefono ? formatTelefonoWhatsapp(f.telefono) : "",
      email: f.email.trim().toLowerCase(),
      localidad: capitalizarPalabras(f.localidad),
      emer_nombre: capitalizarPalabras(f.emerNombre),
      emer_telefono: f.emerTelefono ? formatTelefonoWhatsapp(f.emerTelefono) : "",
      emer_parentesco: f.emerParentesco,
      obra_social: f.obraSocial.trim(),
      obra_social_nro: f.obraSocialNro.trim(),
    };

    // Si se eligió un cliente ya cargado (búsqueda por DNI), se reutiliza su
    // fila — no se crea un duplicado — y de paso se actualiza con lo que
    // haya cambiado en el formulario.
    let clienteId: string;
    if (f.clienteIdExistente) {
      const { error: updateError } = await supabase
        .from("clientes")
        .update(datosCliente)
        .eq("id", f.clienteIdExistente)
        .eq("agencia_id", usuario.agenciaId);
      if (updateError) throw new Error(updateError.message);
      clienteId = f.clienteIdExistente;
    } else {
      const { data: cliente, error: clienteError } = await supabase
        .from("clientes")
        .insert({ agencia_id: usuario.agenciaId, ...datosCliente })
        .select("id")
        .single();
      if (clienteError || !cliente) throw new Error(clienteError?.message ?? "No se pudo crear el pasajero");
      clienteId = cliente.id;
    }

    const { data: rp, error: rpError } = await supabase
      .from("reserva_pasajeros")
      .insert({
        reserva_id: reserva.id,
        asiento_id: input.asientoIds[idx],
        cliente_id: clienteId,
        es_responsable: idx === input.responsableIdx,
        precio: input.precioPasaje,
        embarque: formatLugar(f.embarque),
      })
      .select("id")
      .single();
    if (rpError || !rp) throw new Error(rpError?.message ?? "No se pudo crear la reserva del pasajero");

    clienteIds.push(clienteId);
    reservaPasajeroIds.push(rp.id);
  }

  // El cobro es uno solo para toda la reserva grupal — se reparte
  // proporcionalmente entre los pasajeros, con el resto del redondeo en el
  // último para que la suma cierre exacto contra `cobro.montoAbonado`.
  if (input.cobro.montoAbonado > 0) {
    let montoRepartido = 0;
    const pagosRows = reservaPasajeroIds.map((rpId, idx) => {
      const esUltimo = idx === reservaPasajeroIds.length - 1;
      const monto = esUltimo
        ? Math.round((input.cobro.montoAbonado - montoRepartido) * 100) / 100
        : Math.round((input.cobro.montoAbonado / reservaPasajeroIds.length) * 100) / 100;
      montoRepartido += monto;
      return {
        reserva_pasajero_id: rpId,
        monto,
        medio_pago: input.cobro.medioPago,
        moneda: input.cobro.medioPago === "efectivo" ? input.cobro.moneda : null,
      };
    }).filter((p) => p.monto > 0);
    if (pagosRows.length > 0) {
      const { error: pagosError } = await supabase.from("pagos").insert(pagosRows);
      if (pagosError) throw new Error(pagosError.message);
    }
  }

  const precioTotalGrupo = input.precioPasaje * input.asientoIds.length;
  const saldoTotal = Math.max(precioTotalGrupo - input.cobro.montoAbonado, 0);
  const estadoAsiento = saldoTotal > 0 ? "pendiente" : "ocupado";

  const { error: asientosError } = await supabase
    .from("asientos")
    .update({ estado: estadoAsiento })
    .in("id", input.asientoIds);
  if (asientosError) throw new Error(asientosError.message);

  await supabase.from("eventos_reserva").insert({
    reserva_id: reserva.id,
    usuario_id: usuario.id,
    accion: "creada",
    detalle: {
      pasajeros: input.forms.map((f) => `${f.apellido}, ${f.nombre}`),
      cobro: input.cobro,
    },
  });

  revalidatePath(`/servicios/${input.servicioId}`);
  revalidatePath("/salidas");

  return { reservaId: reserva.id as string, clienteIds, reservaPasajeroIds };
}

export async function marcarPagado(input: { servicioId: string; reservaId: string }) {
  const usuario = await getCurrentUser();
  if (!usuario || !usuario.agenciaId || !tienePermiso(usuario, "salidas")) throw new Error("No autorizado");

  const supabase = await createClient();

  // La deuda de una reserva de varios asientos es del grupo entero, no de un
  // asiento suelto — se recalcula todo desde la base (no se confía en un
  // monto mandado por el cliente) y se salda lo que le falta a cada
  // pasajero de la reserva, no solo al que se tocó en el mapa.
  const { data: rps } = await supabase
    .from("reserva_pasajeros")
    .select("id, asiento_id, precio")
    .eq("reserva_id", input.reservaId)
    .eq("estado", "activo");
  if (!rps || rps.length === 0) return;

  const rpIds = rps.map((rp) => rp.id);
  const { data: pagosData } = await supabase.from("pagos").select("reserva_pasajero_id, monto").in("reserva_pasajero_id", rpIds);
  const pagadoPorRp = new Map<string, number>();
  (pagosData ?? []).forEach((p) => {
    pagadoPorRp.set(p.reserva_pasajero_id, (pagadoPorRp.get(p.reserva_pasajero_id) ?? 0) + Number(p.monto));
  });

  const pagosRows = rps
    .map((rp) => ({ reserva_pasajero_id: rp.id, monto: Math.round((Number(rp.precio) - (pagadoPorRp.get(rp.id) ?? 0)) * 100) / 100 }))
    .filter((p) => p.monto > 0)
    .map((p) => ({ ...p, medio_pago: "efectivo" as const }));

  if (pagosRows.length > 0) {
    const { error: pagoError } = await supabase.from("pagos").insert(pagosRows);
    if (pagoError) throw new Error(pagoError.message);
  }

  // Todos los asientos de la reserva que estaban "pendiente" (seña) pasan a "ocupado".
  const asientoIds = rps.map((rp) => rp.asiento_id);
  await supabase.from("asientos").update({ estado: "ocupado" }).in("id", asientoIds).eq("estado", "pendiente");

  await supabase.from("eventos_reserva").insert({
    reserva_id: input.reservaId,
    usuario_id: usuario.id,
    accion: "pago_registrado",
    detalle: { saldado_grupal: true, monto: pagosRows.reduce((s, p) => s + p.monto, 0) },
  });

  revalidatePath(`/servicios/${input.servicioId}`);
}

/**
 * Borra un servicio (salida) y todo lo que dependa de él. Solo admin/superadmin
 * — es destructivo e irreversible. El borrado en la base es un solo delete:
 * asientos/reservas ya tienen "on delete cascade" hacia servicios, y
 * reserva_pasajeros/pagos/eventos_reserva ya cascadean desde reservas/asientos
 * (ver supabase/migrations/0001_init.sql) — no hay que borrar tabla por tabla
 * a mano. Los clientes (personas) NO se borran, solo dejan de tener esta reserva.
 */
export async function eliminarServicio(servicioId: string) {
  const usuario = await getCurrentUser();
  if (!usuario || !usuario.agenciaId) throw new Error("No autorizado");
  if (usuario.rol !== "admin" && usuario.rol !== "superadmin") {
    throw new Error("Solo un administrador puede eliminar un servicio");
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("servicios")
    .delete()
    .eq("id", servicioId)
    .eq("agencia_id", usuario.agenciaId);
  if (error) throw new Error(error.message);

  revalidatePath("/salidas");
}

export interface ReemplazarPasajeroInput {
  servicioId: string;
  reservaPasajeroId: string;
  form: PasajeroForm;
}

/**
 * Cambia QUIÉN ocupa una butaca ya vendida sin tocar nada más — mismo
 * asiento, mismo precio, mismo historial de pagos (quedan tal cual, son de
 * la butaca, no de la persona) y misma reserva/grupo. El voucher se
 * "regenera" solo la próxima vez que se descarga: siempre lee el
 * cliente_id vigente de reserva_pasajeros, no guarda una copia vieja.
 */
export async function reemplazarPasajero(input: ReemplazarPasajeroInput) {
  const usuario = await getCurrentUser();
  if (!usuario || !usuario.agenciaId || !tienePermiso(usuario, "salidas")) throw new Error("No autorizado");

  const supabase = await createClient();
  const f = input.form;
  const datosCliente = {
    nombre: capitalizarPalabras(f.nombre),
    apellido: capitalizarPalabras(f.apellido),
    dni: limpiarDni(f.dni),
    nacimiento: f.nacimiento || null,
    telefono: f.telefono ? formatTelefonoWhatsapp(f.telefono) : "",
    email: f.email.trim().toLowerCase(),
    localidad: capitalizarPalabras(f.localidad),
    emer_nombre: capitalizarPalabras(f.emerNombre),
    emer_telefono: f.emerTelefono ? formatTelefonoWhatsapp(f.emerTelefono) : "",
    emer_parentesco: f.emerParentesco,
    obra_social: f.obraSocial.trim(),
    obra_social_nro: f.obraSocialNro.trim(),
  };

  // Mismo patrón que al reservar: si se buscó por DNI y ya existe, se
  // reutiliza (y actualiza) ese cliente en vez de crear uno nuevo.
  let clienteId: string;
  if (f.clienteIdExistente) {
    const { error } = await supabase.from("clientes").update(datosCliente).eq("id", f.clienteIdExistente).eq("agencia_id", usuario.agenciaId);
    if (error) throw new Error(error.message);
    clienteId = f.clienteIdExistente;
  } else {
    const { data: cliente, error } = await supabase
      .from("clientes")
      .insert({ agencia_id: usuario.agenciaId, ...datosCliente })
      .select("id")
      .single();
    if (error || !cliente) throw new Error(error?.message ?? "No se pudo crear el pasajero");
    clienteId = cliente.id;
  }

  const { data: rpAnterior } = await supabase
    .from("reserva_pasajeros")
    .select("reserva_id, cliente_id")
    .eq("id", input.reservaPasajeroId)
    .single();

  const { error: rpError } = await supabase
    .from("reserva_pasajeros")
    .update({ cliente_id: clienteId, embarque: formatLugar(f.embarque) })
    .eq("id", input.reservaPasajeroId);
  if (rpError) throw new Error(rpError.message);

  if (rpAnterior) {
    await supabase.from("eventos_reserva").insert({
      reserva_id: rpAnterior.reserva_id,
      usuario_id: usuario.id,
      accion: "pasajero_reemplazado",
      detalle: { pasajero_nuevo: `${f.apellido}, ${f.nombre}` },
    });
  }

  revalidatePath(`/servicios/${input.servicioId}`);
  return { clienteId };
}

/** Cambia dónde y a qué hora sube un pasajero ya vendido, sin tocar nada más. */
export async function cambiarEmbarque(input: { servicioId: string; reservaPasajeroId: string; embarque: string }) {
  const usuario = await getCurrentUser();
  if (!usuario || !usuario.agenciaId || !tienePermiso(usuario, "salidas")) throw new Error("No autorizado");
  const supabase = await createClient();
  const embarque = formatLugar(input.embarque);
  const { error } = await supabase.from("reserva_pasajeros").update({ embarque }).eq("id", input.reservaPasajeroId);
  if (error) throw new Error(error.message);
  revalidatePath(`/servicios/${input.servicioId}`);
  return { embarque };
}
