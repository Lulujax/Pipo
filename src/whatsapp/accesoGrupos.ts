import { downloadMediaMessage, normalizeMessageContent, type WAMessage, type WASocket } from "baileys";
import type { Logger } from "pino";
import { conTiempoLimite } from "../dominio/tiempoLimite.js";
import type { Multimedia } from "../envio/colaEnvio.js";
import type { GrupoDisponible } from "./comandosGrupos.js";
import { extraerTelefonoDeJid, extraerUsuarioDeJid } from "./contactos.js";

export const MAX_BYTES_MULTIMEDIA = 50 * 1024 * 1024;
export const MS_MAX_DESCARGA = 45_000;

export interface AccesoGrupos {
  conectado(): boolean;
  numeroPropio(): string | null;
  listarGrupos(): Promise<GrupoDisponible[]>;
  groupMetadata(idGrupo: string): Promise<{ subject: string }>;
  telefonoDeLid(lid: string): Promise<string | null>;
  descargar(mensaje: WAMessage): Promise<Multimedia>;
}

export type Descargador = (mensaje: WAMessage, socket: WASocket | null) => Promise<Buffer>;

function crearDescargador(registro: Logger): Descargador {
  const registroFotos = registro.child({ modulo: "fotos" }, { level: "error" });
  return async (mensaje, socket) =>
    downloadMediaMessage(
      mensaje,
      "buffer",
      {},
      socket === null ? undefined : { reuploadRequest: socket.updateMediaMessage, logger: registroFotos },
    );
}

export function crearAccesoGrupos(
  obtenerSocket: () => WASocket | null,
  registro: Logger,
  descargarContenido: Descargador = crearDescargador(registro),
): AccesoGrupos {
  const exigirSocket = (): WASocket => {
    const socket = obtenerSocket();
    if (socket === null) {
      throw new Error("No hay conexión con el WhatsApp de los grupos");
    }
    return socket;
  };

  return {
    conectado: () => obtenerSocket() !== null,
    numeroPropio: () => extraerUsuarioDeJid(obtenerSocket()?.user?.id),
    listarGrupos: async () =>
      Object.values(await exigirSocket().groupFetchAllParticipating()).map((grupo) => ({
        id: grupo.id,
        nombre: grupo.subject,
      })),
    groupMetadata: async (idGrupo) => exigirSocket().groupMetadata(idGrupo),
    telefonoDeLid: async (lid) =>
      extraerTelefonoDeJid(await obtenerSocket()?.signalRepository.lidMapping.getPNForLID(lid)),
    descargar: async (mensaje) => {
      const contenido = normalizeMessageContent(mensaje.message);
      const medio = contenido?.imageMessage ?? contenido?.videoMessage;
      if (!medio) {
        throw new Error("El mensaje no tiene foto ni video");
      }
      if (Number(medio.fileLength ?? 0) > MAX_BYTES_MULTIMEDIA) {
        throw new Error("El archivo supera el tamaño máximo para enviarlo");
      }
      const datos = await conTiempoLimite(
        descargarContenido(mensaje, obtenerSocket()),
        MS_MAX_DESCARGA,
        "La descarga de la foto tardó demasiado",
      );
      if (!Buffer.isBuffer(datos) || datos.length === 0) {
        throw new Error("La foto descargada está vacía");
      }
      return {
        clase: contenido?.imageMessage ? "imagen" : "video",
        contenido: datos,
        ...(medio.mimetype ? { mimetype: medio.mimetype } : {}),
        ...(medio.jpegThumbnail?.length ? { miniatura: Buffer.from(medio.jpegThumbnail).toString("base64") } : {}),
        ...(medio.width && medio.height ? { ancho: medio.width, alto: medio.height } : {}),
      };
    },
  };
}
