/**
 * Disposición física real del coche (misma que en el mockup original,
 * Main.dc.html). Única fuente de verdad: la usan tanto SeatMap.tsx (mapa
 * interactivo) como boleto.ts (mini-mapa de ubicación en el voucher impreso)
 * y la página pública de verificación, para que los tres coincidan siempre.
 */
export type SeatCell =
  | { type: "seat"; numero: number; wide?: boolean }
  | { type: "amenity"; label: string; wide?: boolean }
  | { type: "blank"; wide?: boolean }
  | { type: "gap" };

const s = (numero: number): SeatCell => ({ type: "seat", numero });
const sw = (numero: number): SeatCell => ({ type: "seat", numero, wide: true });
const a = (label: string, wide = false): SeatCell => ({ type: "amenity", label, wide });
const g = (): SeatCell => ({ type: "gap" });
const blank = (wide = false): SeatCell => ({ type: "blank", wide });

// Disposición base del piso superior (esquema 1) y del inferior. Los números
// de acá son los HISTÓRICOS (13 arriba a la izquierda): solo los usan los
// servicios viejos cuya butaca 1 está en el piso inferior (ver
// layoutDeServicio). Los servicios nuevos se renumeran desde 01 con numerar().
export const SUPERIOR_ROWS: SeatCell[][] = [
  [s(13), s(12), g(), s(10), s(11)],
  [s(15), s(14), g(), a("Escalera", true)],
  [s(17), s(16), g(), a("Café", true)],
  [s(19), s(18), g(), s(20), s(21)],
  [s(23), s(22), g(), s(24), s(25)],
  [s(27), s(26), g(), s(28), s(29)],
  [s(31), s(30), g(), s(32), s(33)],
  [s(35), s(34), g(), s(36), s(37)],
  [s(39), s(38), g(), s(40), s(41)],
  [s(43), s(42), g(), s(44), s(45)],
  [s(47), s(46), g(), s(48), s(49)],
  [s(51), s(50), g(), s(52), s(53)],
  [s(55), s(54), g(), s(60), s(59)],
];

export const INFERIOR_ROWS: SeatCell[][] = [
  [a("Puerta", true), g(), a("", true)],
  [a("TV", true), g(), a("Puerta", true)],
  [s(1), s(2), g(), sw(3)],
  [s(4), s(5), g(), sw(6)],
  [s(7), s(8), g(), sw(9)],
  [s(57), s(58), g(), sw(56)],
];

/**
 * Esquemas del piso superior (el inferior es siempre el mismo):
 *  1 — tal cual estaba: Escalera y Café en el lado Vereda, filas 2 y 3.
 *  2 — Escalera y Café bajan una fila (la de Café le saca el lugar a las
 *      butacas 20 y 21) y en el lugar donde estaba la Escalera quedan 2
 *      butacas extra (61 y 62). Mismo total de butacas que el esquema 1.
 *  3 — sin Escalera ni Café: esos 2 lugares pasan a ser 4 butacas (61 a 64).
 * Numeración (los tres esquemas): desde 01 en el piso superior, fila por fila
 * de izquierda a derecha hacia abajo, y el piso inferior sigue a continuación.
 *
 * El esquema se guarda en servicios.esquema (migración 0012): el 1 y el 2 tienen
 * las mismas butacas numeradas, así que no se pueden distinguir sin guardarlo.
 */
export type Esquema = 1 | 2 | 3;

export const ESQUEMAS: { value: Esquema; label: string; descripcion: string }[] = [
  { value: 1, label: "Esquema 1", descripcion: "Tal cual está hoy: Escalera y Café del lado Vereda." },
  {
    value: 2,
    label: "Esquema 2",
    descripcion: "2 butacas extra donde estaba la Escalera; Escalera y Café bajan una fila (y quitan 2 butacas).",
  },
  { value: 3, label: "Esquema 3", descripcion: "Sin Escalera ni Café: ese lugar pasa a ser 4 butacas más." },
];

