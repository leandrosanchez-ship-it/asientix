"use client";

import { Fragment, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { agregarPagoManual, editarPago, eliminarPago } from "../actions";
import { ACCENT } from "@/lib/theme";
import { formatMonto, parseArsMoney } from "@/lib/format";
import type { MedioPago, Moneda } from "@/lib/types";

export interface SalidaOption {
  id: string;
  label: string;
}

export interface PagoPlanilla {
  id: string;
  monto: number;
  medio: string;
  moneda: Moneda | null;
  fecha: string;
}

export interface FilaPlanilla {
  id: string;
  reservaId: string;
  asiento: number;
  pasajero: string;
  dni: string;
  esResponsable: boolean;
  precio: number;
  pagos: PagoPlanilla[];
}

const MEDIOS: { value: MedioPago; label: string }[] = [
  { value: "efectivo", label: "Efectivo" },
  { value: "transferencia", label: "Transferencia" },
  { value: "tarjeta", label: "Tarjeta" },
];

const MEDIO_CORTO: Record<string, string> = { efectivo: "Efvo", transferencia: "Transf", tarjeta: "Tarj" };

function hoyArgentina() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
}

function fechaArgentina(iso: string) {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
}

function fechaCorta(iso: string) {
  return new Date(iso).toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "America/Argentina/Buenos_Aires",
  });
}

const CELDA = "border border-line px-3 py-2 text-[12.5px]";
const CABECERA = "border border-line bg-app px-3 py-2 text-left text-[10.5px] font-bold uppercase tracking-wide text-ink-soft";

