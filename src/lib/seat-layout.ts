/**
 * Disposición física real del coche (misma que en el mockup original,
 * Main.dc.html) — numeración no correlativa, respeta la que ya usa la
 * agencia. Única fuente de verdad: la usan tanto SeatMap.tsx (mapa
 * interactivo) como boleto.ts (mini-mapa de ubicación en el voucher impreso)
 * y la página pública de verificación, para que los tres coincidan siempre.
 */
export type SeatCell =
  | { type: "seat"; numero: number; wide?: boolean }
  | { type: "amenity"; label: string; wide?: boolean }
  | { type: "gap" };

const s = (numero: number): SeatCell => ({ type: "seat", numero });
const sw = (numero: number): SeatCell => ({ type: "seat", numero, wide: true });
const a = (label: string, wide = false): SeatCell => ({ type: "amenity", label, wide });
const g = (): SeatCell => ({ type: "gap" });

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
 * Numeración: el esquema 1 conserva la histórica (superior 10-55 + 59-60,
 * inferior 1-9 + 56-58). Los esquemas 2 y 3 cuentan desde 01 en el piso
 * superior, fila por fila de izquierda a derecha hacia abajo, y el piso
 * inferior sigue a continuación.
 *
 * El esquema de un servicio NO se guarda aparte: se deduce de las butacas que
 * ya tiene (ver esquemaDe), así los servicios existentes siguen siendo
 * esquema 1 sin tocar la base.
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
  if (esquema === 1) {
    return {
      superiorRows: SUPERIOR_ROWS,
      inferiorRows: INFERIOR_ROWS,
      superiorIds: numerosDe(SUPERIOR_ROWS),
      inferiorIds: numerosDe(INFERIOR_ROWS),
    };
  }
  const sup = numerar(superiorRowsDe(esquema), 1);
  const inf = numerar(INFERIOR_ROWS, sup.siguiente);
  return {
    superiorRows: sup.rows,
    inferiorRows: inf.rows,
    superiorIds: numerosDe(sup.rows),
    inferiorIds: numerosDe(inf.rows),
  };
}

/**
 * Deduce el esquema de un servicio a partir de sus butacas guardadas: en el
 * esquema 1 histórico la butaca 1 está en el piso inferior; en los nuevos está
 * en el superior, y el esquema 3 tiene 52 butacas arriba (el 2 tiene 48).
 */
export function esquemaDe(asientos: { numero: number; piso: string }[]): Esquema {
  const uno = asientos.find((a) => a.numero === 1);
  if (!uno || uno.piso === "inferior") return 1;
  return asientos.filter((a) => a.piso === "superior").length >= 52 ? 3 : 2;
}