function superiorRowsDe(esquema: Esquema): SeatCell[][] {
  if (esquema === 1) return SUPERIOR_ROWS;
  const rows = SUPERIOR_ROWS.map((r) => [...r]);
  if (esquema === 2) {
    rows[1] = [s(15), s(14), g(), s(61), s(62)];
    rows[2] = [s(17), s(16), g(), a("Escalera", true)];
    rows[3] = [s(19), s(18), g(), a("Café", true)];
  } else {
    rows[1] = [s(15), s(14), g(), s(61), s(62)];
    rows[2] = [s(17), s(16), g(), s(63), s(64)];
  }
  return rows;
}

function numerosDe(rows: SeatCell[][]): number[] {
  return rows.flatMap((r) => r.flatMap((c) => (c.type === "seat" ? [c.numero] : [])));
}

function numerar(rows: SeatCell[][], desde: number) {
  let n = desde;
  const numeradas = rows.map((row) => row.map((c): SeatCell => (c.type === "seat" ? { ...c, numero: n++ } : c)));
  return { rows: numeradas, siguiente: n };
}

export function layoutDe(esquema: Esquema) {
  const sup = numerar(superiorRowsDe(esquema), 1);
  const inf = numerar(INFERIOR_ROWS, sup.siguiente);
  return {
    superiorRows: sup.rows,
    inferiorRows: inf.rows,
    superiorIds: numerosDe(sup.rows),
    inferiorIds: numerosDe(inf.rows),
  };
}

/** Butacas del piso inferior, siempre las mismas (4 filas de 2 + 1). */
export const BUTACAS_PISO_INFERIOR = 12;

/**
 * "Todo cama": cada fila es 2 butacas del lado Calle + 1 ancha del lado
 * Vereda (igual que el piso inferior). `total` es la cantidad de butacas del
 * coche entero: 12 van abajo y el resto arriba; si sobran 1 o 2 en la última
 * fila, se completa de izquierda a derecha y el resto queda vacío.
 */
export function layoutCama(total: number) {
  const arriba = Math.max(total - BUTACAS_PISO_INFERIOR, 0);
  const llenas = Math.floor(arriba / 3);
  const resto = arriba % 3;
  const rows: SeatCell[][] = Array.from({ length: llenas }, () => [s(0), s(0), g(), sw(0)]);
  if (resto === 1) rows.push([s(0), blank(), g(), blank(true)]);
  if (resto === 2) rows.push([s(0), s(0), g(), blank(true)]);
  const sup = numerar(rows, 1);
  const inf = numerar(INFERIOR_ROWS, sup.siguiente);
  return {
    superiorRows: sup.rows,
    inferiorRows: inf.rows,
    superiorIds: numerosDe(sup.rows),
    inferiorIds: numerosDe(inf.rows),
  };
}

/** Tipo de butaca para mostrar: en un coche "Cama" todas lo son; si no, arriba es semi-cama. */
export function tipoAsiento(tipoCoche: string, piso: string): "Semi-Cama" | "Cama" {
  return tipoCoche === "Cama" || piso === "inferior" ? "Cama" : "Semi-Cama";
}

/**
 * Disposición real de un servicio. `esquema` es el guardado en servicios.esquema.
 * Un servicio viejo (anterior a la renumeración desde 01) se reconoce porque su
 * butaca 1 está en el piso inferior: conserva su numeración histórica.
 */
export function layoutDeServicio(
  tipoCoche: string,
  asientos: { numero: number; piso: string }[],
  esquema?: number | null,
) {
  const uno = asientos.find((a) => a.numero === 1);
  const viejo = !uno || uno.piso === "inferior";
  const base = viejo
    ? {
        superiorRows: SUPERIOR_ROWS,
        inferiorRows: INFERIOR_ROWS,
        superiorIds: numerosDe(SUPERIOR_ROWS),
        inferiorIds: numerosDe(INFERIOR_ROWS),
      }
    : tipoCoche === "Cama"
      ? layoutCama(asientos.length)
      : layoutDe(esquema === 2 || esquema === 3 ? esquema : asientos.filter((a) => a.piso === "superior").length >= 52 ? 3 : 1);
  return { ...base, superiorTipo: tipoAsiento(tipoCoche, "superior") };
}
