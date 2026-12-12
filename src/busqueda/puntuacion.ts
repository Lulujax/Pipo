import type { FiltrosBusqueda } from "../dominio/filtros.js";
import type { Inmueble } from "../dominio/inmueble.js";

export const PUNTOS_ZONA = 40;
export const PUNTOS_METRAJE_MAX = 30;
export const PUNTOS_PRECIO = 20;
export const TOLERANCIA_METRAJE = 0.3;

function normalizarTexto(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function calcularPuntosMetraje(
  metrajeInmueble: number | null,
  metrajePedido: number | undefined,
): number {
  if (metrajePedido === undefined || metrajeInmueble === null) {
    return 0;
  }

  const diferenciaRelativa = Math.abs(metrajeInmueble - metrajePedido) / metrajePedido;
  if (diferenciaRelativa > TOLERANCIA_METRAJE + 1e-9) {
    return 0;
  }

  const proporcionCercania = Math.max(0, 1 - diferenciaRelativa / TOLERANCIA_METRAJE);
  return Number((PUNTOS_METRAJE_MAX * proporcionCercania).toFixed(2));
}

function calcularPuntosZona(
  zonaInmueble: string,
  zonaPedida: string | undefined,
): number {
  if (zonaPedida === undefined) {
    return 0;
  }

  const zonasPedidas = zonaPedida
    .split(/[,;\/\n]|\s+o\s+/)
    .map(normalizarTexto)
    .filter((zona) => zona.length > 0);
  const inmuebleNormalizada = normalizarTexto(zonaInmueble);
  return zonasPedidas.some((zona) => inmuebleNormalizada.includes(zona)) ? PUNTOS_ZONA : 0;
}

export function puntuarInmueble(
  inmueble: Inmueble,
  filtros: Partial<FiltrosBusqueda>,
): number | null {
  if (!inmueble || typeof inmueble !== "object") {
    throw new Error("El inmueble es obligatorio para puntuar");
  }
  if (!filtros || typeof filtros !== "object") {
    throw new Error("Los filtros son obligatorios para puntuar");
  }

  if (filtros.tipo !== undefined && inmueble.tipo !== filtros.tipo) {
    return null;
  }
  if (filtros.operacion !== undefined && inmueble.operacion !== filtros.operacion) {
    return null;
  }

  if (
    filtros.metrajeMinimo !== undefined &&
    inmueble.metrajeM2 !== null &&
    inmueble.metrajeM2 < filtros.metrajeMinimo
  ) {
    return null;
  }

  let puntosPrecio = 0;
  if (filtros.precioMaximo !== undefined && inmueble.precio !== null) {
    if (inmueble.precio > filtros.precioMaximo) {
      return null;
    }
    puntosPrecio = PUNTOS_PRECIO;
  }

  const puntosZona = calcularPuntosZona(inmueble.zona, filtros.zona);
  const puntosMetraje = calcularPuntosMetraje(inmueble.metrajeM2, filtros.metrajeM2);
  const totalPuntos = Number((puntosZona + puntosMetraje + puntosPrecio).toFixed(2));

  if (!Number.isFinite(totalPuntos) || totalPuntos < 0) {
    throw new Error("La puntuación calculada resultó inválida");
  }

  return totalPuntos;
}
