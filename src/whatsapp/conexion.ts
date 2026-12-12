import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type ConnectionState,
  type WAMessage,
  type WASocket,
} from "baileys";
import qrcode from "qrcode-terminal";
import { logger } from "../logs/logger.js";
import { crearRastreadorActividad, type EstadoActividad } from "./actividad.js";
import { instalarEntregaPendientes } from "./entregaPendientes.js";

export const CARPETA_SESION = "auth";
export const MS_ESPERA_RECONEXION = 5000;
export const TIPO_MENSAJES_NUEVOS = "notify";
export const MS_REVISION_SILENCIO = 10 * 60 * 1000;
export const VENTANA_MENSAJE_RECIENTE_MS = 10 * 60 * 1000;

export function esMensajePrivadoReciente(
  mensaje: WAMessage,
  ahoraMs: number,
  ventanaMs: number = VENTANA_MENSAJE_RECIENTE_MS,
): boolean {
  if (!Number.isFinite(ahoraMs) || !Number.isFinite(ventanaMs) || ventanaMs <= 0) {
    throw new Error("ahoraMs y ventanaMs deben ser números válidos");
  }
  const jid = mensaje?.key?.remoteJid;
  const segundos = Number(mensaje?.messageTimestamp);
  if (typeof jid !== "string" || jid.endsWith("@g.us") || !Number.isFinite(segundos) || segundos <= 0) {
    return false;
  }
  return ahoraMs - segundos * 1000 <= ventanaMs;
}

export interface OpcionesConexion {
  alConectar: (socket: WASocket) => void | Promise<void>;
  alMensaje: (socket: WASocket, mensaje: WAMessage) => void | Promise<void>;
  alHistorial?: (mensajes: WAMessage[]) => void | Promise<void>;
  alPerderSesion?: (motivo: "sesion-reemplazada" | "sesion-cerrada") => void;
}

export interface ConexionWhatsApp {
  detener: () => void;
  estado: () => EstadoActividad;
}

export function obtenerCodigoDesconexion(estado: Partial<ConnectionState>): number | null {
  const errorCierre = estado.lastDisconnect?.error as
    | { output?: { statusCode?: number } }
    | undefined;
  const codigo = errorCierre?.output?.statusCode;
  return typeof codigo === "number" ? codigo : null;
}

export function debeReconectar(codigoDesconexion: number | null): boolean {
  return (
    codigoDesconexion !== DisconnectReason.loggedOut && codigoDesconexion !== DisconnectReason.connectionReplaced
  );
}

async function registrarGruposDisponibles(socket: WASocket): Promise<void> {
  try {
    const grupos = await socket.groupFetchAllParticipating();
    const lista = Object.values(grupos);
    logger.info({ cantidad: lista.length }, "grupos a los que pertenece el número");
    for (const grupo of lista) {
      logger.info({ idGrupo: grupo.id, nombre: grupo.subject }, "grupo disponible");
    }
  } catch (error) {
    logger.error({ error: String(error) }, "no se pudo listar los grupos");
  }
}

async function ejecutarSinPropagar(
  etiqueta: string,
  tarea: () => void | Promise<void>,
): Promise<void> {
  try {
    await tarea();
  } catch (error) {
    logger.error({ error: String(error) }, `falló ${etiqueta}`);
  }
}

