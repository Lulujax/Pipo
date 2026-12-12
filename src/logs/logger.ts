import pino, { type DestinationStream, type Logger } from "pino";
import pretty from "pino-pretty";
import { NIVELES_LOG, type NivelLog } from "../config/entorno.js";

function validarNivelLog(nivel: string): NivelLog {
  const encontrado = NIVELES_LOG.find((valor) => valor === nivel);
  if (!encontrado) {
    throw new Error(`Nivel de log inválido: ${nivel}`);
  }
  return encontrado;
}

function resolverNivelInicial(): NivelLog {
  const nivelEntorno = process.env["LOG_LEVEL"]?.trim();
  if (!nivelEntorno) {
    return "info";
  }
  const encontrado = NIVELES_LOG.find((valor) => valor === nivelEntorno);
  return encontrado ?? "info";
}

export function crearLogger(
  nivel: NivelLog = "info",
  destino?: DestinationStream,
): Logger {
  const nivelValido = validarNivelLog(nivel);
  const flujo =
    destino ??
    pretty({
      colorize: true,
      translateTime: "SYS:standard",
      ignore: "pid,hostname",
    });

  return pino({ level: nivelValido }, flujo);
}

export const logger: Logger = crearLogger(resolverNivelInicial());

export function configurarNivelLogger(nivel: NivelLog): Logger {
  const nivelValido = validarNivelLog(nivel);
  logger.level = nivelValido;
  return logger;
}
