import type { WAMessage } from "baileys";
import type { Logger } from "pino";
import type { RepositorioMensajes } from "../datos/repositorioMensajes.js";
import type { TipoInmueble } from "../dominio/inmueble.js";
import { esErrorDeRed } from "../logs/erroresRed.js";
import { logger as loggerPorDefecto } from "../logs/logger.js";
import { extraerTextoMensaje } from "../whatsapp/manejadorGrupos.js";
import { pareceInmueble } from "./pareceInmueble.js";

export const LECTURAS_SIMULTANEAS = 5;
export const MAX_LECTURAS_POR_CONSULTA = 2000;
const CODIGO_LIMITE_IA = 429;

export interface DependenciasLector {
  repositorio: RepositorioMensajes;
  procesar: (mensaje: WAMessage) => Promise<void>;
  logger?: Logger;
}

export interface ResultadoLectura {
  leidos: number;
  sinLeer: number;
}

export type Lector = (
  tipo: TipoInmueble | undefined,
  alEmpezar: (porLeer: number) => void,
) => Promise<ResultadoLectura>;

const NOMBRES_ERROR_CONEXION_IA = new Set(["APIConnectionError", "APIConnectionTimeoutError"]);

function esFalloTemporal(error: unknown): boolean {
  const estado = (error as { status?: unknown } | null)?.status;
  if (typeof estado === "number" && (estado === CODIGO_LIMITE_IA || estado === 408 || estado >= 500)) {
    return true;
  }
  const nombre = (error as { name?: unknown } | null)?.name;
  return (typeof nombre === "string" && NOMBRES_ERROR_CONEXION_IA.has(nombre)) || esErrorDeRed(error);
}

export function crearLector(dependencias: DependenciasLector): Lector {
  const { repositorio, procesar, logger: registro = loggerPorDefecto } = dependencias;
  if (!repositorio || typeof procesar !== "function") {
    throw new Error("repositorio y procesar son obligatorios para leer mensajes");
  }

  const leerUno = async (mensaje: WAMessage): Promise<"leido" | "fallo" | "limite"> => {
    const idMensaje = mensaje.key.id ?? "";
    try {
      await procesar(mensaje);
      repositorio.marcarLeido(idMensaje);
      return "leido";
    } catch (error) {
      if (esFalloTemporal(error)) {
        registro.warn(
          { idMensaje, estado: (error as { status?: unknown } | null)?.status },
          "la IA o la red fallaron por un momento: dejo la publicación pendiente sin gastar intentos",
        );
        return "limite";
      }
      repositorio.registrarFallo(idMensaje);
      registro.warn({ idMensaje, error: String(error) }, "no se pudo leer el mensaje");
      return "fallo";
    }
  };

  const leerPendientes: Lector = async (tipo, alEmpezar) => {
    const pendientes = repositorio
      .listarPendientes()
      .filter((mensaje) => pareceInmueble(extraerTextoMensaje(mensaje) ?? "", tipo));
    if (pendientes.length === 0) {
      return { leidos: 0, sinLeer: 0 };
    }
    const candidatos = pendientes.slice(0, MAX_LECTURAS_POR_CONSULTA);
    alEmpezar(candidatos.length);
    registro.info({ porLeer: candidatos.length }, "leyendo mensajes recientes para la consulta");

    let leidos = 0;
    for (let inicio = 0; inicio < candidatos.length; inicio += LECTURAS_SIMULTANEAS) {
      const resultados = await Promise.all(candidatos.slice(inicio, inicio + LECTURAS_SIMULTANEAS).map(leerUno));
      leidos += resultados.filter((resultado) => resultado === "leido").length;
      if (resultados.includes("limite")) {
        break;
      }
    }
    const sinLeer = pendientes.length - leidos;
    registro.info({ leidos, sinLeer }, "lectura terminada");
    return { leidos, sinLeer };
  };

  let turno: Promise<unknown> = Promise.resolve();
  return (tipo, alEmpezar) => {
    const lectura = turno.then(() => leerPendientes(tipo, alEmpezar));
    turno = lectura.catch(() => {});
    return lectura;
  };
}
