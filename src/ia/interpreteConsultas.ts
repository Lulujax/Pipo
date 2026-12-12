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
import type { ClienteIa } from "./clienteIa.js";
import { extraerJson } from "./extraerJson.js";

export type ConsultaInterpretada =
  | { tipo: "mas" }
  | { tipo: "vaga" }
  | { tipo: "busqueda"; filtros: FiltrosBusqueda };

const COMANDOS_MAS = new Set(["mas", "ver mas", "siguientes"]);

export const INSTRUCCION_SISTEMA_INTERPRETE = [
  "Eres un asistente que interpreta consultas de búsqueda inmobiliaria en Venezuela.",
  "Convierte la solicitud de la agente en un único objeto JSON con estos campos opcionales (usa null si no se mencionan):",
  `- tipo: uno de ${TIPOS_INMUEBLE.join(", ")} o null`,
  `- operacion: uno de ${OPERACIONES_INMUEBLE.join(", ")} o null`,
  "- zona: zonas o ciudades donde se busca, separadas por comas, o null",
  "- metrajeM2: metraje aproximado en m² o null",
  "- metrajeMinimo: metraje mínimo en m² cuando se diga 'mínimo', 'desde' o 'a partir de', o null",
  "- precioMaximo: número positivo o null",
  `- cantidad: entero positivo de resultados pedidos (por defecto ${RESULTADOS_POR_DEFECTO}, máximo ${MAX_RESULTADOS}) o null`,
  'Ten en cuenta que "mts", "m2" y "metros" equivalen a m² y que en "2.000" el punto separa miles.',
  'La consulta puede ser una solicitud completa copiada de un grupo de colegas. "Para compra" o "solicito para comprar" significa operacion "venta".',
  "Ignora la fecha, el nombre, la firma, los teléfonos, la empresa inmobiliaria, la dirección de su oficina y las referencias de quien escribe: no son zonas buscadas.",
  "Responde SOLO el objeto JSON, sin explicaciones adicionales.",
].join("\n");

const esquemaCrudoFiltros = z.object({
  tipo: z.enum(TIPOS_INMUEBLE).nullable().optional(),
  operacion: z.enum(OPERACIONES_INMUEBLE).nullable().optional(),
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
  if (crudo.operacion !== undefined && crudo.operacion !== null) {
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

  try {
    const respuestaCruda = await clienteIa.completar(
      INSTRUCCION_SISTEMA_INTERPRETE,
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
