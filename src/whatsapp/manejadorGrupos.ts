import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { normalizeMessageContent, type WAMessage } from "baileys";
import type { Logger } from "pino";
import { z } from "zod";
import { mensajeAvisaVenta, type AvisoVenta } from "../busqueda/vendidos.js";
import type { Inmueble } from "../dominio/inmueble.js";
import type { RepositorioInmuebles } from "../datos/repositorioInmuebles.js";
import { describirTexto, enmascararTelefono } from "../logs/enmascarar.js";
import { logger as loggerPorDefecto } from "../logs/logger.js";
import {
  CONTACTO_NO_DISPONIBLE,
  SUFIJO_JID_GRUPO,
  resolverTelefonoRemitente,
} from "./contactos.js";

export const CARPETA_FOTOS_POR_DEFECTO = "data/fotos";
export const NOMBRE_GRUPO_DESCONOCIDO = "grupo desconocido";

export interface SocketGrupos {
  groupMetadata: (idGrupo: string) => Promise<{ subject: string }>;
}

export interface DependenciasManejadorGrupos {
  estaActivo: (idGrupo: string) => boolean;
  extraer: (texto: string) => Promise<Inmueble | null>;
  repositorio: RepositorioInmuebles;
  descargarFoto?: (mensaje: WAMessage) => Promise<Buffer>;
  carpetaFotos?: string;
  logger?: Logger;
  ahora?: () => Date;
  alAvisarVenta?: (aviso: AvisoVenta) => void;
}

export type ManejadorGrupos = (mensaje: WAMessage, socket: SocketGrupos) => Promise<void>;

const esquemaMensajeGrupo = z.object({
  key: z.object({
    id: z.string().min(1),
    remoteJid: z.string().min(1),
  }),
});

export function extraerTextoMensaje(mensaje: WAMessage): string | null {
  const contenido = normalizeMessageContent(mensaje.message);
  const candidato =
    contenido?.conversation ??
    contenido?.extendedTextMessage?.text ??
    contenido?.imageMessage?.caption ??
    null;

  if (typeof candidato !== "string") {
    return null;
  }
  const limpio = candidato.trim();
  return limpio.length === 0 ? null : limpio;
}

export function tieneImagen(mensaje: WAMessage): boolean {
  const contenido = normalizeMessageContent(mensaje.message);
  return contenido?.imageMessage !== undefined && contenido.imageMessage !== null;
}

export function calcularFechaPublicacion(mensaje: WAMessage, ahora: Date): string {
  const marca = mensaje.messageTimestamp;
  const segundos = typeof marca === "number" ? marca : marca ? Number(marca) : 0;
  if (!Number.isFinite(segundos) || segundos <= 0) {
    return ahora.toISOString();
  }
  return new Date(segundos * 1000).toISOString();
}

export function construirRutaFoto(carpetaFotos: string, idMensaje: string): string {
  if (typeof idMensaje !== "string" || idMensaje.trim().length === 0) {
    throw new Error("El id del mensaje es obligatorio para nombrar la foto");
  }
  const idSeguro = idMensaje.replace(/[^A-Za-z0-9_-]/g, "_");
  return path.join(carpetaFotos, `${idSeguro}.jpg`);
}

export function elegirTelefonoContacto(
  inmueble: Inmueble,
  telefonoRemitente: string | null,
): string | null {
  const telefonoInmueble = inmueble.telefonoContacto;
  if (telefonoInmueble !== null && telefonoInmueble.trim().length > 0) {
    return telefonoInmueble.trim();
  }
  return telefonoRemitente;
}

export function describirContactoEnmascarado(telefonoContacto: string | null): string {
  if (telefonoContacto === null) {
    return CONTACTO_NO_DISPONIBLE;
  }
  const digitos = telefonoContacto.replace(/\D/g, "");
  return digitos.length === 0 ? CONTACTO_NO_DISPONIBLE : enmascararTelefono(digitos);
}

function validarDependencias(dependencias: DependenciasManejadorGrupos): void {
  if (typeof dependencias.estaActivo !== "function") {
    throw new Error("estaActivo debe ser una función");
  }
  if (typeof dependencias.extraer !== "function") {
    throw new Error("extraer debe ser una función");
  }
  if (dependencias.descargarFoto !== undefined && typeof dependencias.descargarFoto !== "function") {
    throw new Error("descargarFoto debe ser una función");
  }
  if (typeof dependencias.repositorio?.guardarInmueble !== "function") {
    throw new Error("repositorio debe tener guardarInmueble");
  }
}