export async function iniciarConexion(opciones: OpcionesConexion): Promise<ConexionWhatsApp> {
  if (typeof opciones?.alConectar !== "function" || typeof opciones?.alMensaje !== "function") {
    throw new Error("alConectar y alMensaje son obligatorios para iniciar la conexión");
  }

  let detenida = false;
  let socketActual: WASocket | null = null;
  const actividad = crearRastreadorActividad();
  const vigilanteSilencio = setInterval(() => {
    if (actividad.haySilencio(Date.now())) {
      logger.warn("llevo más de 3 horas conectado sin recibir mensajes: puede que WhatsApp me haya desconectado en silencio");
    }
  }, MS_REVISION_SILENCIO);
  vigilanteSilencio.unref();

  const conectar = async (): Promise<void> => {
    logger.info("iniciando conexión con WhatsApp");
    const { state, saveCreds } = await useMultiFileAuthState(CARPETA_SESION);
    const { version } = await fetchLatestBaileysVersion();
    const loggerBaileys = logger.child({ modulo: "baileys" }, { level: "warn" });

    const socket = makeWASocket({
      version,
      auth: state,
      logger: loggerBaileys,
      syncFullHistory: true,
      shouldSyncHistoryMessage: () => true,
    });
    socketActual = socket;
    const detenerRevisionPendientes = instalarEntregaPendientes(socket, logger);

    socket.ev.on("creds.update", () => {
      void ejecutarSinPropagar("guardar credenciales", saveCreds);
    });

    socket.ev.on("connection.update", (estado) => {
      if (estado.qr) {
        logger.info("escanea el QR con el número de prueba");
        qrcode.generate(estado.qr, { small: true });
      }

      if (estado.connection === "open") {
        logger.info("conexión con WhatsApp abierta");
        actividad.registrarConexion(true, Date.now());
        void ejecutarSinPropagar("registrar grupos", () => registrarGruposDisponibles(socket));
        void ejecutarSinPropagar("alConectar", () => opciones.alConectar(socket));
        return;
      }

      if (estado.connection === "close") {
        actividad.registrarConexion(false, Date.now());
        detenerRevisionPendientes();
        manejarCierre(estado);
      }
    });

    socket.ev.on("messaging-history.set", ({ messages }) => {
      logger.info({ cantidad: messages.length }, "WhatsApp entregó mensajes antiguos");
      void ejecutarSinPropagar("alHistorial", () => opciones.alHistorial?.(messages));
    });

    socket.ev.on("messages.upsert", ({ messages, type }) => {
      actividad.registrarMensaje(Date.now());
      logger.debug(
        { tipo: type, cantidad: messages.length, privados: messages.filter((m) => !m.key.remoteJid?.endsWith("@g.us")).length },
        "mensajes recibidos de WhatsApp",
      );
      if (type !== TIPO_MENSAJES_NUEVOS) {
        void ejecutarSinPropagar("alHistorial", () => opciones.alHistorial?.(messages));
        for (const mensaje of messages.filter((candidato) => esMensajePrivadoReciente(candidato, Date.now()))) {
          void ejecutarSinPropagar("alMensaje", () => opciones.alMensaje(socket, mensaje));
        }
        return;
      }
      for (const mensaje of messages) {
        void ejecutarSinPropagar("alMensaje", () => opciones.alMensaje(socket, mensaje));
      }
    });
  };

  const manejarCierre = (estado: Partial<ConnectionState>): void => {
    const codigo = obtenerCodigoDesconexion(estado);

    if (detenida) {
      logger.info("conexión cerrada por apagado del bot");
      return;
    }

    if (codigo === DisconnectReason.connectionReplaced) {
      logger.error(
        { codigo },
        "otra copia de Pipo está usando esta misma sesión de WhatsApp: no me reconecto para no pelear con ella. Cierra la otra copia y vuelve a encenderme",
      );
      opciones.alPerderSesion?.("sesion-reemplazada");
      return;
    }

    if (!debeReconectar(codigo)) {
      logger.error(
        { codigo },
        "sesión cerrada desde el teléfono: borra la carpeta auth y vuelve a escanear",
      );
      opciones.alPerderSesion?.("sesion-cerrada");
      return;
    }

    logger.warn({ codigo, esperaMs: MS_ESPERA_RECONEXION }, "conexión cerrada, reconectando");
    setTimeout(() => {
      if (detenida) {
        return;
      }
      void ejecutarSinPropagar("reconexión", conectar);
    }, MS_ESPERA_RECONEXION);
  };

  await conectar();

  return {
    estado: () => actividad.estado(),
    detener: (): void => {
      detenida = true;
      clearInterval(vigilanteSilencio);
      void socketActual?.end(undefined);
      logger.info("conexión con WhatsApp detenida");
    },
  };
}
