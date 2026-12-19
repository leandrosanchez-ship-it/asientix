"use client";

import { useState } from "react";
import Link from "next/link";
import { EmbarqueFields } from "@/components/EmbarqueFields";
import type { Cliente, Moneda } from "@/lib/types";
import { formatMonto } from "@/lib/format";
export { habitacionLabel } from "@/lib/habitacion";

export interface GrupoInfo {
  cantidad: number;
  asientos: number[];
  responsableNombre: string | null;
  habitacionLabel: string | null;
}

export function SeatDetailModal({
  numero,
  cliente,
  saldo,
  precioTotal,
  moneda,
  embarque,
  onCambiarEmbarque,
  grupo,
  accent,
  servicioId,
  reservaPasajeroId,
  procesandoPago,
  generandoBoleto,
  onClose,
  onMarcarPagado,
  onDescargarBoleto,
  onReemplazarPasajero,
}: {
  numero: number;
  cliente: Cliente;
  saldo: number;
  precioTotal: number;
  moneda: Moneda;
  embarque: string;
  onCambiarEmbarque: (embarque: string) => void;
  grupo: GrupoInfo | null;
  accent: string;
  servicioId: string;
  reservaPasajeroId: string;
  procesandoPago?: boolean;
  generandoBoleto?: boolean;
  onClose: () => void;
  onMarcarPagado: () => void;
  onDescargarBoleto: () => void;
  onReemplazarPasajero: () => void;
}) {
  const pagado = saldo <= 0;
  const [nuevoEmbarque, setNuevoEmbarque] = useState(embarque);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-0 py-12">
      <div className="max-h-full w-[480px] overflow-y-auto rounded-2xl bg-white p-7 shadow-2xl">
        <div className="mb-[18px] flex items-start justify-between">
          <h2 className="text-[17px] font-extrabold text-ink">
            Asiento {numero} · Ficha del pasajero
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full border border-line text-ink-soft"
          >
            ✕
          </button>
        </div>

        {grupo && (
          <div className="mb-3.5 rounded-[10px] border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-3">
            <div className="text-[11px] font-bold uppercase text-[#1D4ED8]">
              Reserva grupal · {grupo.cantidad} asientos
            </div>
            <div className="mt-0.5 text-[13px] text-[#1E3A8A]">
              Asientos {grupo.asientos.join(", ")} · responsable:{" "}
              <strong>{grupo.responsableNombre ?? "—"}</strong>
            </div>
            {grupo.habitacionLabel && (
              <div className="mt-0.5 text-[13px] text-[#1E3A8A]">
                Hotel: <strong>Habitación {grupo.habitacionLabel}</strong>
              </div>
            )}
          </div>
        )}

        <div
          className="mb-[18px] flex items-center justify-between gap-3 rounded-[10px] px-4 py-3.5"
          style={{
            background: pagado ? "#DCFCE7" : "#FEF3C7",
            border: `1px solid ${pagado ? "#BBF0CE" : "#FBE0A0"}`,
          }}
        >
          <div>
            <div
              className="text-[11px] font-bold uppercase"
              style={{ color: pagado ? "#15803D" : "#92400E" }}
            >
              {pagado
                ? grupo
                  ? "Pagado en su totalidad · toda la reserva"
                  : "Pagado en su totalidad"
                : grupo
                  ? "Saldo pendiente de la reserva"
                  : "Saldo pendiente"}
            </div>
            <div className="mt-0.5 text-sm font-extrabold" style={{ color: pagado ? "#15803D" : "#92400E" }}>
              {pagado ? `${formatMonto(precioTotal, moneda)} · pasaje completo` : formatMonto(saldo, moneda)}
            </div>
          </div>
          {pagado ? (
            <button
              type="button"
              onClick={onDescargarBoleto}
              disabled={generandoBoleto}
              style={{ opacity: generandoBoleto ? 0.6 : 1 }}
              className="whitespace-nowrap rounded-lg border border-[#15803D] px-3.5 py-2 text-xs font-bold text-[#15803D] disabled:cursor-not-allowed"
            >
              {generandoBoleto ? "Generando…" : "Descargar boleto"}
            </button>
          ) : (
            <button
              type="button"
              onClick={onMarcarPagado}
              disabled={procesandoPago}
              style={{ background: accent, opacity: procesandoPago ? 0.6 : 1 }}
              className="whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-bold text-white disabled:cursor-not-allowed"
            >
              {procesandoPago ? "Guardando…" : "Marcar como pagado"}
            </button>
          )}
        </div>

        {!pagado && grupo && (
          <div className="-mt-3 mb-[18px] text-[11.5px] text-ink-faint">
            "Marcar como pagado" salda el saldo de los {grupo.cantidad} asientos de esta reserva, no solo este.
          </div>
        )}

        <div className="mb-2.5 text-[11px] font-bold uppercase tracking-wide" style={{ color: accent }}>
          Datos básicos
        </div>
        <div className="grid grid-cols-2 gap-2">
          <ReadField label="Nombre" value={cliente.nombre} />
          <ReadField label="Apellido" value={cliente.apellido} />
          <ReadField label="DNI" value={cliente.dni} />
          <ReadField label="Teléfono" value={cliente.telefono} />
        </div>

        <div className="mb-2.5 mt-[18px] text-[11px] font-bold uppercase tracking-wide" style={{ color: accent }}>
          Embarque
        </div>
        <EmbarqueFields key={reservaPasajeroId} value={embarque} onChange={setNuevoEmbarque} />
        {nuevoEmbarque.trim() !== embarque.trim() && (
          <button
            type="button"
            onClick={() => onCambiarEmbarque(nuevoEmbarque)}
            style={{ background: accent }}
            className="mt-2 rounded-lg px-3.5 py-2 text-xs font-bold text-white"
          >
            Guardar embarque
          </button>
        )}

        {(cliente.emerNombre || cliente.emerParentesco) && (
          <>
            <div className="mb-2.5 mt-[18px] text-[11px] font-bold uppercase tracking-wide" style={{ color: accent }}>
              Contacto de emergencia
            </div>
            <div className="grid grid-cols-2 gap-2">
              <ReadField label="Nombre y apellido" value={cliente.emerNombre || "—"} />
              <ReadField label="Parentesco" value={cliente.emerParentesco || "—"} />
            </div>
          </>
        )}

        <div className="mt-[22px] flex gap-2">
          <button
            type="button"
            onClick={onReemplazarPasajero}
            className="flex-1 rounded-lg border border-line px-3.5 py-2.5 text-center text-xs font-bold text-ink-soft"
          >
            Reemplazar pasajero
          </button>
          <Link
            href={`/servicios/${servicioId}/pasajero/${reservaPasajeroId}`}
            className="flex-1 rounded-lg border border-[#F8C6C6] px-3.5 py-2.5 text-center text-xs font-bold text-[#B91C1C]"
          >
            Cancelar / reprogramar
          </Link>
        </div>
      </div>
    </div>
  );
}

function ReadField({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-[#F7F8F7] px-2.5 py-2">
      <div className="text-[10px] uppercase text-ink-faint">{label}</div>
      <div className="mt-0.5 text-[13px] font-semibold text-ink">{value}</div>
    </div>
  );
}
