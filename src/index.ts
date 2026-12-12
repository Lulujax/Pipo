import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { generateMessageIDV2, type WAMessage, type WASocket } from "baileys";
import { buscarInmuebles } from "./busqueda/buscador.js";
import { crearLector } from "./busqueda/lector.js";
import { crearHistorialChat } from "./datos/historialChat.js";
import { crearSesionesPaginas } from "./busqueda/sesionesPaginas.js";
import { leerEntorno } from "./config/entorno.js";
import { abrirBaseDatos } from "./datos/baseDatos.js";
import { crearRepositorioGrupos } from "./datos/repositorioGrupos.js";
import { crearRepositorioInmuebles } from "./datos/repositorioInmuebles.js";
import { crearRepositorioMensajes } from "./datos/repositorioMensajes.js";
import { crearColaEnvio, type EnvioMensaje } from "./envio/colaEnvio.js";
import { crearClienteIaOpenAi } from "./ia/clienteIa.js";
import { extraerInmueble } from "./ia/extractorInmuebles.js";
import { interpretarConsulta } from "./ia/interpreteConsultas.js";
import { formatearEstado, marcarComoPipo } from "./respuestas/formateador.js";
import { crearArmadorResultados } from "./respuestas/armadorResultados.js";
import { esErrorDeRed } from "./logs/erroresRed.js";
import { configurarNivelLogger, logger as loggerPorDefecto } from "./logs/logger.js";
import { iniciarConexion, type ConexionWhatsApp } from "./whatsapp/conexion.js";
import { crearProcesadorComandos } from "./whatsapp/comandosGrupos.js";
import { SUFIJO_JID_GRUPO, extraerUsuarioDeJid } from "./whatsapp/contactos.js";
import {
  crearManejadorConsultas,
  type ManejadorConsultas,
} from "./whatsapp/manejadorConsultas.js";
import {
  crearManejadorGrupos,
  type ManejadorGrupos,
} from "./whatsapp/manejadorGrupos.js";

export const RUTA_ARCHIVO_ENTORNO = ".env";
export const RUTA_BASE_DATOS = "data/pipo.db";
export const CODIGO_SALIDA_ERROR_INESPERADO = 1;
export const CODIGO_SALIDA_SESION_PERDIDA = 2;
export const JID_ESTADOS = "status@broadcast";

export interface SocketEnvio {
  sendMessage: WASocket["sendMessage"];
}

export interface DependenciasEnrutador {
  manejadorGrupos: ManejadorGrupos;
  manejadorConsultas: ManejadorConsultas;
}

export function cargarArchivoEntorno(rutaEntorno: string = RUTA_ARCHIVO_ENTORNO): void {
  if (!existsSync(rutaEntorno)) {
    throw new Error("No se encontró .env: copia .env.example a .env y configura tus datos");
  }
  process.loadEnvFile(rutaEntorno);
}

export function crearEnviadorWhatsApp(
  obtenerSocket: () => SocketEnvio | null,
  registrarEnviado: (idMensaje: string) => void = () => {},
): (envio: EnvioMensaje) => Promise<void> {
  if (typeof obtenerSocket !== "function") {
    throw new Error("obtenerSocket debe ser una función");
  }

  return async (envio: EnvioMensaje): Promise<void> => {
    const socket = obtenerSocket();
    if (!socket) {
      throw new Error("No hay conexión activa con WhatsApp para enviar mensajes");
    }

    const messageId = generateMessageIDV2();
    registrarEnviado(messageId);

    if (envio.reenviar !== undefined) {
      await socket.sendMessage(envio.chat, { forward: envio.reenviar }, { messageId });
      return;
    }

    if (envio.rutaImagen !== undefined) {
      await socket.sendMessage(
        envio.chat,
        { image: { url: envio.rutaImagen }, caption: marcarComoPipo(envio.texto) },
        { messageId },
      );
      return;
    }

    await socket.sendMessage(envio.chat, { text: marcarComoPipo(envio.texto) }, { messageId });
  };
}

