import type { InmuebleGuardado } from "../datos/repositorioInmuebles.js";
import { normalizarTelefono } from "../dominio/telefono.js";
import { mismaZona, zonaContiene } from "./zonas.js";

export const TOLERANCIA_CAMBIO_PRECIO = 0.15;
const TOLERANCIA_IGUALDAD = 0.01;

type Comparacion = "igual" | "distinto" | "desconocido";

function compararNumeros(primero: number | null, segundo: number | null, tolerancia: number): Comparacion {
  if (primero === null || segundo === null) {
    return "desconocido";
  }
  return Math.abs(primero - segundo) <= Math.max(primero, segundo) * tolerancia ? "igual" : "distinto";
}

export function compararMetraje(primero: number | null, segundo: number | null): Comparacion {
  return compararNumeros(primero, segundo, TOLERANCIA_IGUALDAD);
}

export function compararPrecio(
  primero: Pick<InmuebleGuardado, "precio" | "moneda">,
  segundo: Pick<InmuebleGuardado, "precio" | "moneda">,
  tolerancia: number = TOLERANCIA_IGUALDAD,
): Comparacion {
  const monedasConocidas = primero.moneda !== "desconocida" && segundo.moneda !== "desconocida";
  if (monedasConocidas && primero.moneda !== segundo.moneda) {
    return "desconocido";
  }
  return compararNumeros(primero.precio, segundo.precio, tolerancia);
}

export function esMismoAsesor(primero: string, segundo: string): boolean {
  const telefono = normalizarTelefono(primero);
  return telefono !== null && telefono === normalizarTelefono(segundo);
}

export function esMismoInmueble(primero: InmuebleGuardado, segundo: InmuebleGuardado): boolean {
  if (primero.tipo !== segundo.tipo || primero.operacion !== segundo.operacion) {
    return false;
  }
  const mismoAsesor = esMismoAsesor(primero.contactoRemitente, segundo.contactoRemitente);
  const zonaCompatible = mismoAsesor
    ? zonaContiene(primero.zona, segundo.zona) || zonaContiene(segundo.zona, primero.zona)
    : mismaZona(primero.zona, segundo.zona);
  if (!zonaCompatible) {
    return false;
  }
  const comparaciones = [
    compararMetraje(primero.metrajeM2, segundo.metrajeM2),
    compararPrecio(primero, segundo, mismoAsesor ? TOLERANCIA_CAMBIO_PRECIO : TOLERANCIA_IGUALDAD),
  ];
  const ambientes = [
    compararNumeros(primero.habitaciones, segundo.habitaciones, 0),
    compararNumeros(primero.banos, segundo.banos, 0),
  ];
  return comparaciones.includes("igual") && ![...comparaciones, ...ambientes].includes("distinto");
}

export function agruparRepetidos(inmuebles: readonly InmuebleGuardado[]): InmuebleGuardado[][] {
  if (!Array.isArray(inmuebles)) {
    throw new Error("Los inmuebles a agrupar deben ser una lista");
  }
  const recientesPrimero = [...inmuebles].sort((a, b) => Date.parse(b.publicadoEn) - Date.parse(a.publicadoEn));
  const grupos: InmuebleGuardado[][] = [];
  for (const inmueble of recientesPrimero) {
    const existente = grupos.find((grupo) => grupo.every((otro) => esMismoInmueble(otro, inmueble)));
    if (existente === undefined) {
      grupos.push([inmueble]);
    } else {
      existente.push(inmueble);
    }
  }
  return grupos;
}

export function elegirVigentes(inmuebles: readonly InmuebleGuardado[]): InmuebleGuardado[] {
  return agruparRepetidos(inmuebles).flatMap((grupo) => {
    const avisos = grupo.map((inmueble) => inmueble.bajaEn).filter((fecha): fecha is string => typeof fecha === "string");
    const ultimoAvisoMs = avisos.length === 0 ? Number.NEGATIVE_INFINITY : Math.max(...avisos.map((fecha) => Date.parse(fecha)));
    const vigentes = grupo.filter(
      (inmueble) => typeof inmueble.bajaEn !== "string" && Date.parse(inmueble.publicadoEn) > ultimoAvisoMs,
    );
    const representante = vigentes[0];
    if (representante === undefined) {
      return [];
    }
    const gruposDistintos = new Set(vigentes.map((inmueble) => inmueble.idGrupo));
    return [{ ...representante, otrosGrupos: gruposDistintos.size - 1 }];
  });
}
