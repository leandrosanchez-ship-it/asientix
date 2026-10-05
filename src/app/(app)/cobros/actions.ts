"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser, tienePermiso } from "@/lib/current-user";
import type { MedioPago, Moneda } from "@/lib/types";

function hoyArgentina() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
}

/**
 * Pago manual desde la planilla por salida: va a UN pasajero puntual (no se
 * reparte por reserva como registrarPago) y con la fecha que se elija, para
 * poder cargar cobros que ya se hicieron en otro momento.
 */
export async function agregarPagoManual(input: {
  reservaPasajeroId: string;
  monto: number;
  medioPago: MedioPago;
  moneda: Moneda | null;
  fecha: string; // YYYY-MM-DD
}) {
  const usuario = await getCurrentUser();
  if (!usuario || !usuario.agenciaId || !tienePermiso(usuario, "cobros")) throw new Error("No autorizado");
  if (!Number.isFinite(input.monto) || input.monto <= 0) throw new Error("El monto tiene que ser mayor a 0");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.fecha)) throw new Error("Fecha inválida");
  if (input.fecha > hoyArgentina()) throw new Error("La fecha del pago no puede ser futura");

  const supabase = await createClient();

  const { data: rp } = await supabase
    .from("reserva_pasajeros")
    .select("id, reserva_id, precio, estado")
    .eq("id", input.reservaPasajeroId)
    .single();
  if (!rp || rp.estado !== "activo") throw new Error("No se encontró el pasajero");

  const { data: pagosRp } = await supabase.from("pagos").select("monto").eq("reserva_pasajero_id", rp.id);
  const pagado = (pagosRp ?? []).reduce((s, p) => s + Number(p.monto), 0);
  const saldo = Number(rp.precio) - pagado;
  if (input.monto > saldo + 0.5) {
    throw new Error(`El monto supera el saldo de este pasajero (${Math.max(Math.round(saldo), 0).toLocaleString("es-AR")})`);
  }

  // Hoy: con la hora real. Otro día: mediodía de Argentina (15:00 UTC), para
  // que caiga en ese día calendario tanto en Caja como en Reportes.
  const fecha = input.fecha === hoyArgentina() ? new Date().toISOString() : `${input.fecha}T15:00:00Z`;

  const { error } = await supabase.from("pagos").insert({
    reserva_pasajero_id: rp.id,
    monto: Math.round(input.monto * 100) / 100,
    medio_pago: input.medioPago,
    moneda: input.medioPago === "efectivo" ? input.moneda : null,
    fecha,
  });
  if (error) throw new Error(error.message);

  // Si con esto toda la reserva quedó saldada, sus asientos en seña pasan a ocupado.
  const { data: rpsReserva } = await supabase
    .from("reserva_pasajeros")
    .select("id, asiento_id, precio")
    .eq("reserva_id", rp.reserva_id)
    .eq("estado", "activo");
  const ids = (rpsReserva ?? []).map((x) => x.id);
  const { data: pagosReserva } = await supabase.from("pagos").select("reserva_pasajero_id, monto").in("reserva_pasajero_id", ids);
  const pagadoPorRp = new Map<string, number>();
  (pagosReserva ?? []).forEach((p) =>
    pagadoPorRp.set(p.reserva_pasajero_id, (pagadoPorRp.get(p.reserva_pasajero_id) ?? 0) + Number(p.monto)),
  );
  const saldada = (rpsReserva ?? []).every((x) => Number(x.precio) - (pagadoPorRp.get(x.id) ?? 0) <= 0.5);
  if (saldada) {
    await supabase
      .from("asientos")
      .update({ estado: "ocupado" })
      .in("id", (rpsReserva ?? []).map((x) => x.asiento_id))
      .eq("estado", "pendiente");
  }

  await supabase.from("eventos_reserva").insert({
    reserva_id: rp.reserva_id,
    usuario_id: usuario.id,
    accion: "pago_registrado",
    detalle: { monto: input.monto, manual: true, fecha: input.fecha },
  });

  revalidatePath("/cobros");
  revalidatePath("/cobros/planilla");
  revalidatePath("/caja");
}

type Supa = Awaited<ReturnType<typeof createClient>>;

