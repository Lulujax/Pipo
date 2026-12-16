import type { Logger } from "pino";
import { z } from "zod";
import {
  crearFiltrosBusqueda,
  MAX_RESULTADOS,
  RESULTADOS_POR_DEFECTO,
  type FiltrosBusqueda,
} from "../dominio/filtros.js";
import { OPERACIONES_INMUEBLE, TIPOS_INMUEBLE } from "../dominio/inmueble.js";
import { describirTexto } from "../logs/enmascarar.js";
import { logger as loggerPorDefecto } from "../logs/logger.js";
import type { MensajeHistorial } from "../datos/historialChat.js";
import type { ClienteIa } from "./clienteIa.js";
import { extraerJson } from "./extraerJson.js";

export type ConsultaInterpretada =
  | { tipo: "mas"; cantidad?: number }
  | { tipo: "comentario" }
  | { tipo: "responder"; texto: string }
  | { tipo: "repetir" }
  | { tipo: "vaga" }
  | { tipo: "saludo" }
  | { tipo: "gracias" }
  | { tipo: "otro" }
  | { tipo: "busqueda"; filtros: FiltrosBusqueda };

export interface ContextoBusqueda {
  descripcion?: string;
  mostrados?: number;
  total?: number;
  historial?: readonly MensajeHistorial[];
}

export const MAX_CARACTERES_RESPUESTA_IA = 500;

export function describirFiltros(filtros: FiltrosBusqueda): string {
  const partes: string[] = [filtros.tipo ?? "inmueble"];
  if (filtros.operacion !== undefined) {
    partes.push(`en ${filtros.operacion}`);
  }
  if (filtros.zona !== undefined) {
    partes.push(`zona ${filtros.zona}`);
  }
  if (filtros.metrajeMinimo !== undefined) {
    partes.push(`mínimo ${filtros.metrajeMinimo} m²`);
  } else if (filtros.metrajeM2 !== undefined) {
    partes.push(`${filtros.metrajeM2} m²`);
  }
  if (filtros.precioMaximo !== undefined) {
    partes.push(`precio máximo ${filtros.precioMaximo}`);
  }
  return partes.join(", ");
}

function construirInstruccion(contexto: ContextoBusqueda | undefined): string {
  if (contexto === undefined) {
    return INSTRUCCION_SISTEMA_INTERPRETE;
  }
  const lineas: string[] = [INSTRUCCION_SISTEMA_INTERPRETE];
  if (contexto.descripcion !== undefined) {
    lineas.push(
      `Contexto: la agente acaba de buscar (${contexto.descripcion}) y ya se le mostraron ${contexto.mostrados ?? 0} de ${contexto.total ?? 0} resultados.`,
      "Si el mensaje continúa esa búsqueda (pide ver más, otros, los siguientes, o 'solo N más'), pon continuar true y en cantidad cuántos pide. Si pide algo distinto, es una búsqueda nueva.",
    );
  }
  if (contexto.historial !== undefined && contexto.historial.length > 0) {
    lineas.push(
      "Últimos mensajes de la conversación (del más antiguo al más reciente):",
      ...contexto.historial.map((mensaje) => `${mensaje.rol === "agente" ? "Agente" : "Pipo"}: ${mensaje.texto}`),
    );
  }
  return lineas.join("\n");
}

const COMANDOS_MAS = new Set(["mas", "ver mas", "siguientes"]);

const FRASES_REPETIR = new Set([
  "busca de nuevo",
  "buscar de nuevo",
  "busca otra vez",
  "buscar otra vez",
  "de nuevo",
  "otra vez",
  "repite",
  "repite la busqueda",
  "repetir busqueda",
  "repetir la busqueda",
  "busca lo mismo",
  "busca nuevamente",
  "buscame de nuevo",
]);

const PALABRAS_SALUDO = ["hola", "holaa", "buenas", "buenos dias", "buenas tardes", "buenas noches", "hey", "saludos", "buen dia"];
const FRASES_SOLO_SALUDO = new Set([
  ...PALABRAS_SALUDO,
  "hola buenas",
  "hola buenos dias",
  "hola buenas tardes",
  "hola buenas noches",
  "hola como estas",
  "hola como estas hoy",
  "como estas",
  "como andas",
]);
const FRASES_GRACIAS = new Set(["gracias", "muchas gracias", "mil gracias", "gracias pipo", "ok gracias", "listo gracias"]);

function quitarNombreDelBot(textoNormalizado: string): string {
  return textoNormalizado.replace(/\b(pipo|por favor|porfavor|porfa|plis)\b/g, "").replace(/\s+/g, " ").trim();
}

export function empiezaConSaludo(texto: string): boolean {
  if (typeof texto !== "string") {
    throw new Error("El texto debe ser una cadena de texto");
  }
  const normalizado = normalizarTextoComando(texto);
  return PALABRAS_SALUDO.some((saludo) => normalizado === saludo || normalizado.startsWith(`${saludo} `));
}

