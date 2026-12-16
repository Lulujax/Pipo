import { existsSync } from "node:fs";
import path from "node:path";
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type ConnectionState,
  type Contact,
  type WAMessage,
  type WAMessageUpdate,
  type WASocket,
} from "baileys";
import qrcode from "qrcode-terminal";
import { logger as loggerPorDefecto } from "../logs/logger.js";
import { crearRastreadorActividad, type EstadoActividad } from "./actividad.js";
import { instalarEntregaPendientes } from "./entregaPendientes.js";

export const MS_ESPERA_RECONEXION = 5000;
export const TIPO_MENSAJES_NUEVOS = "notify";
export const MS_REVISION_SILENCIO = 10 * 60 * 1000;
export const VENTANA_MENSAJE_RECIENTE_MS = 10 * 60 * 1000;
export const VENTANA_MENSAJE_PENDIENTE_MS = 12 * 60 * 60 * 1000;

export type OrigenMensajes = "nuevos" | "recuperados" | "historial";
export type MotivoSesionPerdida = "sesion-reemplazada" | "sesion-cerrada";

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
  const esPersona = typeof jid === "string" && (jid.endsWith("@s.whatsapp.net") || jid.endsWith("@lid"));
  if (!esPersona || !Number.isFinite(segundos) || segundos <= 0) {
    return false;
  }
  return ahoraMs - segundos * 1000 <= ventanaMs;
}

export function elegirMensajesPorResponder(
  mensajes: readonly WAMessage[],
  origen: OrigenMensajes,
  ahoraMs: number,
): WAMessage[] {
  if (origen === "historial") {
    return [];
  }
  const ventanaMs = origen === "nuevos" ? VENTANA_MENSAJE_PENDIENTE_MS : VENTANA_MENSAJE_RECIENTE_MS;
  return mensajes.filter((mensaje) => esMensajePrivadoReciente(mensaje, ahoraMs, ventanaMs));
}

export interface OpcionesConexion {
  nombre: string;
  carpetaSesion: string;
  instruccionQr: string;
  soloLectura: boolean;
  alConectar: (socket: WASocket) => void | Promise<void>;
  alDesconectar: () => void;
  alMensajes: (mensajes: WAMessage[], origen: OrigenMensajes) => void | Promise<void>;
  alActualizar?: (cambios: WAMessageUpdate[]) => void | Promise<void>;
  alContactos?: (contactos: Partial<Contact>[]) => void | Promise<void>;
  alPerderSesion: (motivo: MotivoSesionPerdida) => void;
}

export interface ConexionWhatsApp {
  detener: () => void;
  estado: () => EstadoActividad;
  primeraApertura: Promise<void>;
}

export function haySesionGuardada(carpetaSesion: string): boolean {
  return existsSync(path.join(carpetaSesion, "creds.json"));
}

export function obtenerCodigoDesconexion(estado: Partial<ConnectionState>): number | null {
  const errorCierre = estado.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined;
  const codigo = errorCierre?.output?.statusCode;
  return typeof codigo === "number" ? codigo : null;
}

export function debeReconectar(codigoDesconexion: number | null): boolean {
  return (
    codigoDesconexion !== DisconnectReason.loggedOut && codigoDesconexion !== DisconnectReason.connectionReplaced
  );
}

export function bloquearEnvios(socket: Pick<WASocket, "sendMessage" | "relayMessage">): void {
  const rechazar = async (): Promise<never> => {
    throw new Error("Esta conexión es de solo lectura: no puede enviar mensajes");
  };
  socket.sendMessage = rechazar;
  socket.relayMessage = rechazar;
}

