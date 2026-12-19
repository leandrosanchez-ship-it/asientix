/**
 * El embarque de cada pasajero se escribe a mano (lugar y horario) y se guarda
 * en reserva_pasajeros.embarque como un solo texto: "Cordoba - 19:00 hs".
 */
export function unirEmbarque(lugar: string, hora: string): string {
  const l = lugar.trim();
  if (!hora) return l;
  return l ? `${l} - ${hora} hs` : `${hora} hs`;
}

export function separarEmbarque(texto: string | null | undefined): { lugar: string; hora: string } {
  const t = (texto ?? "").trim();
  const m = t.match(/^(?:(.*?)\s*-\s*)?([01]\d|2[0-3]):([0-5]\d)\s*hs$/i);
  return m ? { lugar: (m[1] ?? "").trim(), hora: `${m[2]}:${m[3]}` } : { lugar: t, hora: "" };
}

/**
 * Prolija un lugar sin pisar lo que ya venía bien escrito: "cosquin" y
 * "COSQUIN" -> "Cosquin", "la falda" -> "La Falda", "YPF" queda, y
 * "terminal de ómnibus" -> "Terminal de Ómnibus".
 */
export function formatLugar(s: string): string {
  return s
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((palabra, i) => {
      if (i > 0 && ["de", "del", "y", "hs"].includes(palabra.toLowerCase())) return palabra.toLowerCase();
      const esMinuscula = palabra === palabra.toLowerCase();
      const esMayusculaLarga = palabra === palabra.toUpperCase() && palabra.length > 3;
      if (!esMinuscula && !esMayusculaLarga) return palabra;
      return palabra.toLowerCase().replace(/(^|['-])\p{L}/gu, (m) => m.toUpperCase());
    })
    .join(" ");
}
