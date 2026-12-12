import OpenAI from "openai";
import type { Logger } from "pino";
import { z } from "zod";
import { logger as loggerPorDefecto } from "../logs/logger.js";

export const TIMEOUT_IA_MS_POR_DEFECTO = 60_000;
export const TEMPERATURA_IA = 0;

export interface ClienteIa {
  completar(instruccionSistema: string, mensajeUsuario: string): Promise<string>;
}

const esquemaConfiguracionClienteIa = z.object({
  baseUrl: z
    .string({ required_error: "baseUrl es obligatoria" })
    .trim()
    .url("baseUrl debe ser una URL válida"),
  apiKey: z
    .string({ required_error: "apiKey es obligatoria" })
    .trim()
    .min(1, "apiKey no puede estar vacía"),
  modelo: z
    .string({ required_error: "modelo es obligatorio" })
    .trim()
    .min(1, "modelo no puede estar vacío"),
  timeoutMs: z
    .number({ message: "timeoutMs debe ser un entero positivo" })
    .int("timeoutMs debe ser un entero positivo")
    .positive("timeoutMs debe ser mayor que cero")
    .default(TIMEOUT_IA_MS_POR_DEFECTO),
});

export type ConfiguracionClienteIa = z.input<typeof esquemaConfiguracionClienteIa>;

export interface ClienteCompletadoCompatible {
  chat: {
    completions: {
      create(parametros: {
        model: string;
        temperature: number;
        messages: Array<{ role: "system" | "user"; content: string }>;
      }): Promise<{
        choices: Array<{ message?: { content?: string | null } }>;
      }>;
    };
  };
}

export interface DependenciasClienteIa {
  logger?: Logger;
  clienteOpenAi?: ClienteCompletadoCompatible;
}

function validarConfiguracion(config: unknown): z.infer<typeof esquemaConfiguracionClienteIa> {
  const resultado = esquemaConfiguracionClienteIa.safeParse(config);
  if (!resultado.success) {
    const detalles = resultado.error.issues
      .map((incidencia) => `${incidencia.path.join(".") || "config"}: ${incidencia.message}`)
      .join("; ");
    throw new Error(`Configuración de cliente IA inválida: ${detalles}`);
  }
  return resultado.data;
}

export function crearClienteIaOpenAi(
  config: ConfiguracionClienteIa,
  dependencias: DependenciasClienteIa = {},
): ClienteIa {
  const configValida = validarConfiguracion(config);
  const loggerInstancia = dependencias.logger ?? loggerPorDefecto;
  const cliente =
    dependencias.clienteOpenAi ??
    new OpenAI({
      baseURL: configValida.baseUrl,
      apiKey: configValida.apiKey,
      timeout: configValida.timeoutMs,
    });

  return {
    async completar(instruccionSistema: string, mensajeUsuario: string): Promise<string> {
      if (typeof instruccionSistema !== "string" || instruccionSistema.trim().length === 0) {
        throw new Error("La instrucción de sistema para la IA no puede estar vacía");
      }
      if (typeof mensajeUsuario !== "string" || mensajeUsuario.trim().length === 0) {
        throw new Error("El mensaje de usuario para la IA no puede estar vacío");
      }

      const inicioMs = Date.now();
      try {
        const respuesta = await cliente.chat.completions.create({
          model: configValida.modelo,
          temperature: TEMPERATURA_IA,
          messages: [
            { role: "system", content: instruccionSistema },
            { role: "user", content: mensajeUsuario },
          ],
        });

        const contenido = respuesta.choices[0]?.message?.content;
        if (typeof contenido !== "string" || contenido.trim().length === 0) {
          throw new Error("La IA devolvió una respuesta vacía");
        }

        const duracionMs = Date.now() - inicioMs;
        loggerInstancia.info(
          { modelo: configValida.modelo, duracionMs },
          "respuesta de IA recibida",
        );

        return contenido;
      } catch (error) {
        const duracionMs = Date.now() - inicioMs;
        const mensajeError = error instanceof Error ? error.message : "Error desconocido";
        loggerInstancia.error(
          { modelo: configValida.modelo, duracionMs, error: mensajeError },
          "fallo al consultar IA",
        );
        throw error instanceof Error ? error : new Error(mensajeError);
      }
    },
  };
}
