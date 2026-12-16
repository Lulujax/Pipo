import { existsSync } from "node:fs";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import type { WAMessage, WASocket } from "baileys";
import { buscarInmuebles } from "./busqueda/buscador.js";
import { crearLector } from "./busqueda/lector.js";
import { crearSesionesPaginas } from "./busqueda/sesionesPaginas.js";
import { encontrarVendidos, type AvisoVenta } from "./busqueda/vendidos.js";
import { leerEntorno, type Entorno } from "./config/entorno.js";
import { abrirBaseDatos } from "./datos/baseDatos.js";
import { crearHistorialChat } from "./datos/historialChat.js";
import { crearRepositorioContactos } from "./datos/repositorioContactos.js";
import { crearRepositorioGrupos } from "./datos/repositorioGrupos.js";
import { crearRepositorioInmuebles, type InmuebleGuardado } from "./datos/repositorioInmuebles.js";
import { crearRepositorioMensajes } from "./datos/repositorioMensajes.js";
import { crearColaEnvio } from "./envio/colaEnvio.js";
import { crearEnviadorWhatsApp } from "./envio/enviadorWhatsApp.js";
import { crearClienteIaOpenAi, type ClienteIa } from "./ia/clienteIa.js";
import { extraerInmueble } from "./ia/extractorInmuebles.js";
import { interpretarConsulta } from "./ia/interpreteConsultas.js";
import { esErrorDeRed } from "./logs/erroresRed.js";
import { configurarNivelLogger, logger as loggerPorDefecto } from "./logs/logger.js";
import { crearArmadorResultados } from "./respuestas/armadorResultados.js";
import { crearResolutorContacto, recordarTelefonos } from "./respuestas/fichaContacto.js";
import { formatearEstado } from "./respuestas/formateador.js";
import { crearAccesoGrupos } from "./whatsapp/accesoGrupos.js";
import { pedirAgendaSiFalta } from "./whatsapp/agenda.js";
import { crearVigilanteCambios } from "./whatsapp/cambiosPublicaciones.js";
import { crearProcesadorComandos } from "./whatsapp/comandosGrupos.js";
import {
  elegirMensajesPorResponder,
  haySesionGuardada,
  iniciarConexion,
  type ConexionWhatsApp,
  type MotivoSesionPerdida,
} from "./whatsapp/conexion.js";
import { extraerUsuarioDeJid } from "./whatsapp/contactos.js";
import { crearManejadorConsultas } from "./whatsapp/manejadorConsultas.js";
import { crearManejadorGrupos } from "./whatsapp/manejadorGrupos.js";

export const RUTA_ARCHIVO_ENTORNO = ".env";
export const RUTA_BASE_DATOS = "data/pipo.db";
export const CODIGO_SALIDA_ERROR_INESPERADO = 1;
export const CODIGO_SALIDA_SESION_PERDIDA = 2;
export const CARPETA_SESION_GRUPOS = "auth";
export const CARPETA_SESION_PIPO = "auth-pipo";
export const MS_ANTES_DE_PEDIR_AGENDA = 30_000;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

export function cargarArchivoEntorno(rutaEntorno: string = RUTA_ARCHIVO_ENTORNO): void {
  if (!existsSync(rutaEntorno)) {
    throw new Error("No se encontró .env: copia .env.example a .env y configura tus datos");
  }
  process.loadEnvFile(rutaEntorno);
}

export function calcularFechaMinima(diasMaximos: number, ahoraMs: number): string {
  if (!Number.isInteger(diasMaximos) || diasMaximos < 1 || !Number.isFinite(ahoraMs)) {
    throw new Error("Los días máximos deben ser un entero positivo");
  }
  return new Date(ahoraMs - diasMaximos * MS_POR_DIA).toISOString();
}

export function usanElMismoNumero(numeroPipo: string | null, numeroGrupos: string | null): boolean {
  return numeroPipo !== null && numeroPipo === numeroGrupos;
}

