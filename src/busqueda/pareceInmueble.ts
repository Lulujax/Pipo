import type { TipoInmueble } from "../dominio/inmueble.js";

const PATRON_INMUEBLE =
  /galp[oó]n|local|oficina|apartamento|\bapto|\bcasa|terreno|parcela|town ?house|quinta|edificio|dep[oó]sito|anexo|inmueble|vend|venta|alquil|arriend|m²|\bm2\b|\bmts|metros|\$|\busd\b/i;

const PATRONES_POR_TIPO: Partial<Record<TipoInmueble, RegExp>> = {
  galpon: /galp[oó]n|dep[oó]sito|nave industrial/i,
  local: /local/i,
  oficina: /oficina|consultorio/i,
  apartamento: /apartamento|\bapto|\bapartaestudio/i,
  casa: /\bcasa|town ?house|quinta/i,
  terreno: /terreno|parcela|\blote/i,
};

export function pareceInmueble(texto: string, tipo?: TipoInmueble): boolean {
  if (typeof texto !== "string") {
    throw new Error("El texto a revisar debe ser una cadena");
  }
  const patron = (tipo === undefined ? undefined : PATRONES_POR_TIPO[tipo]) ?? PATRON_INMUEBLE;
  return patron.test(texto);
}
