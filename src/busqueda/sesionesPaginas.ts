import type Database from "better-sqlite3";
import type { InmuebleGuardado } from "../datos/repositorioInmuebles.js";
import { crearFiltrosBusqueda, MAX_RESULTADOS, type FiltrosBusqueda } from "../dominio/filtros.js";
import { paginar } from "./buscador.js";

export interface SesionPagina {
  resultados: InmuebleGuardado[];
  posicion: number;
  cantidad: number;
  filtros: FiltrosBusqueda | null;
}

export interface ContextoSesion {
  filtros: FiltrosBusqueda | null;
  mostrados: number;
  total: number;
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
    filtros?: FiltrosBusqueda,
  ): void;
  obtenerFiltros(chat: string): FiltrosBusqueda | null;
  obtenerContexto(chat: string): ContextoSesion | null;
  siguientePagina(chat: string, cantidad?: number): PaginaResultados | null;
  quitar(idMensaje: string): void;
  limpiar(chat: string): void;
}

function validarChat(chat: string): string {
  if (typeof chat !== "string" || chat.trim().length === 0) {
    throw new Error("El identificador de chat es obligatorio");
  }
  return chat.trim();
}

interface FilaSesion {
  filtros: string | null;
  resultados: string;
  posicion: number;
  cantidad: number;
}

export function crearSesionesPaginas(baseDatos?: Database.Database): SesionesPaginas {
  const sesiones = new Map<string, SesionPagina>();

  const escribir = (chat: string, sesion: SesionPagina): void => {
    baseDatos
      ?.prepare(
        "INSERT OR REPLACE INTO sesiones_busqueda (chat, filtros, resultados, posicion, cantidad) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        chat,
        sesion.filtros === null ? null : JSON.stringify(sesion.filtros),
        JSON.stringify(sesion.resultados),
        sesion.posicion,
        sesion.cantidad,
      );
  };

  const obtener = (chat: string): SesionPagina | undefined => {
    const enMemoria = sesiones.get(chat);
    if (enMemoria !== undefined || baseDatos === undefined) {
      return enMemoria;
    }
    const fila = baseDatos.prepare("SELECT filtros, resultados, posicion, cantidad FROM sesiones_busqueda WHERE chat = ?").get(chat) as
      | FilaSesion
      | undefined;
    if (fila === undefined) {
      return undefined;
    }
    try {
      const sesion: SesionPagina = {
        resultados: JSON.parse(fila.resultados) as InmuebleGuardado[],
        posicion: fila.posicion,
        cantidad: fila.cantidad,
        filtros: fila.filtros === null ? null : crearFiltrosBusqueda(JSON.parse(fila.filtros) as Partial<FiltrosBusqueda>),
      };
      if (!Array.isArray(sesion.resultados)) {
        throw new Error("resultados guardados inválidos");
      }
      sesiones.set(chat, sesion);
      return sesion;
    } catch {
      baseDatos.prepare("DELETE FROM sesiones_busqueda WHERE chat = ?").run(chat);
      return undefined;
    }
  };

  return {
    guardar(
      chat: string,
      resultados: readonly InmuebleGuardado[],
      posicion: number,
      cantidad: number,
      filtros?: FiltrosBusqueda,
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
      const sesion: SesionPagina = {
        resultados: [...resultados],
        posicion,
        cantidad: cantidadLimitada,
        filtros: filtros ?? null,
      };
      sesiones.set(chatValido, sesion);
      escribir(chatValido, sesion);
    },

    obtenerFiltros(chat: string): FiltrosBusqueda | null {
      return obtener(validarChat(chat))?.filtros ?? null;
    },

    obtenerContexto(chat: string): ContextoSesion | null {
      const sesion = obtener(validarChat(chat));
      if (sesion === undefined) {
        return null;
      }
      return { filtros: sesion.filtros, mostrados: sesion.posicion, total: sesion.resultados.length };
    },

    siguientePagina(chat: string, cantidad?: number): PaginaResultados | null {
      const chatValido = validarChat(chat);
      if (cantidad !== undefined && (!Number.isInteger(cantidad) || cantidad < 1)) {
        throw new Error("La cantidad pedida debe ser un entero mayor o igual a uno");
      }
      const sesion = obtener(chatValido);
      if (!sesion) {
        return null;
      }

      if (sesion.posicion >= sesion.resultados.length) {
        return null;
      }

      const desde = sesion.posicion;
      const porPagina = cantidad === undefined ? sesion.cantidad : Math.min(cantidad, MAX_RESULTADOS);
      const resultados = paginar(sesion.resultados, desde, porPagina);
      if (resultados.length === 0) {
        return null;
      }

      sesion.posicion = desde + resultados.length;
      escribir(chatValido, sesion);
      return {
        resultados,
        desde,
        total: sesion.resultados.length,
      };
    },

    quitar(idMensaje: string): void {
      const guardados =
        (baseDatos?.prepare("SELECT chat FROM sesiones_busqueda").all() as { chat: string }[] | undefined)?.map((fila) => fila.chat) ?? [];
      for (const chat of new Set([...sesiones.keys(), ...guardados])) {
        const sesion = obtener(chat);
        const indice = sesion?.resultados.findIndex((inmueble) => inmueble.idMensaje === idMensaje) ?? -1;
        if (sesion === undefined || indice < 0) {
          continue;
        }
        sesion.resultados.splice(indice, 1);
        sesion.posicion -= indice < sesion.posicion ? 1 : 0;
        escribir(chat, sesion);
      }
    },

    limpiar(chat: string): void {
      const chatValido = validarChat(chat);
      sesiones.delete(chatValido);
      baseDatos?.prepare("DELETE FROM sesiones_busqueda WHERE chat = ?").run(chatValido);
    },
  };
}

export const sesionesPaginas: SesionesPaginas = crearSesionesPaginas();
