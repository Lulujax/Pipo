import { existsSync } from "node:fs";
import type { WAMessage } from "baileys";
import type { Logger } from "pino";
import { z } from "zod";
import { paginar, type ResultadoBusqueda } from "../busqueda/buscador.js";
import type { SesionesPaginas } from "../busqueda/sesionesPaginas.js";
import type { InmuebleGuardado } from "../datos/repositorioInmuebles.js";
import { MAX_RESULTADOS, type FiltrosBusqueda } from "../dominio/filtros.js";
import type { ColaEnvio, EnvioMensaje } from "../envio/colaEnvio.js";
import type { ConsultaInterpretada, ContextoBusqueda } from "../ia/interpreteConsultas.js";
import { describirTexto, enmascararJid } from "../logs/enmascarar.js";
import { describirFiltros, empiezaConSaludo } from "../ia/interpreteConsultas.js";
import type { HistorialChat } from "../datos/historialChat.js";
import { logger as loggerPorDefecto } from "../logs/logger.js";
import {
  formatearAclaracion,
  formatearError,
  formatearInmueble,
  formatearResumen,
  formatearAvanceBusqueda,
  formatearCierre,
  formatearSinBusquedaPrevia,
  formatearSinMas,
  formatearSinResultados,
  formatearFaltantes,
  formatearFueraDeTema,
  formatearGracias,
  formatearSaludo,
  formatearSaludoBreve,
  formatearRevisando,
  PREFIJO_PIPO,
  SEPARADOR_RESULTADOS,
} from "../respuestas/formateador.js";
import type { ArmadorResultados } from "../respuestas/armadorResultados.js";
import { esChatDeAgente, esChatPropio, type ClaveMensaje, type IdentidadPropia } from "./contactos.js";
import { extraerTextoMensaje } from "./manejadorGrupos.js";

export interface DependenciasManejadorConsultas {
  numeroAgente: string | null;
  obtenerIdentidad: () => IdentidadPropia;
  fueEnviadoPorPipo: (idMensaje: string) => boolean;
  procesarComando: (texto: string) => Promise<string | null>;
  interpretar: (texto: string, contexto?: ContextoBusqueda) => Promise<ConsultaInterpretada>;
  buscar: (filtros: FiltrosBusqueda) => ResultadoBusqueda;
  sesiones: SesionesPaginas;
  historial?: HistorialChat;
  cola: ColaEnvio;
  ponerAlDia?: (
    filtros: FiltrosBusqueda,
    alEmpezar: (porLeer: number) => void,
  ) => Promise<{ sinLeer: number }>;
  existeArchivo?: (ruta: string) => boolean;
  armarEnvios?: ArmadorResultados;
  logger?: Logger;
}

export type ManejadorConsultas = (mensaje: WAMessage) => Promise<void>;

const ENCABEZADO_CONTACTO = "Contacto del asesor encargado";

export function pareceMensajeDePipo(mensaje: WAMessage, texto: string): boolean {
  if (typeof texto !== "string") {
    throw new Error("El texto debe ser una cadena de texto");
  }
  const contenido = mensaje?.message as
    | { extendedTextMessage?: { contextInfo?: { isForwarded?: boolean | null } | null } | null }
    | null
    | undefined;
  const reenviado = contenido?.extendedTextMessage?.contextInfo?.isForwarded === true;
  const limpio = texto.trim();
  return (
    reenviado ||
    limpio.startsWith(PREFIJO_PIPO.trim()) ||
    limpio === SEPARADOR_RESULTADOS ||
    limpio.includes(ENCABEZADO_CONTACTO)
  );
}

const esquemaMensajeConsulta = z.object({
  key: z.object({
    id: z.string().nullish(),
    remoteJid: z.string().min(1),
    remoteJidAlt: z.string().nullish(),
    fromMe: z.boolean().nullish(),
  }),
});

function enmascararChatSeguro(jid: string): string {
  try {
    return enmascararJid(jid);
  } catch {
    return `chat(${jid.length})`;
  }
}

