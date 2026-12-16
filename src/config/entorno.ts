import { z } from "zod";

export const NIVELES_LOG = [
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
] as const;

export const MODOS_ACCESO = ["solo-agente", "abierto"] as const;
export const DIAS_MAXIMOS_POR_DEFECTO = 90;

export type NivelLog = (typeof NIVELES_LOG)[number];

export const MS_DENTRO_DEL_GRUPO_POR_DEFECTO = 0;
export const URL_IA_POR_DEFECTO = "https://integrate.api.nvidia.com/v1";
export const MODELO_IA_POR_DEFECTO = "nvidia/nemotron-3.5-lightning-30b-a3b";
export const MS_ENTRE_MENSAJES_POR_DEFECTO = 7000;
export const MAX_MENSAJES_POR_MINUTO_POR_DEFECTO = 20;

function convertirEnteroPositivo(valor: unknown, valorPorDefecto: number): unknown {
  if (valor === undefined || valor === null) {
    return valorPorDefecto;
  }
  if (typeof valor === "string") {
    const limpio = valor.trim();
    if (limpio.length === 0) {
      return valorPorDefecto;
    }
    if (!/^\d+$/.test(limpio)) {
      return Number.NaN;
    }
    return Number(limpio);
  }
  return valor;
}

function convertirCadenaConDefecto(valor: unknown, valorPorDefecto: string): unknown {
  if (valor === undefined || valor === null) {
    return valorPorDefecto;
  }
  if (typeof valor === "string") {
    const limpio = valor.trim();
    return limpio.length === 0 ? valorPorDefecto : limpio;
  }
  return valor;
}

const esquemaEntorno = z.object({
  LOG_LEVEL: z.preprocess(
    (valor) => convertirCadenaConDefecto(valor, "info"),
    z.enum(NIVELES_LOG, {
      errorMap: () => ({
        message: `debe ser uno de: ${NIVELES_LOG.join(", ")}`,
      }),
    }),
  ),
  IA_BASE_URL: z.preprocess(
    (valor) => convertirCadenaConDefecto(valor, URL_IA_POR_DEFECTO),
    z
      .string({ message: "debe ser una URL válida" })
      .url({ message: "debe ser una URL válida" }),
  ),
  IA_API_KEY: z
    .string({ required_error: "es obligatoria" })
    .trim()
    .min(1, "no puede estar vacía"),
  IA_MODELO: z.preprocess(
    (valor) => convertirCadenaConDefecto(valor, MODELO_IA_POR_DEFECTO),
    z.string({ message: "debe ser un nombre de modelo válido" }).min(1, "no puede estar vacío"),
  ),
  NUMERO_AGENTE: z.preprocess(
    (valor) => (typeof valor === "string" && valor.trim().length > 0 ? valor.trim() : null),
    z.string().regex(/^\d+$/, "debe contener solo dígitos").nullable(),
  ),
  ACCESO_PIPO: z.preprocess(
    (valor) => convertirCadenaConDefecto(valor, "solo-agente"),
    z.enum(MODOS_ACCESO, { errorMap: () => ({ message: `debe ser uno de: ${MODOS_ACCESO.join(", ")}` }) }),
  ),
  DIAS_MAXIMOS_PUBLICACION: z.preprocess(
    (valor) => convertirEnteroPositivo(valor, DIAS_MAXIMOS_POR_DEFECTO),
    z
      .number({ message: "debe ser un entero positivo" })
      .int("debe ser un entero positivo")
      .positive("debe ser mayor que cero"),
  ),
  ENVIO_MS_ENTRE_MENSAJES: z.preprocess(
    (valor) => convertirEnteroPositivo(valor, MS_ENTRE_MENSAJES_POR_DEFECTO),
    z
      .number({ message: "debe ser un entero positivo" })
      .int("debe ser un entero positivo")
      .positive("debe ser mayor que cero"),
  ),
  ENVIO_MS_DENTRO_DEL_GRUPO: z.preprocess(
    (valor) => convertirEnteroPositivo(valor, MS_DENTRO_DEL_GRUPO_POR_DEFECTO),
    z
      .number({ message: "debe ser un entero no negativo" })
      .int("debe ser un entero no negativo")
      .min(0, "no puede ser negativo"),
  ),
  ENVIO_MAX_POR_MINUTO: z.preprocess(
    (valor) => convertirEnteroPositivo(valor, MAX_MENSAJES_POR_MINUTO_POR_DEFECTO),
    z
      .number({ message: "debe ser un entero positivo" })
      .int("debe ser un entero positivo")
      .positive("debe ser mayor que cero"),
  ),
});

export type Entorno = z.infer<typeof esquemaEntorno>;

export function leerEntorno(variables: Record<string, string | undefined>): Entorno {
  if (typeof variables !== "object" || variables === null) {
    throw new Error("Las variables de entorno deben ser un objeto válido");
  }

  const resultado = esquemaEntorno.safeParse(variables);
  if (!resultado.success) {
    const detalles = resultado.error.issues
      .map((incidencia) => `${incidencia.path.join(".") || "entorno"}: ${incidencia.message}`)
      .join("; ");
    throw new Error(`Configuración de entorno inválida: ${detalles}`);
  }

  if (resultado.data.ACCESO_PIPO === "solo-agente" && resultado.data.NUMERO_AGENTE === null) {
    throw new Error(
      "Configuración de entorno inválida: NUMERO_AGENTE es obligatorio cuando ACCESO_PIPO es solo-agente",
    );
  }

  return resultado.data;
}
