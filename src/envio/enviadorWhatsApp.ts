import type { AnyMessageContent, WASocket } from "baileys";
import { crearVcard } from "../respuestas/fichaContacto.js";
import { marcarComoPipo } from "../respuestas/formateador.js";
import type { EnvioMensaje, Multimedia } from "./colaEnvio.js";

export const MS_MAX_ESPERA_CONEXION = 60_000;
export const MS_ENTRE_INTENTOS_CONEXION = 1000;

export interface SocketEnvio {
  sendMessage: WASocket["sendMessage"];
}

export interface EsperaConexion {
  maxIntentos: number;
  esperar: () => Promise<void>;
}

const ESPERA_POR_DEFECTO: EsperaConexion = {
  maxIntentos: MS_MAX_ESPERA_CONEXION / MS_ENTRE_INTENTOS_CONEXION,
  esperar: () =>
    new Promise((resolver) => {
      setTimeout(resolver, MS_ENTRE_INTENTOS_CONEXION);
    }),
};

function construirMultimedia(multimedia: Multimedia): AnyMessageContent {
  const { clase, contenido, mimetype, miniatura, ancho, alto } = multimedia;
  const detalles = {
    ...(mimetype === undefined ? {} : { mimetype }),
    ...(miniatura === undefined ? {} : { jpegThumbnail: miniatura }),
    ...(ancho === undefined ? {} : { width: ancho }),
    ...(alto === undefined ? {} : { height: alto }),
  };
  return clase === "imagen" ? { image: contenido, ...detalles } : { video: contenido, ...detalles };
}

export function construirContenido(envio: EnvioMensaje): AnyMessageContent {
  if (envio.ficha !== undefined) {
    const { nombre } = envio.ficha;
    return { contacts: { displayName: nombre, contacts: [{ displayName: nombre, vcard: crearVcard(envio.ficha) }] } };
  }
  if (envio.multimedia !== undefined) {
    return construirMultimedia(envio.multimedia);
  }
  if (envio.rutaImagen !== undefined) {
    return { image: { url: envio.rutaImagen }, caption: marcarComoPipo(envio.texto) };
  }
  return { text: envio.textoAjeno === true ? envio.texto : marcarComoPipo(envio.texto) };
}

export function crearEnviadorWhatsApp(
  obtenerSocket: () => SocketEnvio | null,
  espera: EsperaConexion = ESPERA_POR_DEFECTO,
): (envio: EnvioMensaje) => Promise<void> {
  if (typeof obtenerSocket !== "function") {
    throw new Error("obtenerSocket debe ser una función");
  }

  const esperarSocket = async (): Promise<SocketEnvio> => {
    let socket = obtenerSocket();
    for (let intento = 0; socket === null && intento < espera.maxIntentos; intento += 1) {
      await espera.esperar();
      socket = obtenerSocket();
    }
    if (socket === null) {
      throw new Error("No hay conexión activa con WhatsApp para enviar mensajes");
    }
    return socket;
  };

  return async (envio) => {
    const contenido = construirContenido(envio);
    const socket = await esperarSocket();
    await socket.sendMessage(envio.chat, contenido);
  };
}