export function crearEnrutadorMensajes(
  dependencias: DependenciasEnrutador,
): (socket: WASocket, mensaje: WAMessage) => Promise<void> {
  if (typeof dependencias?.manejadorGrupos !== "function") {
    throw new Error("manejadorGrupos debe ser una función");
  }
  if (typeof dependencias?.manejadorConsultas !== "function") {
    throw new Error("manejadorConsultas debe ser una función");
  }

  return async (socket: WASocket, mensaje: WAMessage): Promise<void> => {
    const jid = mensaje?.key?.remoteJid;
    if (typeof jid !== "string" || jid.length === 0 || jid === JID_ESTADOS) {
      return;
    }

    if (jid.endsWith(SUFIJO_JID_GRUPO)) {
      await dependencias.manejadorGrupos(mensaje, socket);
      return;
    }

    await dependencias.manejadorConsultas(mensaje);
  };
}

export async function iniciarPipo(): Promise<void> {
  cargarArchivoEntorno();
  const entorno = leerEntorno(process.env);
  const logger = configurarNivelLogger(entorno.LOG_LEVEL);

  logger.info(
    {
      modelo: entorno.IA_MODELO,
    },
    "Pipo arrancando",
  );

  const manejarErrorInesperado = (error: unknown): void => {
    if (esErrorDeRed(error)) {
      logger.warn({ error: error instanceof Error ? error.message : String(error) }, "se cortó la red, Pipo sigue encendido");
      return;
    }
    logger.error(
      { error: error instanceof Error ? (error.stack ?? error.message) : String(error) },
      "error inesperado, Pipo se apaga",
    );
    process.exit(CODIGO_SALIDA_ERROR_INESPERADO);
  };
  process.on("uncaughtException", manejarErrorInesperado);
  process.on("unhandledRejection", manejarErrorInesperado);

  const baseDatos = abrirBaseDatos(RUTA_BASE_DATOS);
  const repositorio = crearRepositorioInmuebles(baseDatos, logger);
  const clienteIa = crearClienteIaOpenAi(
    {
      baseUrl: entorno.IA_BASE_URL,
      apiKey: entorno.IA_API_KEY,
      modelo: entorno.IA_MODELO,
    },
    { logger },
  );

  const repositorioGrupos = crearRepositorioGrupos(baseDatos);
  logger.info({ gruposActivos: repositorioGrupos.listarActivos().length }, "grupos activados");

  let socketActual: WASocket | null = null;
  const idsEnviados = new Set<string>();
  const enviar = crearEnviadorWhatsApp(
    () => socketActual,
    (idMensaje) => idsEnviados.add(idMensaje),
  );
  let conexionActual: ConexionWhatsApp | null = null;
  const procesarComando = crearProcesadorComandos({
    repositorio: repositorioGrupos,
    obtenerEstado: () => {
      const actividad = conexionActual?.estado();
      return formatearEstado({
        conectado: actividad?.conectado ?? false,
        ultimoMensajeMs: actividad?.ultimoMensajeMs ?? null,
        ahoraMs: Date.now(),
        gruposActivos: repositorioGrupos.listarActivos().length,
        pendientes: repositorioMensajes.contarPendientes(),
        modeloIa: entorno.IA_MODELO,
      });
    },
    obtenerGrupos: async () => {
      if (!socketActual) {
        throw new Error("No hay conexión activa con WhatsApp");
      }
      const grupos = Object.values(await socketActual.groupFetchAllParticipating());
      return grupos.map((grupo) => ({ id: grupo.id, nombre: grupo.subject }));
    },
    logger,
  });
  const cola = crearColaEnvio({
    enviar,
    msEntreMensajes: entorno.ENVIO_MS_ENTRE_MENSAJES,
    msDentroDelGrupo: entorno.ENVIO_MS_DENTRO_DEL_GRUPO,
    maxPorMinuto: entorno.ENVIO_MAX_POR_MINUTO,
    logger,
  });

  const repositorioMensajes = crearRepositorioMensajes(baseDatos);
  const limpiarGruposNoActivados = (): void => {
    const borrados = repositorioMensajes.borrarDeGruposNoActivados();
    if (borrados > 0) {
      logger.info({ borrados }, "mensajes de grupos no activados borrados");
    }
  };
  limpiarGruposNoActivados();
  const leerPublicacion = crearManejadorGrupos({
    estaActivo: repositorioGrupos.estaActivo,
    extraer: async (texto) => {
      let falloIa: unknown = null;
      const inmueble = await extraerInmueble(
        texto,
        {
          completar: (sistema, usuario) =>
            clienteIa.completar(sistema, usuario).catch((error: unknown) => {
              falloIa = error;
              throw error;
            }),
        },
        logger,
      );
      if (falloIa !== null) {
        throw falloIa;
      }
      return inmueble;
    },
    repositorio,
    logger,
  });

  const lector = crearLector({
    repositorio: repositorioMensajes,
    procesar: async (mensaje) => {
      if (!socketActual) {
        throw new Error("No hay conexión activa con WhatsApp");
      }
      await leerPublicacion(mensaje, socketActual);
    },
    logger,
  });

  const guardarMensajes = (mensajes: WAMessage[]): void => {
    const nuevos = repositorioMensajes.guardar(mensajes);
    if (nuevos > 0) {
      logger.info({ nuevos }, "mensajes de grupos anotados");
    }
  };
  const manejadorGrupos = async (mensaje: WAMessage): Promise<void> => guardarMensajes([mensaje]);

  const manejadorConsultas = crearManejadorConsultas({
    numeroAgente: entorno.NUMERO_AGENTE,
    obtenerIdentidad: () => ({
      numero: extraerUsuarioDeJid(socketActual?.user?.id),
      lid: extraerUsuarioDeJid(socketActual?.user?.lid),
    }),
    fueEnviadoPorPipo: (idMensaje) => idsEnviados.has(idMensaje),
    procesarComando: async (texto) => {
      const respuesta = await procesarComando(texto);
      if (respuesta !== null) {
        limpiarGruposNoActivados();
      }
      return respuesta;
    },
    ponerAlDia: (filtros, alEmpezar) => lector(filtros.tipo, alEmpezar),
    interpretar: (texto, contexto) => interpretarConsulta(texto, clienteIa, logger, contexto),
    buscar: (filtros) => buscarInmuebles(repositorio, filtros, logger),
    sesiones: crearSesionesPaginas(baseDatos),
    historial: crearHistorialChat(baseDatos),
    cola,
    armarEnvios: crearArmadorResultados({
      repositorio: repositorioMensajes,
      resolverTelefonoDeLid: async (lid) =>
        (await socketActual?.signalRepository.lidMapping.getPNForLID(lid)) ?? null,
    }),
    logger,
  });

  const alMensaje = crearEnrutadorMensajes({
    manejadorGrupos,
    manejadorConsultas,
  });

  try {
    const conexion = await iniciarConexion({
      alConectar: (socket) => {
        socketActual = socket;
        logger.info("escribe 'ayuda' en tu chat contigo mismo para empezar");
      },
      alMensaje,
      alHistorial: guardarMensajes,
      alPerderSesion: (motivo) => {
        logger.error({ motivo }, "Pipo se apaga porque ya no puede usar la sesión de WhatsApp");
        baseDatos.close();
        process.exit(CODIGO_SALIDA_SESION_PERDIDA);
      },
    });
    conexionActual = conexion;

    let apagando = false;
    const manejarSalida = (): void => {
      if (apagando) {
        return;
      }
      apagando = true;
      logger.info("apagando Pipo");
      socketActual = null;
      conexion.detener();
      baseDatos.close();
      process.exit(0);
    };

    process.once("SIGINT", manejarSalida);
  } catch (error) {
    baseDatos.close();
    throw error;
  }
}

const esEjecucionDirecta =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (esEjecucionDirecta) {
  iniciarPipo().catch((error: unknown) => {
    const mensaje = error instanceof Error ? error.message : String(error);
    loggerPorDefecto.error({ error: mensaje }, "error fatal al iniciar Pipo");
    process.exit(1);
  });
}