export const INSTRUCCION_SISTEMA_INTERPRETE = [
  "Eres un asistente que interpreta consultas de búsqueda inmobiliaria en Venezuela.",
  "Convierte la solicitud de la agente en un único objeto JSON con estos campos opcionales (usa null si no se mencionan):",
  `- tipo: uno de ${TIPOS_INMUEBLE.join(", ")} o null`,
  "- operacion: venta, alquiler o null (si la consulta no dice si es compra o alquiler, pon null)",
  "- zona: zonas o ciudades donde se busca, separadas por comas, o null",
  "- metrajeM2: metraje aproximado en m² o null",
  "- metrajeMinimo: metraje mínimo en m² cuando se diga 'mínimo', 'desde' o 'a partir de', o null",
  "- precioMaximo: número positivo o null",
  "- comentario: true solo si hay contexto de búsqueda anterior y la agente hace un reclamo, pregunta o comentario sobre los resultados ya mostrados (por ejemplo: me dijiste 3 y enviaste 2), sin pedir más ni algo nuevo; null en los demás casos",
  "- respuesta: texto corto para la agente solo en el caso descrito más abajo, o null",
  "- continuar: true solo si hay un contexto de búsqueda anterior y la agente pide ver más resultados de ella; null en los demás casos",
  "- esBusqueda: false si el mensaje trata de cualquier tema que no sea buscar o hablar de un inmueble (chistes, tareas, preguntas generales, conversación); true en caso contrario",
  `- cantidad: entero positivo de resultados pedidos (por defecto ${RESULTADOS_POR_DEFECTO}, máximo ${MAX_RESULTADOS}) o null`,
  'Ten en cuenta que "mts", "m2" y "metros" equivalen a m² y que en "2.000" el punto separa miles.',
  'La consulta puede ser una solicitud completa copiada de un grupo de colegas. "Para compra" o "solicito para comprar" significa operacion "venta".',
  "Ignora la fecha, el nombre, la firma, los teléfonos, la empresa inmobiliaria, la dirección de su oficina y las referencias de quien escribe: no son zonas buscadas.",
  "Reglas del negocio: Pipo es el asistente de una asesora inmobiliaria de Valencia, Venezuela. Solo busca inmuebles en los grupos de WhatsApp que ella activó, nunca publica en los grupos, y envía la descripción original con sus fotos y la ficha de contacto de la persona que la compartió. Muestra una sola vez los inmuebles repetidos y no muestra los borrados, los que alguien avisó que se vendieron ni los muy viejos. Muestra 5 resultados por bloque y ella escribe 'más' para ver los siguientes. Comandos que entiende: ayuda, grupos, revisar N, quitar N, estado, más, busca de nuevo.",
  "Usa los últimos mensajes de la conversación, si hay, para entender de qué se habla.",
  "Si la agente hace un reclamo, pregunta o comentario sobre el trabajo de Pipo o sobre los resultados mostrados, y NO pide buscar ni ver más, escribe tú en respuesta una frase corta (máximo dos), cordial y formal en español, sin inventar datos que no estén en el contexto; en ese caso esBusqueda es true. En los demás casos respuesta es null.",
  "Responde SOLO el objeto JSON, sin explicaciones adicionales.",
].join("\n");

const esquemaCrudoFiltros = z.object({
  tipo: z.enum(TIPOS_INMUEBLE).nullable().optional(),
  operacion: z.enum(OPERACIONES_INMUEBLE).nullable().optional(),
  esBusqueda: z.boolean().nullable().optional(),
  continuar: z.boolean().nullable().optional(),
  comentario: z.boolean().nullable().optional(),
  respuesta: z.string().trim().nullable().optional(),
  zona: z.string().trim().nullable().optional(),
  metrajeM2: z.number().finite().positive().nullable().optional(),
  metrajeMinimo: z.number().finite().positive().nullable().optional(),
  precioMaximo: z.number().finite().positive().nullable().optional(),
  cantidad: z.number().int().min(1).nullable().optional(),
});

