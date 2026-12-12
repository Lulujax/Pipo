import type { InmuebleGuardado } from "../datos/repositorioInmuebles.js";
import { MAX_RESULTADOS } from "../dominio/filtros.js";
import { paginar } from "./buscador.js";

export interface SesionPagina {
  resultados: InmuebleGuardado[];
  posicion: number;
  cantidad: number;
}

export interface PaginaResultados {
  resultados: InmuebleGuardado[];
  desde: number;
  total: number;
}

export interface SesionesPaginas {
  guardar(
    chat: string,
    resultados: readonly InmuebleGuardado[],
    posicion: number,
    cantidad: number,
  ): void;
  siguientePagina(chat: string): PaginaResultados | null;
  limpiar(chat: string): void;
}

function validarChat(chat: string): string {
  if (typeof chat !== "string" || chat.trim().length === 0) {
    throw new Error("El identificador de chat es obligatorio");
  }
  return chat.trim();
}

export function crearSesionesPaginas(): SesionesPaginas {
  const sesiones = new Map<string, SesionPagina>();

  return {
    guardar(
      chat: string,
      resultados: readonly InmuebleGuardado[],
      posicion: number,
      cantidad: number,
    ): void {
      const chatValido = validarChat(chat);
      if (!Array.isArray(resultados)) {
        throw new Error("Los resultados de la sesión deben ser un arreglo");
      }
      if (!Number.isInteger(posicion) || posicion < 0) {
        throw new Error("La posición inicial de la sesión debe ser un entero mayor o igual a cero");
      }
      if (!Number.isInteger(cantidad) || cantidad < 1) {
        throw new Error("La cantidad por página de la sesión debe ser un entero mayor o igual a uno");
      }

      const cantidadLimitada = Math.min(cantidad, MAX_RESULTADOS);
      sesiones.set(chatValido, {
        resultados: [...resultados],
        posicion,
        cantidad: cantidadLimitada,
      });
    },

    siguientePagina(chat: string): PaginaResultados | null {
      const chatValido = validarChat(chat);
      const sesion = sesiones.get(chatValido);
      if (!sesion) {
        return null;
      }

      if (sesion.posicion >= sesion.resultados.length) {
        return null;
      }

      const desde = sesion.posicion;
      const resultados = paginar(sesion.resultados, desde, sesion.cantidad);
      if (resultados.length === 0) {
        return null;
      }

      sesion.posicion = desde + resultados.length;
      return {
        resultados,
        desde,
        total: sesion.resultados.length,
      };
    },

    limpiar(chat: string): void {
      const chatValido = validarChat(chat);
      sesiones.delete(chatValido);
    },
  };
}

export const sesionesPaginas: SesionesPaginas = crearSesionesPaginas();