export async function iniciarConexion(opciones: OpcionesConexion): Promise<ConexionWhatsApp> {
  if (typeof opciones?.alConectar !== "function" || typeof opciones?.alMensajes !== "function") {
    throw new Error("alConectar y alMensajes son obligatorios para iniciar la conexión");
  }
  if (!opciones.nombre?.trim() || !opciones.carpetaSesion?.trim()) {
    throw new Error("La conexión necesita un nombre y una carpeta de sesión");
  }

  const registro = loggerPorDefecto.child({ conexion: opciones.nombre });
  let detenida = false;
  let socketActual: WASocket | null = null;
  let avisarApertura: () => void = () => {};
  const primeraApertura = new Promise<void>((resolver) => {
    avisarApertura = resolver;
  });

  const ejecutarSinPropagar = async (etiqueta: string, tarea: () => unknown): Promise<void> => {
    try {
      await tarea();
    } catch (error) {
      registro.error({ error: String(error) }, `falló ${etiqueta}`);
    }
  };

  const actividad = crearRastreadorActividad();
  const vigilanteSilencio = setInterval(() => {
    if (opciones.soloLectura && actividad.haySilencio(Date.now())) {
      registro.warn("llevo más de 3 horas conectado sin recibir mensajes: puede que WhatsApp me haya desconectado en silencio");
    }
  }, MS_REVISION_SILENCIO);
  vigilanteSilencio.unref();

  const conectar = async (): Promise<void> => {
    registro.info("iniciando conexión con WhatsApp");
    const { state, saveCreds } = await useMultiFileAuthState(opciones.carpetaSesion);
    const { version } = await fetchLatestBaileysVersion();

    const socket = makeWASocket({
      version,
      auth: state,
      logger: registro.child({ modulo: "baileys" }, { level: "warn" }),
      syncFullHistory: opciones.soloLectura,
      shouldSyncHistoryMessage: () => opciones.soloLectura,
      markOnlineOnConnect: !opciones.soloLectura,
    });
    if (opciones.soloLectura) {
      bloquearEnvios(socket);
    }
    socketActual = socket;
    const detenerRevisionPendientes = instalarEntregaPendientes(socket, registro);

    const entregarMensajes = (mensajes: WAMessage[], origen: OrigenMensajes): void => {
      void ejecutarSinPropagar("la entrega de mensajes", () => opciones.alMensajes(mensajes, origen));
    };
    const entregarContactos = (contactos: Partial<Contact>[]): void => {
      void ejecutarSinPropagar("la entrega de contactos", () => opciones.alContactos?.(contactos));
    };

    socket.ev.on("creds.update", () => {
      void ejecutarSinPropagar("guardar credenciales", saveCreds);
    });

    socket.ev.on("connection.update", (estado) => {
      if (estado.qr) {
        registro.info(opciones.instruccionQr);
        qrcode.generate(estado.qr, { small: true });
      }

      if (estado.connection === "open") {
        registro.info("conexión con WhatsApp abierta");
        actividad.registrarConexion(true, Date.now());
        avisarApertura();
        void ejecutarSinPropagar("alConectar", () => opciones.alConectar(socket));
        return;
      }

      if (estado.connection === "close") {
        actividad.registrarConexion(false, Date.now());
        detenerRevisionPendientes();
        opciones.alDesconectar();
        manejarCierre(estado);
      }
    });

    socket.ev.on("messaging-history.set", ({ messages, contacts }) => {
      registro.info({ mensajes: messages.length, contactos: contacts.length }, "WhatsApp entregó datos antiguos");
      entregarContactos(contacts);
      entregarMensajes(messages, "historial");
    });

    socket.ev.on("messages.upsert", ({ messages, type }) => {
      actividad.registrarMensaje(Date.now());
      registro.debug({ tipo: type, cantidad: messages.length }, "mensajes recibidos de WhatsApp");
      entregarMensajes(messages, type === TIPO_MENSAJES_NUEVOS ? "nuevos" : "recuperados");
    });

    socket.ev.on("messages.update", (cambios) => {
      void ejecutarSinPropagar("la entrega de cambios", () => opciones.alActualizar?.(cambios));
    });

    socket.ev.on("contacts.upsert", entregarContactos);
    socket.ev.on("contacts.update", entregarContactos);
  };

  const programarReconexion = (): void => {
    setTimeout(() => {
      if (detenida) {
        return;
      }
      conectar().catch((error: unknown) => {
        registro.warn({ error: String(error) }, "no se pudo reconectar, lo intento de nuevo");
        programarReconexion();
      });
    }, MS_ESPERA_RECONEXION);
  };

  const perderSesion = (motivo: MotivoSesionPerdida): void => {
    detenida = true;
    clearInterval(vigilanteSilencio);
    opciones.alPerderSesion(motivo);
  };

  const manejarCierre = (estado: Partial<ConnectionState>): void => {
    const codigo = obtenerCodigoDesconexion(estado);

    if (detenida) {
      registro.info("conexión cerrada por apagado del bot");
      return;
    }

    if (codigo === DisconnectReason.connectionReplaced) {
      registro.error(
        { codigo },
        "otra copia de Pipo está usando esta misma sesión: no me reconecto para no pelear con ella. Cierra la otra copia y vuelve a encenderme",
      );
      perderSesion("sesion-reemplazada");
      return;
    }

    if (!debeReconectar(codigo)) {
      registro.error(
        { codigo, carpeta: opciones.carpetaSesion },
        "sesión cerrada desde el teléfono: borra esa carpeta, vuelve a encenderme y escanea el QR",
      );
      perderSesion("sesion-cerrada");
      return;
    }

    registro.warn({ codigo, esperaMs: MS_ESPERA_RECONEXION }, "conexión cerrada, reconectando");
    programarReconexion();
  };

  await conectar();

  return {
    primeraApertura,
    estado: () => actividad.estado(),
    detener: (): void => {
      detenida = true;
      clearInterval(vigilanteSilencio);
      void socketActual?.end(undefined);
      registro.info("conexión con WhatsApp detenida");
    },
  };
}