async function reservaSaldada(supabase: Supa, reservaId: string) {
  const { data: rps } = await supabase
    .from("reserva_pasajeros")
    .select("id, asiento_id, precio")
    .eq("reserva_id", reservaId)
    .eq("estado", "activo");
  const lista = rps ?? [];
  const { data: pagos } = await supabase
    .from("pagos")
    .select("reserva_pasajero_id, monto")
    .in("reserva_pasajero_id", lista.map((x) => x.id));
  const pagado = new Map<string, number>();
  (pagos ?? []).forEach((p) => pagado.set(p.reserva_pasajero_id, (pagado.get(p.reserva_pasajero_id) ?? 0) + Number(p.monto)));
  return {
    saldada: lista.every((x) => Number(x.precio) - (pagado.get(x.id) ?? 0) <= 0.5),
    asientoIds: lista.map((x) => x.asiento_id),
  };
}

// Solo toca los asientos si el cambio hizo que la reserva pasara de saldada a
// no saldada (vuelve a seña) o al revés (pasa a ocupado) — no corrige estados
// que ya venían desfasados de antes.
async function sincronizarAsientos(supabase: Supa, reservaId: string, eraSaldada: boolean) {
  const { saldada, asientoIds } = await reservaSaldada(supabase, reservaId);
  if (!eraSaldada && saldada) {
    await supabase.from("asientos").update({ estado: "ocupado" }).in("id", asientoIds).eq("estado", "pendiente");
  } else if (eraSaldada && !saldada) {
    await supabase.from("asientos").update({ estado: "pendiente" }).in("id", asientoIds).eq("estado", "ocupado");
  }
}

function fechaArgentina(iso: string) {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
}

async function cargarPagoPropio(supabase: Supa, pagoId: string) {
  const { data: pago } = await supabase.from("pagos").select("id, reserva_pasajero_id, monto, fecha").eq("id", pagoId).single();
  if (!pago) throw new Error("No se encontró el pago");
  const { data: rp } = await supabase
    .from("reserva_pasajeros")
    .select("id, reserva_id, precio")
    .eq("id", pago.reserva_pasajero_id)
    .single();
  if (!rp) throw new Error("No se encontró el pasajero de este pago");
  return { pago, rp };
}

export async function editarPago(input: {
  pagoId: string;
  monto: number;
  medioPago: MedioPago;
  moneda: Moneda | null;
  fecha: string; // YYYY-MM-DD
}) {
  const usuario = await getCurrentUser();
  if (!usuario || !usuario.agenciaId || !tienePermiso(usuario, "cobros")) throw new Error("No autorizado");
  if (!Number.isFinite(input.monto) || input.monto <= 0) throw new Error("El monto tiene que ser mayor a 0");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.fecha)) throw new Error("Fecha inválida");
  if (input.fecha > hoyArgentina()) throw new Error("La fecha del pago no puede ser futura");

  const supabase = await createClient();
  const { pago, rp } = await cargarPagoPropio(supabase, input.pagoId);

  const { data: otros } = await supabase.from("pagos").select("monto").eq("reserva_pasajero_id", rp.id).neq("id", pago.id);
  const otrosPagado = (otros ?? []).reduce((s, p) => s + Number(p.monto), 0);
  const maximo = Number(rp.precio) - otrosPagado;
  if (input.monto > maximo + 0.5) {
    throw new Error(`El monto supera lo que le falta a este pasajero (${Math.max(Math.round(maximo), 0).toLocaleString("es-AR")})`);
  }

  const { saldada: eraSaldada } = await reservaSaldada(supabase, rp.reserva_id);

  // Si no cambió el día, se conserva la hora original del pago.
  const cambio: Record<string, unknown> = {
    monto: Math.round(input.monto * 100) / 100,
    medio_pago: input.medioPago,
    moneda: input.medioPago === "efectivo" ? input.moneda : null,
  };
  if (input.fecha !== fechaArgentina(pago.fecha)) {
    cambio.fecha = input.fecha === hoyArgentina() ? new Date().toISOString() : `${input.fecha}T15:00:00Z`;
  }
  const { error } = await supabase.from("pagos").update(cambio).eq("id", pago.id);
  if (error) throw new Error(error.message);

  await sincronizarAsientos(supabase, rp.reserva_id, eraSaldada);
  await supabase.from("eventos_reserva").insert({
    reserva_id: rp.reserva_id,
    usuario_id: usuario.id,
    accion: "pago_registrado",
    detalle: { monto: input.monto, editado: true, montoAnterior: Number(pago.monto) },
  });

  revalidatePath("/cobros");
  revalidatePath("/cobros/planilla");
  revalidatePath("/caja");
}

