"use client";

import { useState } from "react";
import { separarEmbarque, unirEmbarque } from "@/lib/embarque";

/**
 * Lugar y horario de embarque de un pasajero, escritos a mano. Guarda su propio
 * estado mientras se escribe (así no se comen los espacios); para mostrar otro
 * pasajero hay que cambiarle la `key`.
 */
export function EmbarqueFields({ value, onChange }: { value: string; onChange: (embarque: string) => void }) {
  const [campos, setCampos] = useState(() => separarEmbarque(value));
  const cambiar = (nuevos: { lugar: string; hora: string }) => {
    setCampos(nuevos);
    onChange(unirEmbarque(nuevos.lugar, nuevos.hora));
  };
  const caja = "rounded-lg border border-line px-2.5 py-2 text-[13px] outline-none focus:border-accent";

  return (
    <div className="flex gap-2">
      <label className="min-w-0 flex-1">
        <span className="mb-1 block text-xs text-ink-soft">Lugar de embarque</span>
        <input
          value={campos.lugar}
          onChange={(e) => cambiar({ ...campos, lugar: e.target.value })}
          placeholder="Ej. Córdoba - Terminal"
          className={`${caja} w-full`}
        />
      </label>
      <label>
        <span className="mb-1 block text-xs text-ink-soft">Horario</span>
        <input
          type="time"
          value={campos.hora}
          onChange={(e) => cambiar({ ...campos, hora: e.target.value })}
          className={`${caja} w-[120px]`}
        />
      </label>
    </div>
  );
}