export function PlanillaClient({
  salidas,
  servicioId,
  servicioLabel,
  moneda,
  filas,
}: {
  salidas: SalidaOption[];
  servicioId: string | null;
  servicioLabel: string;
  moneda: Moneda;
  filas: FilaPlanilla[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [abierta, setAbierta] = useState<string | null>(null);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [fecha, setFecha] = useState(hoyArgentina());
  const [monto, setMonto] = useState("");
  const [medio, setMedio] = useState<MedioPago>("efectivo");
  const [monedaEfectivo, setMonedaEfectivo] = useState<Moneda>(moneda);
  const [error, setError] = useState<string | null>(null);

  const columnasPago = Math.max(3, ...filas.map((f) => f.pagos.length));
  const pagadoDe = (f: FilaPlanilla) => f.pagos.reduce((s, p) => s + p.monto, 0);

  const totalPrecio = filas.reduce((s, f) => s + f.precio, 0);
  const totalPagado = filas.reduce((s, f) => s + pagadoDe(f), 0);
  const totalSaldo = totalPrecio - totalPagado;

  function editar(f: FilaPlanilla, p: PagoPlanilla) {
    setAbierta(f.id);
    setEditandoId(p.id);
    setFecha(fechaArgentina(p.fecha));
    setMonto(String(p.monto));
    setMedio(p.medio as MedioPago);
    setMonedaEfectivo(p.moneda ?? moneda);
    setError(null);
  }

  function eliminar() {
    if (!editandoId) return;
    if (!window.confirm("¿Eliminar este pago? Esta acción no se puede deshacer.")) return;
    setError(null);
    startTransition(async () => {
      try {
        await eliminarPago({ pagoId: editandoId });
        setAbierta(null);
        setEditandoId(null);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error inesperado");
      }
    });
  }

  function abrir(f: FilaPlanilla) {
    setAbierta(f.id);
    setEditandoId(null);
    setFecha(hoyArgentina());
    setMonto(String(Math.max(Math.round(f.precio - pagadoDe(f)), 0)));
    setMedio("efectivo");
    setMonedaEfectivo(moneda);
    setError(null);
  }

  function guardar(f: FilaPlanilla) {
    const montoNum = parseArsMoney(monto);
    if (!montoNum || montoNum <= 0) {
      setError("Ingresá un monto mayor a 0.");
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const datos = { monto: montoNum, medioPago: medio, moneda: medio === "efectivo" ? monedaEfectivo : null, fecha };
        if (editandoId) await editarPago({ pagoId: editandoId, ...datos });
        else await agregarPagoManual({ reservaPasajeroId: f.id, ...datos });
        setAbierta(null);
        setEditandoId(null);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error inesperado");
      }
    });
  }

  return (
    <div>
      <div className="flex items-end justify-between gap-4 px-8 pt-7">
        <div>
          <Link href="/cobros" className="mb-2 inline-block text-xs font-bold text-accent">
            ← Volver a Cobros
          </Link>
          <h1 className="font-display text-[22px] font-extrabold text-ink">Planilla de pagos por salida</h1>
          <p className="mt-1 text-[13px] text-ink-soft">
            Todos los pasajeros de una salida con sus pagos. Podés sumar pagos a mano, con la fecha en que se hicieron.
          </p>
        </div>
        {salidas.length > 0 && (
          <div className="w-[340px] max-w-full">
            <div className="mb-1 text-[11px] uppercase tracking-wide text-ink-faint">Salida</div>
            <select
              value={servicioId ?? ""}
              onChange={(e) => router.push(`/cobros/planilla?servicio=${e.target.value}`)}
              className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-[13px] font-semibold outline-none focus:border-accent"
            >
              {salidas.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {salidas.length === 0 ? (
        <div className="mx-8 mt-6 rounded-2xl border border-line bg-white px-6 py-11 text-center text-[13px] text-ink-soft">
          Todavía no hay salidas cargadas.
        </div>
      ) : (
        <div className="px-8 py-5">
          <div className="mb-2 text-[13px] font-bold text-ink">
            {servicioLabel} · <span className="font-semibold text-ink-soft">{moneda === "USD" ? "Dólares (US$)" : "Pesos ($)"}</span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-line bg-white">
            <table className="w-full border-collapse tabular-nums">
              <thead className="sticky top-0">
                <tr>
                  <th className={CABECERA}>Asiento</th>
                  <th className={CABECERA}>Pasajero</th>
                  <th className={CABECERA}>DNI</th>
                  <th className={`${CABECERA} text-right`}>Precio</th>
                  {Array.from({ length: columnasPago }, (_, i) => (
                    <th key={i} className={CABECERA}>
                      Pago {i + 1}
                    </th>
                  ))}
                  <th className={`${CABECERA} text-right`}>Pagado</th>
                  <th className={`${CABECERA} text-right`}>Saldo</th>
                  <th className={CABECERA} />
                </tr>
              </thead>
              <tbody>
                {filas.map((f, idx) => {
                  const pagado = pagadoDe(f);
                  const saldo = f.precio - pagado;
                  const saldado = saldo <= 0.5;
                  return (
                    <Fragment key={f.id}>
                      <tr className={idx % 2 === 1 ? "bg-[#FAFBFA]" : ""}>
                        <td className={`${CELDA} font-bold text-ink`}>{f.asiento}</td>
                        <td className={`${CELDA} font-semibold text-ink`}>
                          {f.esResponsable ? "★ " : ""}
                          {f.pasajero}
                        </td>
                        <td className={`${CELDA} text-ink-soft`}>{f.dni || "—"}</td>
                        <td className={`${CELDA} text-right`}>{formatMonto(f.precio, moneda)}</td>
                        {Array.from({ length: columnasPago }, (_, i) => {
                          const p = f.pagos[i];
                          return (
                            <td key={i} className={`${CELDA} whitespace-nowrap`}>
                              {p ? (
                                <div>
                                  <span className="font-bold text-ink">{formatMonto(p.monto, moneda)}</span>
                                  <button
                                    type="button"
                                    title="Editar o eliminar este pago"
                                    onClick={() => editar(f, p)}
                                    className="ml-1.5 text-[11px] text-ink-faint hover:text-accent"
                                  >
                                    ✎
                                  </button>
                                  <div className="text-[10.5px] text-ink-faint">
                                    {fechaCorta(p.fecha)} · {MEDIO_CORTO[p.medio] ?? p.medio}
                                    {p.medio === "efectivo" && p.moneda && p.moneda !== moneda ? ` (${p.moneda})` : ""}
                                  </div>
                                </div>
                              ) : null}
                            </td>
                          );
                        })}
                        <td className={`${CELDA} text-right font-bold text-ink`}>{formatMonto(pagado, moneda)}</td>
                        <td
                          className={`${CELDA} text-right font-bold`}
                          style={{ color: saldado ? "#15803D" : "#B91C1C", background: saldado ? "#F0FDF4" : "#FEF2F2" }}
                        >
                          {saldado ? "Saldado" : formatMonto(saldo, moneda)}
                        </td>
                        <td className={`${CELDA} whitespace-nowrap`}>
                          {!saldado && (
                            <button
                              type="button"
                              onClick={() => (abierta === f.id ? setAbierta(null) : abrir(f))}
                              style={{ color: ACCENT, borderColor: ACCENT }}
                              className="rounded-md border bg-white px-2.5 py-1 text-[11.5px] font-bold"
                            >
                              {abierta === f.id ? "Cerrar" : "+ Pago"}
                            </button>
                          )}
                        </td>
                      </tr>

                      {abierta === f.id && (
                        <tr className="bg-[#F2F9F9]">
                          <td colSpan={columnasPago + 7} className="border border-line px-3 py-3">
                            <div className="flex flex-wrap items-end gap-3">
                              <div className="text-[12px] font-bold text-ink">
                                {editandoId ? "Editar pago" : "Nuevo pago"} · {f.pasajero} (asiento {f.asiento})
                              </div>
                              <label className="text-[11px] text-ink-soft">
                                Fecha
                                <input
                                  type="date"
                                  value={fecha}
                                  max={hoyArgentina()}
                                  onChange={(e) => setFecha(e.target.value)}
                                  className="mt-0.5 block rounded-md border border-line bg-white px-2 py-1.5 text-[12.5px] outline-none focus:border-accent"
                                />
                              </label>
                              <label className="text-[11px] text-ink-soft">
                                Monto ({moneda === "USD" ? "US$" : "$"})
                                <input
                                  value={monto}
                                  onChange={(e) => setMonto(e.target.value)}
                                  className="mt-0.5 block w-[120px] rounded-md border border-line bg-white px-2 py-1.5 text-[12.5px] outline-none focus:border-accent"
                                />
                              </label>
                              <label className="text-[11px] text-ink-soft">
                                Medio
                                <select
                                  value={medio}
                                  onChange={(e) => setMedio(e.target.value as MedioPago)}
                                  className="mt-0.5 block rounded-md border border-line bg-white px-2 py-1.5 text-[12.5px] outline-none focus:border-accent"
                                >
                                  {MEDIOS.map((m) => (
                                    <option key={m.value} value={m.value}>
                                      {m.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              {medio === "efectivo" && (
                                <label className="text-[11px] text-ink-soft">
                                  Billetes en
                                  <select
                                    value={monedaEfectivo}
                                    onChange={(e) => setMonedaEfectivo(e.target.value as Moneda)}
                                    className="mt-0.5 block rounded-md border border-line bg-white px-2 py-1.5 text-[12.5px] outline-none focus:border-accent"
                                  >
                                    <option value="ARS">Pesos</option>
                                    <option value="USD">Dólares</option>
                                  </select>
                                </label>
                              )}
                              <button
                                type="button"
                                onClick={() => guardar(f)}
                                disabled={isPending}
                                style={{ background: ACCENT }}
                                className="rounded-md px-3.5 py-2 text-[12px] font-bold text-white disabled:opacity-55"
                              >
                                {isPending ? "Guardando…" : editandoId ? "Guardar cambios" : "Guardar pago"}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setAbierta(null);
                                  setEditandoId(null);
                                }}
                                disabled={isPending}
                                className="rounded-md border border-line bg-white px-3.5 py-2 text-[12px] font-bold text-ink-soft"
                              >
                                Cancelar
                              </button>
                              {editandoId && (
                                <button
                                  type="button"
                                  onClick={eliminar}
                                  disabled={isPending}
                                  className="rounded-md border border-[#F8C6C6] bg-white px-3.5 py-2 text-[12px] font-bold text-[#B91C1C] disabled:opacity-55"
                                >
                                  Eliminar pago
                                </button>
                              )}
                            </div>
                            {error && <div className="mt-2 text-xs font-semibold text-red-600">{error}</div>}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}

                {filas.length === 0 && (
                  <tr>
                    <td colSpan={columnasPago + 7} className="border border-line px-5 py-10 text-center text-[13px] text-ink-faint">
                      Esta salida todavía no tiene pasajeros.
                    </td>
                  </tr>
                )}
              </tbody>
              {filas.length > 0 && (
                <tfoot>
                  <tr className="bg-app font-extrabold text-ink">
                    <td className={CELDA} colSpan={3}>
                      Totales ({filas.length} {filas.length === 1 ? "pasajero" : "pasajeros"})
                    </td>
                    <td className={`${CELDA} text-right`}>{formatMonto(totalPrecio, moneda)}</td>
                    <td className={CELDA} colSpan={columnasPago} />
                    <td className={`${CELDA} text-right`}>{formatMonto(totalPagado, moneda)}</td>
                    <td className={`${CELDA} text-right`} style={{ color: totalSaldo > 0.5 ? "#B91C1C" : "#15803D" }}>
                      {totalSaldo > 0.5 ? formatMonto(totalSaldo, moneda) : "Saldado"}
                    </td>
                    <td className={CELDA} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
