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
  formatearEnvioIncompleto,
  formatearSinConexionGrupos,
  SEPARADOR_RESULTADOS,
} from "../respuestas/formateador.js";
import type { ArmadorResultados } from "../respuestas/armadorResultados.js";
import { SUFIJO_JID_PERSONA, esChatDeAgente, type ClaveMensaje } from "./contactos.js";
import { extraerTextoMensaje } from "./manejadorGrupos.js";

export interface DependenciasManejadorConsultas {
  numeroAgente: string | null;
  accesoAbierto?: boolean;
  hayConexionGrupos?: () => boolean;
  filtrarContactables?: (resultados: readonly InmuebleGuardado[]) => Promise<InmuebleGuardado[]>;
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

export const MAX_MENSAJES_RECORDADOS = 1000;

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
  if (typeof dependencias.procesarComando !== "function") {
    throw new Error("procesarComando debe ser una función");
  }
  if (numero === null && dependencias.accesoAbierto !== true) {
    throw new Error("Hace falta el número de la agente cuando el acceso no es abierto");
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

export function crearManejadorConsultas(
  dependencias: DependenciasManejadorConsultas,
): ManejadorConsultas {
  const numeroAgente = validarDependencias(dependencias);
  const {
    accesoAbierto = false,
    hayConexionGrupos = () => true,
    filtrarContactables = async (resultados) => [...resultados],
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

  const idsAtendidos = new Set<string>();

  const yaAtendido = (idMensaje: string): boolean => {
    if (idsAtendidos.has(idMensaje)) {
      return true;
    }
    idsAtendidos.add(idMensaje);
    const masAntiguo = idsAtendidos.values().next().value;
    if (idsAtendidos.size > MAX_MENSAJES_RECORDADOS && masAntiguo !== undefined) {
      idsAtendidos.delete(masAntiguo);
    }
    return false;
  };

  const estaAutorizado = (clave: ClaveMensaje): boolean => {
    const jid = clave.remoteJid ?? "";
    const esPersona = jid.endsWith(SUFIJO_JID_PERSONA) || jid.endsWith("@lid");
    if (clave.fromMe === true || !esPersona) {
      return false;
    }
    return accesoAbierto || (numeroAgente !== null && esChatDeAgente(clave, numeroAgente));
  };

  const armarInmueble = async (
    chat: string,
    inmueble: InmuebleGuardado,
    posicion: number,
  ): Promise<EnvioMensaje[]> =>
    armarEnvios === undefined
      ? [construirEnvioInmueble(chat, inmueble, posicion, existeArchivo)]
      : armarEnvios(chat, inmueble, posicion);

  const enviarPagina = async (
    chat: string,
    resultados: readonly InmuebleGuardado[],
    total: number,
    desde: number,
    filtros?: FiltrosBusqueda,
  ): Promise<void> => {
    if (resultados.length === 0 || resultados.length > MAX_RESULTADOS) {
      throw new Error("La página de resultados debe tener entre uno y el máximo permitido");
    }
    const resumen = cola.encolar({ chat, texto: formatearResumen(total, resultados.length, desde, filtros) });
    const envios: Promise<void>[] = [];
    for (const [indice, inmueble] of resultados.entries()) {
      const esUltimo = indice === resultados.length - 1;
      const separador: EnvioMensaje[] = esUltimo ? [] : [{ chat, texto: SEPARADOR_RESULTADOS }];
      try {
        const partes = await armarInmueble(chat, inmueble, desde + indice + 1);
        const envio = cola.encolarGrupo([...partes, ...separador]);
        envio.catch(() => {});
        envios.push(envio);
      } catch (error) {
        registro.error({ idInmueble: inmueble.id, error: String(error) }, "no se pudo preparar un inmueble");
        envios.push(Promise.reject(error instanceof Error ? error : new Error(String(error))));
        envios.at(-1)?.catch(() => {});
      }
    }
    const incompletos = (await Promise.allSettled(envios)).filter((envio) => envio.status === "rejected").length;
    const avisos = incompletos > 0 ? [{ chat, texto: formatearEnvioIncompleto(incompletos) }] : [];
    await Promise.allSettled([
      resumen,
      cola.encolarGrupo([...avisos, { chat, texto: formatearCierre(total, desde + resultados.length) }]),
    ]);
  };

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
    await enviarPagina(chat, pagina.resultados, pagina.total, pagina.desde);
  };

  const responderBusqueda = async (
    chat: string,
    filtros: FiltrosBusqueda,
  ): Promise<void> => {
    if (!hayConexionGrupos()) {
      void cola.encolar({ chat, texto: formatearSinConexionGrupos() }).catch(() => {});
    }
    const { sinLeer } = await ponerAlDia(filtros, (porLeer) => {
      void cola.encolar({ chat, texto: formatearRevisando(porLeer) }).catch(() => {});
    });
    if (sinLeer > 0) {
      void cola.encolar({ chat, texto: formatearFaltantes(sinLeer) }).catch(() => {});
    }
    const resultados = await filtrarContactables(buscar(filtros).resultadosOrdenados);
    const total = resultados.length;
    const pagina = paginar(resultados, 0, filtros.cantidad);
    sesiones.guardar(
      chat,
      resultados,
      pagina.length,
      filtros.cantidad,
      filtros,
    );

    if (total === 0) {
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
      `Busqué (${describirFiltros(filtros)}), encontré ${total} y envié los primeros ${pagina.length}.`,
    );
    registro.info(
      {
        chat: enmascararChatSeguro(chat),
        total,
        mostrados: pagina.length,
      },
      "enviando resultados de búsqueda",
    );
    await enviarPagina(chat, pagina, total, 0, filtros);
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
    if (!estaAutorizado(clave)) {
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

    if (typeof idMensaje === "string" && yaAtendido(idMensaje)) {
      registro.debug({ chat: enmascararChatSeguro(chat) }, "mensaje ya atendido, ignorado");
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
