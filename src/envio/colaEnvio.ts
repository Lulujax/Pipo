import type { Logger } from "pino";
import { z } from "zod";
import { describirTexto, enmascararJid } from "../logs/enmascarar.js";
import { logger as loggerPorDefecto } from "../logs/logger.js";
import type { FichaContacto } from "../respuestas/fichaContacto.js";

export const VENTANA_MINUTO_MS = 60_000;

export interface Multimedia {
  clase: "imagen" | "video";
  contenido: Buffer;
  mimetype?: string;
  miniatura?: string;
  ancho?: number;
  alto?: number;
}

export interface EnvioMensaje {
  chat: string;
  texto: string;
  rutaImagen?: string;
  textoAjeno?: boolean;
  multimedia?: Multimedia;
  ficha?: FichaContacto;
}

export interface RelojCola {
  ahora(): number;
  esperar(ms: number): Promise<void>;
}

export interface OpcionesColaEnvio {
  enviar: (envio: EnvioMensaje) => Promise<void>;
  msEntreMensajes: number;
  msDentroDelGrupo?: number;
  maxPorMinuto: number;
  reloj?: RelojCola;
  logger?: Logger;
}

export interface ColaEnvio {
  encolar(envio: EnvioMensaje): Promise<void>;
  encolarGrupo(envios: readonly EnvioMensaje[]): Promise<void>;
  pendientes(): number;
}

interface TareaEnvio {
  envios: EnvioMensaje[];
  resolver: () => void;
  rechazar: (error: Error) => void;
}

const esquemaOpcionesCola = z.object({
  msEntreMensajes: z
    .number({ message: "msEntreMensajes debe ser un entero no negativo" })
    .int("msEntreMensajes debe ser un entero")
    .min(0, "msEntreMensajes no puede ser negativo"),
  maxPorMinuto: z
    .number({ message: "maxPorMinuto debe ser un entero positivo" })
    .int("maxPorMinuto debe ser un entero")
    .min(1, "maxPorMinuto debe ser al menos 1"),
});

const esquemaEnvio = z.object({
  chat: z
    .string({ required_error: "chat es obligatorio" })
    .trim()
    .min(1, "chat no puede estar vacío"),
  texto: z
    .string({ required_error: "texto es obligatorio" })
    .trim()
    .min(1, "texto no puede estar vacío"),
  rutaImagen: z
    .string({ message: "rutaImagen debe ser texto" })
    .trim()
    .min(1, "rutaImagen no puede estar vacía")
    .optional(),
  textoAjeno: z.boolean().optional(),
  multimedia: z
    .custom<Multimedia>((valor) => Buffer.isBuffer((valor as Multimedia | null)?.contenido), "debe traer contenido")
    .optional(),
  ficha: z
    .object({ nombre: z.string().min(1), telefono: z.string().regex(/^\d{10,15}$/, "teléfono inválido") })
    .optional(),
});

const relojSistema: RelojCola = {
  ahora: () => Date.now(),
  esperar: (ms: number) =>
    new Promise((resolver) => {
      setTimeout(resolver, ms);
    }),
};

function enmascararDestinoSeguro(chat: string): string {
  try {
    return enmascararJid(chat);
  } catch {
    return `destino(${chat.length})`;
  }
}

function validarOpciones(opciones: OpcionesColaEnvio): {
  msEntreMensajes: number;
  maxPorMinuto: number;
} {
  if (!opciones || typeof opciones !== "object") {
    throw new Error("Las opciones de la cola de envío son obligatorias");
  }
  if (typeof opciones.enviar !== "function") {
    throw new Error("La función de envío es obligatoria");
  }

  const validado = esquemaOpcionesCola.safeParse({
    msEntreMensajes: opciones.msEntreMensajes,
    maxPorMinuto: opciones.maxPorMinuto,
  });
  if (!validado.success) {
    const detalles = validado.error.issues
      .map((incidencia) => `${incidencia.path.join(".") || "opciones"}: ${incidencia.message}`)
      .join("; ");
    throw new Error(`Configuración de cola de envío inválida: ${detalles}`);
  }

  return validado.data;
}

function validarEnvio(envio: unknown): EnvioMensaje {
  const validado = esquemaEnvio.safeParse(envio);
  if (!validado.success) {
    const detalles = validado.error.issues
      .map((incidencia) => `${incidencia.path.join(".") || "envio"}: ${incidencia.message}`)
      .join("; ");
    throw new Error(`Envío inválido: ${detalles}`);
  }

  const { chat, texto, rutaImagen, textoAjeno, multimedia, ficha } = validado.data;
  return {
    chat,
    texto,
    ...(rutaImagen === undefined ? {} : { rutaImagen }),
    ...(textoAjeno === undefined ? {} : { textoAjeno }),
    ...(multimedia === undefined ? {} : { multimedia }),
    ...(ficha === undefined ? {} : { ficha }),
  };
}

