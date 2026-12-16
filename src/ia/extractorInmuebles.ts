import type { Logger } from "pino";
import { z } from "zod";
import {
  crearInmueble,
  MAX_LARGO_DESCRIPCION,
  MONEDAS_INMUEBLE,
  OPERACIONES_INMUEBLE,
  TIPOS_INMUEBLE,
  type Inmueble,
} from "../dominio/inmueble.js";
import { describirTexto } from "../logs/enmascarar.js";
import { logger as loggerPorDefecto } from "../logs/logger.js";
import type { ClienteIa } from "./clienteIa.js";
import { extraerJson } from "./extraerJson.js";

export const LONGITUD_MINIMA_PUBLICACION = 15;

export const INSTRUCCION_SISTEMA_EXTRACTOR = [
  "Eres un extractor de datos de publicaciones inmobiliarias de Venezuela.",
  "Analiza el mensaje y decide si ofrece un inmueble en venta o alquiler.",
  'Responde SOLO un JSON válido con el formato: { "esInmueble": boolean, "inmueble": { ... } | null }.',
  'Si no es una publicación inmobiliaria, responde { "esInmueble": false, "inmueble": null }.',
  "Un aviso de que un inmueble ya se vendió o alquiló también cuenta como inmueble: extrae los datos que mencione.",
  "Si es un inmueble, incluye en inmueble estos campos exactos:",
  `- tipo: uno de ${TIPOS_INMUEBLE.join(", ")}`,
  `- operacion: uno de ${OPERACIONES_INMUEBLE.join(", ")}`,
  '- zona: texto con el sector y la ciudad tal como aparecen, por ejemplo "Castillito, San Diego" ("" si no aparecen)',
  "- metrajeM2: número positivo en m² o null",
  "- precio: número positivo o null",
  `- moneda: uno de ${MONEDAS_INMUEBLE.join(", ")}`,
  "- habitaciones: entero >= 0 o null",
  "- banos: entero >= 0 o null",
  "- telefonoContacto: texto con el teléfono o null",
  "- nombreContacto: nombre de la persona de contacto escrito en el texto (no el de la empresa) o null",
  `- descripcion: resumen corto en español de máximo ${MAX_LARGO_DESCRIPCION} caracteres`,
  'Ten en cuenta que "mts", "m2" y "metros" equivalen a m², "$" y "dólares" equivalen a USD, y "Bs" o "bolívares" equivalen a VES.',
  "Si un dato numérico o de contacto no aparece en el texto, pon null. Si operacion o moneda no aparecen, pon desconocida.",
].join("\n");

const esquemaRespuestaExtractor = z.discriminatedUnion("esInmueble", [
  z.object({
    esInmueble: z.literal(false),
    inmueble: z.null().optional(),
  }),
  z.object({
    esInmueble: z.literal(true),
    inmueble: z.record(z.unknown()),
  }),
]);

export async function extraerInmueble(
  texto: string,
  clienteIa: ClienteIa,
  loggerInstancia: Logger = loggerPorDefecto,
): Promise<Inmueble | null> {
  if (typeof texto !== "string") {
    throw new Error("El texto del mensaje debe ser una cadena de texto");
  }
  if (!clienteIa || typeof clienteIa.completar !== "function") {
    throw new Error("El cliente de IA es obligatorio");
  }

  const textoLimpio = texto.trim();
  if (textoLimpio.length < LONGITUD_MINIMA_PUBLICACION) {
    loggerInstancia.info(
      describirTexto(textoLimpio),
      "mensaje descartado por longitud mínima",
    );
    return null;
  }

  try {
    const respuestaCruda = await clienteIa.completar(
      INSTRUCCION_SISTEMA_EXTRACTOR,
      textoLimpio,
    );
    const objetoJson = extraerJson(respuestaCruda);
    const validado = esquemaRespuestaExtractor.safeParse(objetoJson);

    if (!validado.success) {
      const detalles = validado.error.issues
        .map((incidencia) => `${incidencia.path.join(".") || "respuesta"}: ${incidencia.message}`)
        .join("; ");
      throw new Error(`Estructura de respuesta de IA inválida: ${detalles}`);
    }

    if (!validado.data.esInmueble) {
      loggerInstancia.info(
        describirTexto(textoLimpio),
        "mensaje descartado: no es inmueble",
      );
      return null;
    }

    const inmueble = crearInmueble(validado.data.inmueble);
    loggerInstancia.info(
      { tipo: inmueble.tipo, operacion: inmueble.operacion },
      "inmueble extraído",
    );
    return inmueble;
  } catch (error) {
    const mensajeError = error instanceof Error ? error.message : "Error desconocido";
    loggerInstancia.error(
      { ...describirTexto(textoLimpio), error: mensajeError },
      "fallo al extraer inmueble",
    );
    return null;
  }
}