function validarDependencias(dependencias: DependenciasManejadorConsultas): string | null {
  if (!dependencias || typeof dependencias !== "object") {
    throw new Error("Las dependencias del manejador de consultas son obligatorias");
  }
  const numero = dependencias.numeroAgente;
  if (numero !== null && (typeof numero !== "string" || !/^\d+$/.test(numero.trim()))) {
    throw new Error("El número de la agente debe contener solo dígitos");
  }
  if (
    typeof dependencias.obtenerIdentidad !== "function" ||
    typeof dependencias.fueEnviadoPorPipo !== "function" ||
    typeof dependencias.procesarComando !== "function"
  ) {
    throw new Error("obtenerIdentidad, fueEnviadoPorPipo y procesarComando deben ser funciones");
  }
  if (typeof dependencias.interpretar !== "function") {
    throw new Error("interpretar debe ser una función");
  }
  if (typeof dependencias.buscar !== "function") {
    throw new Error("buscar debe ser una función");
  }
  if (
    !dependencias.sesiones ||
    typeof dependencias.sesiones.guardar !== "function" ||
    typeof dependencias.sesiones.siguientePagina !== "function"
  ) {
    throw new Error("sesiones debe ser una instancia válida");
  }
  if (
    !dependencias.cola ||
    typeof dependencias.cola.encolar !== "function" ||
    typeof dependencias.cola.encolarGrupo !== "function"
  ) {
    throw new Error("cola debe ser una instancia válida");
  }
  if (
    dependencias.existeArchivo !== undefined &&
    typeof dependencias.existeArchivo !== "function"
  ) {
    throw new Error("existeArchivo debe ser una función");
  }

  return numero === null ? null : numero.trim();
}

function construirEnvioInmueble(
  chat: string,
  inmueble: InmuebleGuardado,
  posicion: number,
  existeArchivo: (ruta: string) => boolean,
): EnvioMensaje {
  const texto = formatearInmueble(inmueble, posicion);
  if (inmueble.rutaFoto !== null && existeArchivo(inmueble.rutaFoto)) {
    return {
      chat,
      texto,
      rutaImagen: inmueble.rutaFoto,
    };
  }
  return { chat, texto };
}

async function encolarPaginaResultados(
  cola: ColaEnvio,
  chat: string,
  resultados: readonly InmuebleGuardado[],
  total: number,
  desde: number,
  existeArchivo: (ruta: string) => boolean,
  armarEnvios: ArmadorResultados | undefined,
): Promise<void> {
  if (resultados.length === 0) {
    throw new Error("No se puede encolar una página de resultados vacía");
  }
  if (resultados.length > MAX_RESULTADOS) {
    throw new Error("La página de resultados excede el máximo permitido");
  }

  const grupos: EnvioMensaje[][] = [[{ chat, texto: formatearResumen(total, resultados.length, desde) }]];
  for (const [indice, inmueble] of resultados.entries()) {
    const posicion = desde + indice + 1;
    if (armarEnvios === undefined) {
      grupos.push([construirEnvioInmueble(chat, inmueble, posicion, existeArchivo)]);
      continue;
    }
    const esUltimo = indice === resultados.length - 1;
    const separador: EnvioMensaje[] = esUltimo ? [] : [{ chat, texto: SEPARADOR_RESULTADOS }];
    grupos.push([...(await armarEnvios(chat, inmueble, posicion)), ...separador]);
  }
  grupos.push([{ chat, texto: formatearCierre(total, desde + resultados.length) }]);
  const envios = grupos.map((grupo) => cola.encolarGrupo(grupo));

  await Promise.allSettled(envios);
}