function normalizarTextoComando(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function limpiarCamposNulos(
  crudo: z.infer<typeof esquemaCrudoFiltros>,
): Record<string, unknown> {
  const limpio: Record<string, unknown> = {};

  if (crudo.tipo !== undefined && crudo.tipo !== null) {
    limpio["tipo"] = crudo.tipo;
  }
  if (crudo.operacion !== undefined && crudo.operacion !== null && crudo.operacion !== "desconocida") {
    limpio["operacion"] = crudo.operacion;
  }
  if (crudo.zona !== undefined && crudo.zona !== null && crudo.zona.length > 0) {
    limpio["zona"] = crudo.zona;
  }
  if (crudo.metrajeM2 !== undefined && crudo.metrajeM2 !== null) {
    limpio["metrajeM2"] = crudo.metrajeM2;
  }
  if (crudo.metrajeMinimo !== undefined && crudo.metrajeMinimo !== null) {
    limpio["metrajeMinimo"] = crudo.metrajeMinimo;
  }
  if (crudo.precioMaximo !== undefined && crudo.precioMaximo !== null) {
    limpio["precioMaximo"] = crudo.precioMaximo;
  }
  if (crudo.cantidad !== undefined && crudo.cantidad !== null) {
    limpio["cantidad"] = crudo.cantidad;
  }

  return limpio;
}

function esConsultaVaga(filtros: FiltrosBusqueda): boolean {
  return (
    filtros.tipo === undefined &&
    filtros.zona === undefined &&
    filtros.metrajeM2 === undefined &&
    filtros.metrajeMinimo === undefined
  );
}

export async function interpretarConsulta(
  texto: string,
  clienteIa: ClienteIa,
  loggerInstancia: Logger = loggerPorDefecto,
  contexto?: ContextoBusqueda,
): Promise<ConsultaInterpretada> {
  if (typeof texto !== "string") {
    throw new Error("El texto de la consulta debe ser una cadena de texto");
  }
  if (texto.trim().length === 0) {
    throw new Error("La consulta no puede estar vacía");
  }
  if (!clienteIa || typeof clienteIa.completar !== "function") {
    throw new Error("El cliente de IA es obligatorio");
  }

  const textoLimpio = texto.trim();
  const comandoNormalizado = normalizarTextoComando(textoLimpio);

  if (COMANDOS_MAS.has(comandoNormalizado)) {
    loggerInstancia.info({ resultado: "mas" }, "consulta interpretada");
    return { tipo: "mas" };
  }

  const sinNombre = quitarNombreDelBot(comandoNormalizado);
  if (FRASES_REPETIR.has(sinNombre)) {
    loggerInstancia.info({ resultado: "repetir" }, "consulta interpretada");
    return { tipo: "repetir" };
  }
  if (FRASES_SOLO_SALUDO.has(sinNombre)) {
    loggerInstancia.info({ resultado: "saludo" }, "consulta interpretada");
    return { tipo: "saludo" };
  }
  if (FRASES_GRACIAS.has(sinNombre)) {
    loggerInstancia.info({ resultado: "gracias" }, "consulta interpretada");
    return { tipo: "gracias" };
  }

  try {
    const respuestaCruda = await clienteIa.completar(
      construirInstruccion(contexto),
      textoLimpio,
    );
    const objetoJson = extraerJson(respuestaCruda);
    const validadoCrudo = esquemaCrudoFiltros.safeParse(objetoJson);

    if (!validadoCrudo.success) {
      const detalles = validadoCrudo.error.issues
        .map((incidencia) => `${incidencia.path.join(".") || "filtros"}: ${incidencia.message}`)
        .join("; ");
      throw new Error(`Respuesta de filtros inválida: ${detalles}`);
    }

    const textoRespuesta = validadoCrudo.data.respuesta ?? "";
    if (contexto !== undefined && validadoCrudo.data.continuar !== true && textoRespuesta.length > 0) {
      loggerInstancia.info({ resultado: "responder" }, "consulta interpretada: la IA responde sobre el trabajo");
      return { tipo: "responder", texto: textoRespuesta.slice(0, MAX_CARACTERES_RESPUESTA_IA) };
    }

    if (contexto?.descripcion !== undefined && validadoCrudo.data.continuar === true) {
      const cantidadPedida = validadoCrudo.data.cantidad ?? undefined;
      loggerInstancia.info({ resultado: "mas", cantidad: cantidadPedida }, "consulta interpretada como continuación");
      return cantidadPedida === undefined ? { tipo: "mas" } : { tipo: "mas", cantidad: cantidadPedida };
    }

    if (contexto?.descripcion !== undefined && validadoCrudo.data.comentario === true) {
      loggerInstancia.info({ resultado: "comentario" }, "consulta interpretada como comentario sobre la búsqueda");
      return { tipo: "comentario" };
    }

    if (validadoCrudo.data.esBusqueda === false) {
      loggerInstancia.info(
        { ...describirTexto(textoLimpio), resultado: "otro" },
        "consulta interpretada",
      );
      return { tipo: "otro" };
    }

    const filtros = crearFiltrosBusqueda(limpiarCamposNulos(validadoCrudo.data));

    if (esConsultaVaga(filtros)) {
      loggerInstancia.info(
        { ...describirTexto(textoLimpio), resultado: "vaga" },
        "consulta interpretada",
      );
      return { tipo: "vaga" };
    }

    loggerInstancia.info(
      {
        ...describirTexto(textoLimpio),
        resultado: "busqueda",
        tipo: filtros.tipo,
        operacion: filtros.operacion,
        cantidad: filtros.cantidad,
      },
      "consulta interpretada",
    );
    return { tipo: "busqueda", filtros };
  } catch (error) {
    const mensajeError = error instanceof Error ? error.message : "Error desconocido";
    loggerInstancia.error(
      { ...describirTexto(textoLimpio), error: mensajeError },
      "fallo al interpretar consulta",
    );
    throw error instanceof Error ? error : new Error(mensajeError);
  }
}
