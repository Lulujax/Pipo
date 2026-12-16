import type { Logger } from "pino";
import type { RepositorioGrupos } from "../datos/repositorioGrupos.js";
import { logger as loggerPorDefecto } from "../logs/logger.js";
import { formatearGruposNoDisponibles } from "../respuestas/formateador.js";

export interface GrupoDisponible {
  id: string;
  nombre: string;
}

export type Comando =
  | { tipo: "ayuda" }
  | { tipo: "listar" }
  | { tipo: "estado" }
  | { tipo: "activar" | "desactivar"; numeros: number[] | "todos" };

export interface DependenciasComandos {
  repositorio: RepositorioGrupos;
  obtenerGrupos: () => Promise<GrupoDisponible[]>;
  obtenerEstado?: () => string;
  logger?: Logger;
}

export type ProcesadorComandos = (texto: string) => Promise<string | null>;

export const TEXTO_AYUDA = [
  "Soy Pipo. Puedes escribirme:",
  "*grupos* para ver tus grupos",
  "*estado* para saber si estoy conectado",
  "*revisar 1, 3* o *revisar todos* para elegir cuáles leo",
  "*quitar 2* o *quitar todos* para dejar de leerlos",
  "O pídeme un inmueble: _busco un galpón de 3000 metros en Valencia_",
].join("\n");

const PATRON_SELECCION = /^(revisar|quitar)\s+(todos|\d+(?:(?:\s*,\s*|\s+y\s+|\s+)\d+)*)$/;

export function interpretarComando(texto: string): Comando | null {
  const limpio = texto.trim().toLowerCase();
  if (limpio === "ayuda") {
    return { tipo: "ayuda" };
  }
  if (limpio === "estado") {
    return { tipo: "estado" };
  }
  if (limpio === "grupos") {
    return { tipo: "listar" };
  }
  const coincidencia = PATRON_SELECCION.exec(limpio);
  if (!coincidencia) {
    return null;
  }
  const [, verbo, seleccion = ""] = coincidencia;
  return {
    tipo: verbo === "revisar" ? "activar" : "desactivar",
    numeros: seleccion === "todos" ? "todos" : (seleccion.match(/\d+/g) ?? []).map(Number),
  };
}

export function formatearListaGrupos(grupos: readonly GrupoDisponible[], activos: ReadonlySet<string>): string {
  if (grupos.length === 0) {
    return "No encontré grupos en este número.";
  }
  const lineas = grupos.map(
    (grupo, indice) => `${indice + 1}. ${activos.has(grupo.id) ? "✅ " : ""}${grupo.nombre}`,
  );
  return ["Tus grupos (✅ = los estoy leyendo):", ...lineas, "", "Escribe *revisar 1, 3* o *quitar 1*."].join("\n");
}

export function crearProcesadorComandos(dependencias: DependenciasComandos): ProcesadorComandos {
  const { repositorio, obtenerGrupos, obtenerEstado, logger: registro = loggerPorDefecto } = dependencias;
  if (!repositorio || typeof obtenerGrupos !== "function") {
    throw new Error("repositorio y obtenerGrupos son obligatorios");
  }
  let ultimaLista: GrupoDisponible[] = [];

  const listarOrdenados = async (): Promise<GrupoDisponible[]> =>
    [...(await obtenerGrupos())].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  const cambiarSeleccion = async (tipo: "activar" | "desactivar", numeros: number[] | "todos"): Promise<string> => {
    if (numeros !== "todos" && ultimaLista.length === 0) {
      ultimaLista = await listarOrdenados();
    }
    const elegidos =
      numeros === "todos"
        ? await listarOrdenados()
        : numeros.map((numero) => ultimaLista[numero - 1]).filter((grupo) => grupo !== undefined);
    if (elegidos.length === 0) {
      return "No encontré esos números. Escribe *grupos* para ver la lista.";
    }
    const ids = elegidos.map((grupo) => grupo.id);
    if (tipo === "activar") {
      repositorio.activar(ids);
    } else {
      repositorio.desactivar(numeros === "todos" ? repositorio.listarActivos() : ids);
    }
    registro.info({ accion: tipo, cantidad: ids.length }, "grupos actualizados desde el chat");
    const total = repositorio.listarActivos().length;
    return `Listo, ya sé dónde buscar: ${total} grupo(s).`;
  };

  const ejecutar = async (texto: string): Promise<string | null> => {
    const comando = interpretarComando(texto);
    if (comando === null) {
      return null;
    }
    registro.info({ comando: comando.tipo }, "comando recibido");
    if (comando.tipo === "ayuda") {
      return TEXTO_AYUDA;
    }
    if (comando.tipo === "estado") {
      return obtenerEstado === undefined ? "No puedo leer mi estado en este momento." : obtenerEstado();
    }
    if (comando.tipo === "listar") {
      ultimaLista = await listarOrdenados();
      return formatearListaGrupos(ultimaLista, new Set(repositorio.listarActivos()));
    }
    return cambiarSeleccion(comando.tipo, comando.numeros);
  };

  return async (texto) => {
    try {
      return await ejecutar(texto);
    } catch (error) {
      registro.warn({ error: String(error) }, "no se pudo consultar los grupos");
      return formatearGruposNoDisponibles();
    }
  };
}