export function crearManejadorGrupos(dependencias: DependenciasManejadorGrupos): ManejadorGrupos {
  validarDependencias(dependencias);

  const {
    estaActivo,
    extraer,
    alAvisarVenta,
    repositorio,
    descargarFoto,
    carpetaFotos = CARPETA_FOTOS_POR_DEFECTO,
    logger: registro = loggerPorDefecto,
    ahora = () => new Date(),
  } = dependencias;

  const cacheNombresGrupo = new Map<string, string>();

  const obtenerNombreGrupo = async (idGrupo: string, socket: SocketGrupos): Promise<string> => {
    const enCache = cacheNombresGrupo.get(idGrupo);
    if (enCache !== undefined) {
      return enCache;
    }
    try {
      const metadatos = await socket.groupMetadata(idGrupo);
      const nombre = metadatos.subject.trim();
      if (nombre.length === 0) {
        return NOMBRE_GRUPO_DESCONOCIDO;
      }
      cacheNombresGrupo.set(idGrupo, nombre);
      return nombre;
    } catch (error) {
      registro.warn({ idGrupo, error: String(error) }, "no se pudo leer el nombre del grupo");
      return NOMBRE_GRUPO_DESCONOCIDO;
    }
  };

  const guardarFotoSiExiste = async (mensaje: WAMessage, idMensaje: string): Promise<string | null> => {
    if (descargarFoto === undefined || !tieneImagen(mensaje)) {
      return null;
    }
    try {
      const contenido = await descargarFoto(mensaje);
      if (!Buffer.isBuffer(contenido) || contenido.length === 0) {
        throw new Error("la foto descargada está vacía");
      }
      const ruta = construirRutaFoto(carpetaFotos, idMensaje);
      await mkdir(carpetaFotos, { recursive: true });
      await writeFile(ruta, contenido);
      registro.info({ idMensaje, bytes: contenido.length }, "foto guardada");
      return ruta;
    } catch (error) {
      registro.warn({ idMensaje, error: String(error) }, "falló la foto, se guarda el inmueble sin foto");
      return null;
    }
  };

  return async (mensaje: WAMessage, socket: SocketGrupos): Promise<void> => {
    const validacion = esquemaMensajeGrupo.safeParse(mensaje);
    if (!validacion.success) {
      registro.warn("mensaje sin clave válida ignorado");
      return;
    }
    const { id: idMensaje, remoteJid: idGrupo } = validacion.data.key;

    if (!idGrupo.endsWith(SUFIJO_JID_GRUPO)) {
      registro.debug("mensaje fuera de grupo ignorado");
      return;
    }
    if (!estaActivo(idGrupo)) {
      registro.debug({ idGrupo }, "grupo no permitido ignorado");
      return;
    }

    const texto = extraerTextoMensaje(mensaje);
    if (texto === null) {
      registro.debug({ idGrupo, idMensaje }, "mensaje sin texto ignorado");
      return;
    }

    registro.info(
      { idGrupo, idMensaje, ...describirTexto(texto), conFoto: tieneImagen(mensaje) },
      "mensaje de grupo recibido",
    );

    const inmueble = await extraer(texto);
    if (inmueble === null) {
      registro.info({ idGrupo, idMensaje }, "mensaje descartado: no es inmueble");
      return;
    }

    const telefonoRemitente = resolverTelefonoRemitente(mensaje.key);
    const contactoRemitente = telefonoRemitente ?? CONTACTO_NO_DISPONIBLE;
    if (mensajeAvisaVenta(texto)) {
      registro.info({ idGrupo, idMensaje }, "el mensaje avisa que un inmueble ya se vendió o alquiló");
      alAvisarVenta?.({ inmueble, contactoRemitente, publicadoEn: calcularFechaPublicacion(mensaje, ahora()) });
      return;
    }
    const telefonoContacto = elegirTelefonoContacto(inmueble, telefonoRemitente);
    registro.info(
      { idMensaje, contacto: describirContactoEnmascarado(telefonoContacto) },
      "contacto elegido para el inmueble",
    );

    const nombreGrupo = await obtenerNombreGrupo(idGrupo, socket);
    const rutaFoto = await guardarFotoSiExiste(mensaje, idMensaje);

    const resultado = repositorio.guardarInmueble({
      ...inmueble,
      telefonoContacto,
      idMensaje,
      idGrupo,
      nombreGrupo,
      contactoRemitente,
      rutaFoto,
      publicadoEn: calcularFechaPublicacion(mensaje, ahora()),
    });

    if (!Number.isInteger(resultado.id) || resultado.id <= 0) {
      throw new Error("El repositorio devolvió un id de inmueble inválido");
    }
    registro.info({ idInmueble: resultado.id, guardado: resultado.guardado }, "mensaje de grupo procesado");
  };
}