function depurarMarcasAntiguas(marcas: number[], ahoraMs: number): void {
  while (marcas.length > 0) {
    const primera = marcas[0];
    if (primera === undefined || ahoraMs - primera < VENTANA_MINUTO_MS) {
      break;
    }
    marcas.shift();
  }
}

export function crearColaEnvio(opciones: OpcionesColaEnvio): ColaEnvio {
  const { msEntreMensajes, maxPorMinuto } = validarOpciones(opciones);
  const reloj = opciones.reloj ?? relojSistema;
  const loggerInstancia = opciones.logger ?? loggerPorDefecto;
  const enviar = opciones.enviar;
  const msDentroDelGrupo = opciones.msDentroDelGrupo ?? 0;
  if (!Number.isInteger(msDentroDelGrupo) || msDentroDelGrupo < 0) {
    throw new Error("msDentroDelGrupo debe ser un entero no negativo");
  }

  const cola: TareaEnvio[] = [];
  const marcasEnvios: number[] = [];
  let ultimoEnvioMs: number | null = null;
  let procesando = false;

  async function esperarCupoEnvio(): Promise<void> {
    while (true) {
      const ahoraMs = reloj.ahora();
      depurarMarcasAntiguas(marcasEnvios, ahoraMs);

      const esperaEntreMensajes =
        ultimoEnvioMs === null
          ? 0
          : Math.max(0, ultimoEnvioMs + msEntreMensajes - ahoraMs);

      let esperaVentana = 0;
      if (marcasEnvios.length >= maxPorMinuto) {
        const marcaMasAntigua = marcasEnvios[0];
        if (marcaMasAntigua !== undefined) {
          esperaVentana = Math.max(0, marcaMasAntigua + VENTANA_MINUTO_MS - ahoraMs);
        }
      }

      const esperaNecesaria = Math.max(esperaEntreMensajes, esperaVentana);
      if (esperaNecesaria <= 0) {
        return;
      }

      await reloj.esperar(esperaNecesaria);
    }
  }

  async function procesar(): Promise<void> {
    if (procesando) {
      return;
    }
    procesando = true;

    try {
      while (cola.length > 0) {
        const tarea = cola.shift();
        if (!tarea) {
          continue;
        }

        await esperarCupoEnvio();

        const momentoEnvio = reloj.ahora();
        ultimoEnvioMs = momentoEnvio;
        marcasEnvios.push(momentoEnvio);

        let primerError: Error | null = null;
        for (const [posicion, envio] of tarea.envios.entries()) {
          if (posicion > 0 && msDentroDelGrupo > 0) {
            await reloj.esperar(msDentroDelGrupo);
          }
          try {
            await enviar(envio);
            loggerInstancia.info(
              {
                destino: enmascararDestinoSeguro(envio.chat),
                ...describirTexto(envio.texto),
                tieneImagen: Boolean(envio.rutaImagen),
                esFoto: envio.multimedia !== undefined,
                esFicha: envio.ficha !== undefined,
              },
              "mensaje enviado",
            );
          } catch (error) {
            const errorNormalizado =
              error instanceof Error ? error : new Error("Error desconocido al enviar");
            primerError ??= errorNormalizado;
            loggerInstancia.error(
              {
                destino: enmascararDestinoSeguro(envio.chat),
                error: errorNormalizado.message,
              },
              "fallo al enviar mensaje",
            );
          }
        }
        ultimoEnvioMs = reloj.ahora();
        if (primerError === null) {
          tarea.resolver();
        } else {
          tarea.rechazar(primerError);
        }
      }
    } finally {
      procesando = false;
    }
  }

  const encolarGrupo = (envios: readonly EnvioMensaje[]): Promise<void> => {
    if (!Array.isArray(envios) || envios.length === 0) {
      return Promise.reject(new Error("El grupo de envíos debe tener al menos un mensaje"));
    }
    let enviosValidos: EnvioMensaje[];
    try {
      enviosValidos = envios.map(validarEnvio);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error("Envío inválido"));
    }

    return new Promise<void>((resolver, rechazar) => {
      cola.push({ envios: enviosValidos, resolver, rechazar });
      void procesar();
    });
  };

  return {
    encolar: (envio: EnvioMensaje): Promise<void> => encolarGrupo([envio]),
    encolarGrupo,

    pendientes(): number {
      return cola.length;
    },
  };
}
