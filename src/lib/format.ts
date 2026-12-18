// Helpers de formato compartidos — se aplican en el borde de escritura (server
// actions), así todo lo que se guarda en la base ya queda limpio y cualquier
// pantalla que lo lea después (voucher, WhatsApp, listados) no tiene que
// repetir la limpieza.

import type { Moneda } from "./types";

/**
 * "$45.000" para ARS, "US$45.000" para USD — nunca hardcodear el símbolo "$"
 * a secas en una pantalla que puede mostrar un servicio en dólares (ver
 * Cobros, que ya lo hacía bien; este helper solo saca ese patrón a un solo
 * lugar para que las demás pantallas de plata no lo repitan mal).
 */
export function formatMonto(n: number, moneda: Moneda = "ARS"): string {
  const simbolo = moneda === "USD" ? "US$" : "$";
  return simbolo + Math.round(n).toLocaleString("es-AR");
}

/** DNI sin puntos, sin espacios — "30.123.456" y "30123456" guardan igual. */
export function limpiarDni(dni: string): string {
  return dni.replace(/[.\s]/g, "").trim();
}

/**
 * Pone en mayúscula la primera letra de cada palabra y el resto en
 * minúscula, sin importar cómo lo haya tipeado quien carga el dato — "MARIA
 * GAETAN", "maria gaetan" o "MaRiA gAetAn" guardan igual: "Maria Gaetan".
 * Corta palabra en espacio, guion o apóstrofo (para "Pérez-López", "D'Angelo").
 * Pensado para nombres/apellidos/localidades — no usar en campos donde la
 * mayúscula importa por otra razón (siglas de obra social, emails, etc.).
 */
export function capitalizarPalabras(s: string): string {
  return s
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/(^|[\s'-])\p{L}/gu, (m) => m.toUpperCase());
}

/**
 * Normaliza un teléfono argentino a formato E.164 listo para WhatsApp:
 * "+549" + código de área (sin el 0 nacional) + número (sin el 15 de celular).
 * El "15" argentino se escribe pegado al código de área (ej. "0351 15
 * 555-0000"), y como no sabemos el largo exacto del código de área en un
 * campo de texto libre, probamos los largos típicos (2 a 4 dígitos).
 */
export function formatTelefonoWhatsapp(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (!d) return "";

  if (d.startsWith("549")) d = d.slice(3);
  else if (d.startsWith("54")) d = d.slice(2);

  if (d.startsWith("0")) d = d.slice(1);

  // Un número argentino sin 0 ni 15 tiene SIEMPRE 10 dígitos. El "15" solo
  // se quita si sobran justo esos 2: con 10 dígitos, un "15" es parte del
  // número (ej. 3541 15-6273) y quitarlo lo dejaba con 8.
  if (d.length === 12) {
    for (const largoArea of [2, 3, 4]) {
      if (d.slice(largoArea, largoArea + 2) === "15") {
        d = d.slice(0, largoArea) + d.slice(largoArea + 2);
        break;
      }
    }
  }

  return d ? `+549${d}` : "";
}

/** Mismo número que formatTelefonoWhatsapp pero sin el "+" — lo que espera wa.me. */
export function digitsWhatsapp(raw: string): string {
  return formatTelefonoWhatsapp(raw).replace("+", "");
}

/**
 * Parsea un monto en formato argentino ("$ 45.000", "45.000,50", "45000")
 * donde el punto es separador de miles y la coma es decimal — a diferencia
 * de Number(), que interpretaría "45.000" como 45.
 */
export function parseArsMoney(raw: string): number {
  const limpio = raw.replace(/[^\d.,]/g, "");
  if (!limpio) return 0;
  const normalizado = limpio.replace(/\./g, "").replace(",", ".");
  const n = Number(normalizado);
  return Number.isFinite(n) ? n : 0;
}