export function crearManejadorConsultas(
  dependencias: DependenciasManejadorConsultas,
): ManejadorConsultas {
  const numeroAgente = validarDependencias(dependencias);
  const {
    obtenerIdentidad,
    fueEnviadoPorPipo,
    procesarComando,
    interpretar,
    buscar,
    sesiones,
    historial,
    cola,
    existeArchivo = existsSync,
    armarEnvios,
    ponerAlDia = async () => ({ sinLeer: 0 }),
    logger: registro = loggerPorDefecto,
  } = dependencias;

  const anotar = (chat: string, rol: "agente" | "pipo", texto: string): void => {
    try {
      historial?.agregar(chat, rol, texto);
    } catch (error) {
      registro.warn({ error: String(error) }, "no se pudo guardar en el historial del chat");
    }
  };

  const responderMas = async (chat: string, cantidad?: number): Promise<void> => {
    const pagina = sesiones.siguientePagina(chat, cantidad);
    if (pagina === null) {
      registro.info({ chat: enmascararChatSeguro(chat) }, "sin más resultados para mostrar");
      await Promise.allSettled([
        cola.encolar({ chat, texto: formatearSinMas() }),
      ]);
      return;
    }

    anotar(chat, "pipo", `Envié los resultados del ${pagina.desde + 1} al ${pagina.desde + pagina.resultados.length} de ${pagina.total}.`);
    registro.info(
      {
        chat: enmascararChatSeguro(chat),
        desde: pagina.desde,
        mostrados: pagina.resultados.length,
        total: pagina.total,
      },
      "enviando siguiente página de resultados",
    );
    await encolarPaginaResultados(
      cola,
      chat,
      pagina.resultados,
      pagina.total,
      pagina.desde,
      existeArchivo,
      armarEnvios,
    );
  };

  const responderBusqueda = async (
    chat: string,
    filtros: FiltrosBusqueda,
  ): Promise<void> => {
    const { sinLeer } = await ponerAlDia(filtros, (porLeer) => {
      void cola.encolar({ chat, texto: formatearRevisando(porLeer) }).catch(() => {});
    });
    if (sinLeer > 0) {
      void cola.encolar({ chat, texto: formatearFaltantes(sinLeer) }).catch(() => {});
    }
    const resultado = buscar(filtros);
    const pagina = paginar(resultado.resultadosOrdenados, 0, filtros.cantidad);
    sesiones.guardar(
      chat,
      resultado.resultadosOrdenados,
      pagina.length,
      filtros.cantidad,
      filtros,
    );

    if (resultado.total === 0 || pagina.length === 0) {
      anotar(chat, "pipo", `Busqué (${describirFiltros(filtros)}) y no encontré resultados.`);
      registro.info({ chat: enmascararChatSeguro(chat) }, "búsqueda sin resultados");
      await Promise.allSettled([
        cola.encolar({ chat, texto: formatearSinResultados() }),
      ]);
      return;
    }

    anotar(
      chat,
      "pipo",
      `Busqué (${describirFiltros(filtros)}), encontré ${resultado.total} y envié los primeros ${pagina.length}.`,
    );
    registro.info(
      {
        chat: enmascararChatSeguro(chat),
        total: resultado.total,
        mostrados: pagina.length,
      },
      "enviando resultados de búsqueda",
    );
    await encolarPaginaResultados(
      cola,
      chat,
      pagina,
      resultado.total,
      0,
      existeArchivo,
      armarEnvios,
    );
  };

  return async (mensaje: WAMessage): Promise<void> => {
    const validacion = esquemaMensajeConsulta.safeParse(mensaje);
    if (!validacion.success) {
      registro.warn("mensaje de consulta sin clave válida ignorado");
      return;
    }

    const clave = validacion.data.key as ClaveMensaje;
    const chat = validacion.data.key.remoteJid;

    const idMensaje = validacion.data.key.id;
    if (typeof idMensaje === "string" && fueEnviadoPorPipo(idMensaje)) {
      registro.debug("respuesta propia de Pipo ignorada");
      return;
    }

    const autorizado =
      esChatPropio(clave, obtenerIdentidad()) ||
      (validacion.data.key.fromMe !== true && numeroAgente !== null && esChatDeAgente(clave, numeroAgente));
    if (!autorizado) {
      registro.debug(
        { chat: enmascararChatSeguro(chat) },
        "mensaje de chat no autorizado ignorado",
      );
      return;
    }

    const texto = extraerTextoMensaje(mensaje);
    if (texto === null) {
      registro.debug(
        { chat: enmascararChatSeguro(chat) },
        "mensaje de consulta sin texto ignorado",
      );
      return;
    }

    if (pareceMensajeDePipo(mensaje, texto)) {
      registro.debug({ chat: enmascararChatSeguro(chat) }, "respuesta propia de Pipo reconocida por su contenido, ignorada");
      return;
    }

    registro.info(
      { chat: enmascararChatSeguro(chat), ...describirTexto(texto) },
      "consulta de agente recibida",
    );

    try {
      const respuestaComando = await procesarComando(texto);
      if (respuestaComando !== null) {
        await Promise.allSettled([cola.encolar({ chat, texto: respuestaComando })]);
        return;
      }

      const sesion = sesiones.obtenerContexto(chat);
      const historialPrevio = historial?.ultimos(chat) ?? [];
      const contexto: ContextoBusqueda | undefined =
        sesion?.filtros || historialPrevio.length > 0
          ? {
              ...(sesion?.filtros
                ? { descripcion: describirFiltros(sesion.filtros), mostrados: sesion.mostrados, total: sesion.total }
                : {}),
              historial: historialPrevio,
            }
          : undefined;
      anotar(chat, "agente", texto);
      const interpretacion = await interpretar(texto, contexto);

      if (interpretacion.tipo === "mas") {
        await responderMas(chat, interpretacion.cantidad);
        return;
      }

      if (interpretacion.tipo === "responder") {
        registro.info({ chat: enmascararChatSeguro(chat) }, "respuesta de la IA sobre el trabajo de Pipo");
        anotar(chat, "pipo", interpretacion.texto);
        await Promise.allSettled([cola.encolar({ chat, texto: interpretacion.texto })]);
        return;
      }

      if (interpretacion.tipo === "comentario") {
        registro.info({ chat: enmascararChatSeguro(chat) }, "comentario sobre la búsqueda: respondo con el avance");
        await Promise.allSettled([
          cola.encolar({ chat, texto: formatearAvanceBusqueda(sesion?.mostrados ?? 0, sesion?.total ?? 0) }),
        ]);
        return;
      }

      if (interpretacion.tipo === "repetir") {
        const anterior = sesiones.obtenerFiltros(chat);
        if (anterior === null) {
          await Promise.allSettled([cola.encolar({ chat, texto: formatearSinBusquedaPrevia() })]);
          return;
        }
        registro.info({ chat: enmascararChatSeguro(chat) }, "repitiendo la última búsqueda");
        await responderBusqueda(chat, anterior);
        return;
      }

      const respuestaSimple = {
        saludo: formatearSaludo,
        gracias: formatearGracias,
        otro: formatearFueraDeTema,
      }[interpretacion.tipo as string];
      if (respuestaSimple !== undefined) {
        registro.info(
          { chat: enmascararChatSeguro(chat), tipo: interpretacion.tipo },
          "respuesta cordial sin buscar",
        );
        await Promise.allSettled([cola.encolar({ chat, texto: respuestaSimple() })]);
        return;
      }

      if (interpretacion.tipo === "vaga") {
        registro.info(
          { chat: enmascararChatSeguro(chat) },
          "consulta vaga: solicitando aclaración",
        );
        await Promise.allSettled([
          cola.encolar({ chat, texto: formatearAclaracion() }),
        ]);
        return;
      }

      if (interpretacion.tipo !== "busqueda") {
        return;
      }
      if (empiezaConSaludo(texto)) {
        await Promise.allSettled([cola.encolar({ chat, texto: formatearSaludoBreve() })]);
      }
      await responderBusqueda(chat, interpretacion.filtros);
    } catch (error) {
      const mensajeError = error instanceof Error ? error.message : "Error desconocido";
      registro.error(
        { chat: enmascararChatSeguro(chat), error: mensajeError },
        "fallo al procesar consulta de agente",
      );
      await Promise.allSettled([
        cola.encolar({ chat, texto: formatearError() }),
      ]);
    }
  };
}
