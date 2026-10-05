import { createClient } from "@/lib/supabase/server";
import { requirePantalla } from "@/lib/current-user";
import type { Moneda } from "@/lib/types";
import { PlanillaClient, type FilaPlanilla, type SalidaOption } from "./PlanillaClient";

const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

function fechaCorta(iso: string) {
  const d = new Date(`${iso}T00:00:00`);
  return `${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}`;
}

interface PagoRow {
  id: string;
  monto: number | string;
  medio_pago: string;
  moneda: string | null;
  fecha: string;
}
interface ClienteRow {
  nombre: string;
  apellido: string;
  dni: string | null;
}
interface RpRow {
  id: string;
  precio: number | string;
  estado: string;
  es_responsable: boolean;
  clientes: ClienteRow | null;
  asientos: { numero: number } | null;
  pagos: PagoRow[] | null;
}
interface ReservaRow {
  id: string;
  reserva_pasajeros: RpRow[] | null;
}

export default async function PlanillaPage({
  searchParams,
}: {
  searchParams: Promise<{ servicio?: string | string[] }>;
}) {
  await requirePantalla("cobros");
  const supabase = await createClient();

  const { data: serviciosData } = await supabase
    .from("servicios")
    .select("id, origen, destino, fecha, moneda")
    .order("fecha", { ascending: false })
    .limit(100);
  const servicios = serviciosData ?? [];

  const salidas: SalidaOption[] = servicios.map((s) => ({
    id: s.id,
    label: `${fechaCorta(s.fecha)} · ${s.origen} → ${s.destino}`,
  }));

  const param = (await searchParams).servicio;
  const pedido = Array.isArray(param) ? param[0] : param;
  const servicio = servicios.find((s) => s.id === pedido) ?? servicios[0];

  let filas: FilaPlanilla[] = [];
  if (servicio) {
    // Una sola consulta anidada (servicio -> reservas -> pasajeros -> cliente,
    // asiento y pagos) en vez de una por tabla.
    const { data } = await supabase
      .from("reservas")
      .select(
        `id,
         reserva_pasajeros(id, precio, estado, es_responsable,
           clientes(nombre, apellido, dni),
           asientos(numero),
           pagos(id, monto, medio_pago, moneda, fecha))`,
      )
      .eq("servicio_id", servicio.id);

    const reservas = (data ?? []) as unknown as ReservaRow[];
    filas = reservas
      .flatMap((r) => (r.reserva_pasajeros ?? []).filter((rp) => rp.estado === "activo").map((rp) => ({ rp, reservaId: r.id })))
      .map(({ rp, reservaId }) => {
        const pagos = (rp.pagos ?? [])
          .map((p) => ({
            id: p.id,
            monto: Number(p.monto),
            medio: p.medio_pago,
            moneda: p.moneda as Moneda | null,
            fecha: p.fecha,
          }))
          .sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
        return {
          id: rp.id,
          reservaId,
          asiento: rp.asientos?.numero ?? 0,
          pasajero: rp.clientes ? `${rp.clientes.apellido}, ${rp.clientes.nombre}` : "—",
          dni: rp.clientes?.dni ?? "",
          esResponsable: rp.es_responsable,
          precio: Number(rp.precio),
          pagos,
        };
      })
      .sort((a, b) => a.asiento - b.asiento);
  }

  return (
    <PlanillaClient
      key={servicio?.id ?? "vacio"}
      salidas={salidas}
      servicioId={servicio?.id ?? null}
      servicioLabel={servicio ? `${servicio.origen} → ${servicio.destino} · ${fechaCorta(servicio.fecha)}` : ""}
      moneda={((servicio?.moneda as Moneda | null) ?? "ARS") as Moneda}
      filas={filas}
    />
  );
}