function vigilarErroresInesperados(registro: typeof loggerPorDefecto): void {
  const manejarErrorInesperado = (error: unknown): void => {
    if (esErrorDeRed(error)) {
      registro.warn(
        { error: error instanceof Error ? error.message : String(error) },
        "se cortó la red, Pipo sigue encendido",
      );
      return;
    }
    registro.error(
      { error: error instanceof Error ? (error.stack ?? error.message) : String(error) },
      "error inesperado, Pipo se apaga",
    );
    process.exit(CODIGO_SALIDA_ERROR_INESPERADO);
  };
  process.on("uncaughtException", manejarErrorInesperado);
  process.on("unhandledRejection", manejarErrorInesperado);
}

function crearExtractor(clienteIa: ClienteIa, registro: typeof loggerPorDefecto) {
  return async (texto: string) => {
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
      registro,
    );
    if (falloIa !== null) {
      throw falloIa;
    }
    return inmueble;
  };
}

function armarPipo(entorno: Entorno, registro: typeof loggerPorDefecto) {
  let socketPipo: WASocket | null = null;
  let socketGrupos: WASocket | null = null;
  const conexiones: { pipo: ConexionWhatsApp | null; grupos: ConexionWhatsApp | null } = { pipo: null, grupos: null };

  const baseDatos = abrirBaseDatos(RUTA_BASE_DATOS);
  const obtenerFechaMinima = (): string => calcularFechaMinima(entorno.DIAS_MAXIMOS_PUBLICACION, Date.now());
  const repositorioInmuebles = crearRepositorioInmuebles(baseDatos, registro, obtenerFechaMinima);
  const repositorioMensajes = crearRepositorioMensajes(baseDatos, obtenerFechaMinima);
  const repositorioGrupos = crearRepositorioGrupos(baseDatos);
  const contactos = crearRepositorioContactos(baseDatos);
  const sesiones = crearSesionesPaginas(baseDatos);
  const accesoGrupos = crearAccesoGrupos(() => socketGrupos, registro);
  const clienteIa = crearClienteIaOpenAi(
    { baseUrl: entorno.IA_BASE_URL, apiKey: entorno.IA_API_KEY, modelo: entorno.IA_MODELO },
    { logger: registro },
  );

  const limpiarGruposNoActivados = (): void => {
    const borrados = repositorioMensajes.borrarDeGruposNoActivados();
    if (borrados > 0) {
      registro.info({ borrados }, "mensajes de grupos no activados borrados");
    }
  };

  const apagar = (codigo: number): void => {
    conexiones.pipo?.detener();
    conexiones.grupos?.detener();
    baseDatos.close();
    process.exit(codigo);
  };

  const exigirNumerosDistintos = (): void => {
    const numeroPipo = extraerUsuarioDeJid(socketPipo?.user?.id);
    if (usanElMismoNumero(numeroPipo, accesoGrupos.numeroPropio())) {
      registro.error(
        `las dos conexiones usan el mismo número: me apago sin enviar nada. Borra la carpeta ${CARPETA_SESION_PIPO} y escanea ese QR con el número propio de Pipo`,
      );
      apagar(CODIGO_SALIDA_SESION_PERDIDA);
    }
  };

  const vigilante = crearVigilanteCambios({
    repositorio: repositorioMensajes,
    estaActivo: repositorioGrupos.estaActivo,
    quitarDeBusquedas: sesiones.quitar,
    logger: registro,
  });

  const alAvisarVenta = (aviso: AvisoVenta): void => {
    const vendidos = encontrarVendidos(
      aviso,
      repositorioInmuebles.buscarCandidatos({ tipo: aviso.inmueble.tipo }),
    );
    for (const vendido of vendidos) {
      repositorioMensajes.marcarBaja(vendido.idMensaje, aviso.publicadoEn);
      sesiones.quitar(vendido.idMensaje);
    }
    registro.info({ marcados: vendidos.length }, "aviso de venta revisado contra lo guardado");
  };

  const leerPublicacion = crearManejadorGrupos({
    estaActivo: repositorioGrupos.estaActivo,
    extraer: crearExtractor(clienteIa, registro),
    repositorio: repositorioInmuebles,
    alAvisarVenta,
    logger: registro,
  });

  const lector = crearLector({
    repositorio: repositorioMensajes,
    procesar: (mensaje) => leerPublicacion(mensaje, accesoGrupos),
    logger: registro,
  });

  const cola = crearColaEnvio({
    enviar: crearEnviadorWhatsApp(() => socketPipo),
    msEntreMensajes: entorno.ENVIO_MS_ENTRE_MENSAJES,
    msDentroDelGrupo: entorno.ENVIO_MS_DENTRO_DEL_GRUPO,
    maxPorMinuto: entorno.ENVIO_MAX_POR_MINUTO,
    logger: registro,
  });

  const resolverContacto = crearResolutorContacto({
    repositorio: repositorioMensajes,
    contactos,
    telefonoDeLid: accesoGrupos.telefonoDeLid,
    numeroPropio: accesoGrupos.numeroPropio,
  });

  const filtrarContactables = async (resultados: readonly InmuebleGuardado[]): Promise<InmuebleGuardado[]> => {
    const contactables: InmuebleGuardado[] = [];
    for (const inmueble of resultados) {
      if ((await resolverContacto(inmueble)) === null) {
        registro.warn({ idInmueble: inmueble.id }, "inmueble sin ningún teléfono: no se muestra");
      } else {
        contactables.push(inmueble);
      }
    }
    return contactables;
  };

  const procesarComando = crearProcesadorComandos({
    repositorio: repositorioGrupos,
    obtenerGrupos: accesoGrupos.listarGrupos,
    obtenerEstado: () => {
      const describir = (conexion: ConexionWhatsApp | null) => ({
        conectado: conexion?.estado().conectado ?? false,
        ultimoMensajeMs: conexion?.estado().ultimoMensajeMs ?? null,
      });
      return formatearEstado({
        pipo: describir(conexiones.pipo),
        grupos: describir(conexiones.grupos),
        ahoraMs: Date.now(),
        gruposActivos: repositorioGrupos.listarActivos().length,
        pendientes: repositorioMensajes.contarPendientes(),
        modeloIa: entorno.IA_MODELO,
      });
    },
    logger: registro,
  });

  const responder = crearManejadorConsultas({
    numeroAgente: entorno.NUMERO_AGENTE,
    accesoAbierto: entorno.ACCESO_PIPO === "abierto",
    hayConexionGrupos: accesoGrupos.conectado,
    filtrarContactables,
    procesarComando: async (texto) => {
      const respuesta = await procesarComando(texto);
      if (respuesta !== null) {
        limpiarGruposNoActivados();
      }
      return respuesta;
    },
    ponerAlDia: async (filtros, alEmpezar) => {
      const lectura = await lector(filtros.tipo, alEmpezar);
      await recordarAsesores().catch((error: unknown) => {
        registro.warn({ error: String(error) }, "no se pudieron guardar los teléfonos de los asesores");
      });
      return lectura;
    },
    interpretar: (texto, contexto) => interpretarConsulta(texto, clienteIa, registro, contexto),
    buscar: (filtros) => buscarInmuebles(repositorioInmuebles, filtros, registro),
    sesiones,
    historial: crearHistorialChat(baseDatos),
    cola,
    armarEnvios: crearArmadorResultados({
      repositorio: repositorioMensajes,
      resolverContacto,
      descargar: accesoGrupos.descargar,
      logger: registro,
    }),
    logger: registro,
  });

  const guardarMensajes = (mensajes: WAMessage[]): void => {
    const nuevos = repositorioMensajes.guardar(mensajes);
    if (nuevos > 0) {
      registro.info({ nuevos }, "mensajes de grupos anotados");
    }
    vigilante.alGuardar(mensajes);
  };

  const recordarAsesores = async (): Promise<void> => {
    const recordados = await recordarTelefonos(repositorioMensajes, contactos, accesoGrupos.telefonoDeLid);
    if (recordados > 0) {
      registro.info({ recordados }, "teléfonos de asesores guardados para cuando no haya conexión");
    }
  };

  const conectarPipo = async (): Promise<void> => {
    conexiones.pipo = await iniciarConexion({
      nombre: "pipo",
      carpetaSesion: CARPETA_SESION_PIPO,
      instruccionQr: "QR DE PIPO: escanéalo con el WhatsApp del número propio de Pipo, nunca con el de Sandra",
      soloLectura: false,
      alConectar: (socket) => {
        socketPipo = socket;
        exigirNumerosDistintos();
        registro.info("Pipo listo: escríbele 'ayuda' a su número");
      },
      alDesconectar: () => {
        socketPipo = null;
      },
      alMensajes: async (mensajes, origen) => {
        await Promise.all(elegirMensajesPorResponder(mensajes, origen, Date.now()).map(responder));
      },
      alPerderSesion: (motivo: MotivoSesionPerdida) => {
        registro.error({ motivo }, "Pipo se apaga porque perdió su propio número y no puede responder");
        apagar(CODIGO_SALIDA_SESION_PERDIDA);
      },
    });
  };

  const conectarGrupos = async (): Promise<void> => {
    conexiones.grupos = await iniciarConexion({
      nombre: "grupos",
      carpetaSesion: CARPETA_SESION_GRUPOS,
      instruccionQr: "QR DE LOS GRUPOS: escanéalo con el WhatsApp que está en los grupos (el de Sandra)",
      soloLectura: true,
      alConectar: async (socket) => {
        socketGrupos = socket;
        exigirNumerosDistintos();
        await recordarAsesores();
        await setTimeout(MS_ANTES_DE_PEDIR_AGENDA);
        if (socketGrupos === socket) {
          await pedirAgendaSiFalta(socket, contactos, registro);
        }
      },
      alDesconectar: () => {
        socketGrupos = null;
      },
      alMensajes: guardarMensajes,
      alActualizar: vigilante.alActualizar,
      alContactos: (nuevos) => {
        contactos.guardar(nuevos);
        if (nuevos.some((contacto) => contacto.name)) {
          registro.info({ contactosConNombre: contactos.contarConNombreGuardado() }, "agenda actualizada");
        }
      },
      alPerderSesion: (motivo: MotivoSesionPerdida) => {
        registro.error({ motivo }, "sin acceso a los grupos: Pipo sigue respondiendo solo con lo guardado");
      },
    });
  };

  limpiarGruposNoActivados();
  registro.info({ gruposActivos: repositorioGrupos.listarActivos().length }, "grupos activados");
  return { conectarPipo, conectarGrupos, conexiones, apagar };
}

export async function iniciarPipo(): Promise<void> {
  cargarArchivoEntorno();
  const entorno = leerEntorno(process.env);
  const registro = configurarNivelLogger(entorno.LOG_LEVEL);
  registro.info({ modelo: entorno.IA_MODELO, acceso: entorno.ACCESO_PIPO }, "Pipo arrancando");
  if (entorno.ACCESO_PIPO === "abierto") {
    registro.warn("acceso abierto: Pipo responderá a cualquiera que le escriba. Es solo para pruebas");
  }
  vigilarErroresInesperados(registro);

  const pipo = armarPipo(entorno, registro);
  process.once("SIGINT", () => {
    registro.info("apagando Pipo");
    pipo.apagar(0);
  });

  const esperarQrDePipo = !haySesionGuardada(CARPETA_SESION_PIPO);
  await pipo.conectarPipo();
  if (esperarQrDePipo) {
    await pipo.conexiones.pipo?.primeraApertura;
  }
  await pipo.conectarGrupos();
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
