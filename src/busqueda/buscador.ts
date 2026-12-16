import type { Logger } from "pino";
import type {
  InmuebleGuardado,
  RepositorioInmuebles,
} from "../datos/repositorioInmuebles.js";
import {
  crearFiltrosBusqueda,
  MAX_RESULTADOS,
  type FiltrosBusqueda,
} from "../dominio/filtros.js";
import { logger as loggerPorDefecto } from "../logs/logger.js";
import { puntuarInmueble } from "./puntuacion.js";
import { elegirVigentes } from "./repetidos.js";

export const UMBRAL_ADVERTENCIA_COINCIDENCIAS = 50;

export interface ResultadoBusqueda {
  total: number;
  resultadosOrdenados: InmuebleGuardado[];
}

interface CandidatoPuntuado {
  inmueble: InmuebleGuardado;
  puntos: number;
  fechaMs: number;
}

export function buscarInmuebles(
  repositorio: RepositorioInmuebles,
  filtros: FiltrosBusqueda | Partial<FiltrosBusqueda>,
  loggerInstancia: Logger = loggerPorDefecto,
): ResultadoBusqueda {
  if (!repositorio || typeof repositorio.buscarCandidatos !== "function") {
    throw new Error("El repositorio de inmuebles es obligatorio");
  }

  const filtrosValidados = crearFiltrosBusqueda(filtros);
  const candidatos = repositorio.buscarCandidatos(filtrosValidados);

  const puntuados: CandidatoPuntuado[] = [];
  const vigentes = elegirVigentes(candidatos);
  for (const inmueble of vigentes) {
    const puntos = puntuarInmueble(inmueble, filtrosValidados);
    if (puntos !== null) {
      puntuados.push({
        inmueble,
        puntos,
        fechaMs: Date.parse(inmueble.publicadoEn),
      });
    }
  }

  puntuados.sort((primero, segundo) => {
    if (segundo.puntos !== primero.puntos) {
      return segundo.puntos - primero.puntos;
    }
    return segundo.fechaMs - primero.fechaMs;
  });

  const resultadosOrdenados = puntuados.map((item) => item.inmueble);
  const total = resultadosOrdenados.length;

  if (total > UMBRAL_ADVERTENCIA_COINCIDENCIAS) {
    loggerInstancia.warn(
      {
        total,
        tipo: filtrosValidados.tipo,
        operacion: filtrosValidados.operacion,
      },
      "búsqueda superó umbral de coincidencias",
    );
  }

  loggerInstancia.info(
    {
      candidatos: candidatos.length,
      sinRepetidosNiVendidos: vigentes.length,
      total,
      tipo: filtrosValidados.tipo,
      operacion: filtrosValidados.operacion,
    },
    "búsqueda ejecutada",
  );

  return { total, resultadosOrdenados };
}

export function paginar(
  resultados: readonly InmuebleGuardado[],
  desde: number,
  cantidad: number,
): InmuebleGuardado[] {
  if (!Array.isArray(resultados)) {
    throw new Error("La lista de resultados debe ser un arreglo");
  }
  if (!Number.isInteger(desde) || desde < 0) {
    throw new Error("El índice inicial de paginación debe ser un entero mayor o igual a cero");
  }
  if (!Number.isInteger(cantidad) || cantidad < 1) {
    throw new Error("La cantidad por página debe ser un entero mayor o igual a uno");
  }

  const limite = Math.min(cantidad, MAX_RESULTADOS);
  const pagina = resultados.slice(desde, desde + limite);

  if (pagina.length > MAX_RESULTADOS) {
    throw new Error("La página excedió el límite máximo de resultados");
  }

  return pagina;
}
