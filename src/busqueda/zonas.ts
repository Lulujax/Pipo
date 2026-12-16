import { normalizarTexto } from "../dominio/texto.js";

const PALABRAS_SIN_PESO = new Set([
  "de", "del", "la", "las", "los", "el", "en", "y", "zona", "sector", "urb", "urbanizacion", "municipio", "estado", "ciudad", "av", "avenida",
]);

function palabrasDe(zona: string): string[] {
  const palabras = normalizarTexto(zona).split(" ").filter((palabra) => palabra.length > 0);
  const conPeso = palabras.filter((palabra) => !PALABRAS_SIN_PESO.has(palabra));
  return conPeso.length > 0 ? conPeso : palabras;
}

export function zonaContiene(zonaInmueble: string, zonaPedida: string): boolean {
  const pedidas = palabrasDe(zonaPedida);
  const disponibles = new Set(normalizarTexto(zonaInmueble).split(" "));
  return pedidas.length > 0 && pedidas.every((palabra) => disponibles.has(palabra));
}

export function coincideAlgunaZona(zonaInmueble: string, zonasPedidas: string): boolean {
  return zonasPedidas
    .split(/[,;/\n]|\s+o\s+/i)
    .filter((zona) => zona.trim().length > 0)
    .some((zona) => zonaContiene(zonaInmueble, zona));
}

export function mismaZona(primera: string, segunda: string): boolean {
  const a = palabrasDe(primera);
  const b = palabrasDe(segunda);
  return a.length > 0 && a.length === b.length && a.every((palabra) => b.includes(palabra));
}