export async function eliminarPago(input: { pagoId: string }) {
  const usuario = await getCurrentUser();
  if (!usuario || !usuario.agenciaId || !tienePermiso(usuario, "cobros")) throw new Error("No autorizado");

  const supabase = await createClient();
  const { pago, rp } = await cargarPagoPropio(supabase, input.pagoId);
  const { saldada: eraSaldada } = await reservaSaldada(supabase, rp.reserva_id);

  const { error } = await supabase.from("pagos").delete().eq("id", pago.id);
  if (error) throw new Error(error.message);

  await sincronizarAsientos(supabase, rp.reserva_id, eraSaldada);
  await supabase.from("eventos_reserva").insert({
    reserva_id: rp.reserva_id,
    usuario_id: usuario.id,
    accion: "pago_registrado",
    detalle: { monto: Number(pago.monto), eliminado: true },
  });

  revalidatePath("/cobros");
  revalidatePath("/cobros/planilla");
  revalidatePath("/caja");
}

export async function registrarPago(input: {
  reservaId: string;
  monto: number;
  medioPago: MedioPago;
  moneda: Moneda | null;
}) {
  const usuario = await getCurrentUser();
  if (!usuario || !usuario.agenciaId || !tienePermiso(usuario, "cobros")) throw new Error("No autorizado");
  if (!input.monto || input.monto <= 0) throw new Error("El monto tiene que ser mayor a 0");

  const supabase = await createClient();

  // La deuda es de la reserva completa, no de un pasajero suelto — se
  // recalcula todo desde la base (no se confía en un total mandado por el
  // cliente) y el monto se reparte proporcional a lo que le falta a cada
  // pasajero de la reserva, con el resto del redondeo en el último para
  // que la suma cierre exacto.
  const { data: rps } = await supabase
    .from("reserva_pasajeros")
    .select("id, asiento_id, precio")
    .eq("reserva_id", input.reservaId)
    .eq("estado", "activo");
  if (!rps || rps.length === 0) throw new Error("No se encontró la reserva");

  const rpIds = rps.map((rp) => rp.id);
  const { data: pagosData } = await supabase.from("pagos").select("reserva_pasajero_id, monto").in("reserva_pasajero_id", rpIds);
  const pagadoPorRp = new Map<string, number>();
  (pagosData ?? []).forEach((p) => {
    pagadoPorRp.set(p.reserva_pasajero_id, (pagadoPorRp.get(p.reserva_pasajero_id) ?? 0) + Number(p.monto));
  });

  const pendientes = rps
    .map((rp) => ({ rp, debe: Number(rp.precio) - (pagadoPorRp.get(rp.id) ?? 0) }))
    .filter((x) => x.debe > 0.01);
  const totalPendiente = pendientes.reduce((s, x) => s + x.debe, 0);
  if (pendientes.length === 0) throw new Error("Esta reserva ya está saldada");
  if (input.monto > totalPendiente + 0.5) {
    throw new Error(`El monto no puede superar el saldo pendiente (${Math.round(totalPendiente).toLocaleString("es-AR")})`);
  }

  let repartido = 0;
  const pagosRows = pendientes
    .map((x, idx) => {
      const esUltimo = idx === pendientes.length - 1;
      const monto = esUltimo
        ? Math.round((input.monto - repartido) * 100) / 100
        : Math.round(input.monto * (x.debe / totalPendiente) * 100) / 100;
      repartido += monto;
      return {
        reserva_pasajero_id: x.rp.id,
        monto,
        medio_pago: input.medioPago,
        moneda: input.medioPago === "efectivo" ? input.moneda : null,
      };
    })
    .filter((p) => p.monto > 0);

  if (pagosRows.length > 0) {
    const { error: pagoError } = await supabase.from("pagos").insert(pagosRows);
    if (pagoError) throw new Error(pagoError.message);
  }

  // Si con esto se saldó la reserva completa, todos sus asientos
  // "pendiente" (seña) pasan a "ocupado".
  if (input.monto >= totalPendiente - 0.5) {
    const asientoIds = rps.map((rp) => rp.asiento_id);
    await supabase.from("asientos").update({ estado: "ocupado" }).in("id", asientoIds).eq("estado", "pendiente");
  }

  await supabase.from("eventos_reserva").insert({
    reserva_id: input.reservaId,
    usuario_id: usuario.id,
    accion: "pago_registrado",
    detalle: { monto: input.monto },
  });

  revalidatePath("/cobros");
}
