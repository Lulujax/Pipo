import { normalizeMessageContent, type WAMessage } from "baileys";
import type { Logger } from "pino";
import { pareceInmueble } from "../busqueda/pareceInmueble.js";
import type { InmuebleGuardado } from "../datos/repositorioInmuebles.js";
import type { MensajesCercanos, RepositorioMensajes } from "../datos/repositorioMensajes.js";
import type { EnvioMensaje, Multimedia } from "../envio/colaEnvio.js";
import { logger as loggerPorDefecto } from "../logs/logger.js";
import { extraerTextoMensaje } from "../whatsapp/manejadorGrupos.js";
import type { ResolutorContacto } from "./fichaContacto.js";
import { formatearContacto, formatearFotosFaltantes, formatearInmueble } from "./formateador.js";

export const MAX_FOTOS_POR_INMUEBLE = 30;
export const DESCARGAS_SIMULTANEAS = 4;

export interface DependenciasArmador {
  repositorio: Pick<RepositorioMensajes, "buscarOriginal" | "buscarCercanos">;
  resolverContacto: ResolutorContacto;
  descargar: (mensaje: WAMessage) => Promise<Multimedia>;
  logger?: Logger;
}

export type ArmadorResultados = (
  chat: string,
  inmueble: InmuebleGuardado,
  posicion: number,
) => Promise<EnvioMensaje[]>;

const momento = (mensaje: WAMessage): number => Number(mensaje.messageTimestamp ?? 0);

function tieneMultimedia(mensaje: WAMessage): boolean {
  const contenido = normalizeMessageContent(mensaje.message);
  return Boolean(contenido?.imageMessage ?? contenido?.videoMessage);
}

export function elegirFotos(original: WAMessage, cercanos: MensajesCercanos): WAMessage[] {
  const otrasPublicaciones = cercanos.textos.filter((mensaje) => pareceInmueble(extraerTextoMensaje(mensaje) ?? ""));
  const idsConTexto = new Set(cercanos.textos.map((mensaje) => mensaje.key.id));
  const distanciaA = (foto: WAMessage, publicacion: WAMessage): number => Math.abs(momento(foto) - momento(publicacion));

  const cercanas = cercanos.fotos
    .filter((foto) => !idsConTexto.has(foto.key.id))
    .filter((foto) => otrasPublicaciones.every((otra) => distanciaA(foto, original) <= distanciaA(foto, otra)))
    .sort((primera, segunda) => momento(primera) - momento(segunda));
  return [...(tieneMultimedia(original) ? [original] : []), ...cercanas].slice(0, MAX_FOTOS_POR_INMUEBLE);
}

export function crearArmadorResultados(dependencias: DependenciasArmador): ArmadorResultados {
  const { repositorio, resolverContacto, descargar, logger: registro = loggerPorDefecto } = dependencias;
  if (!repositorio || typeof resolverContacto !== "function" || typeof descargar !== "function") {
    throw new Error("repositorio, resolverContacto y descargar son obligatorios");
  }

  const descargarFotos = async (fotos: readonly WAMessage[]): Promise<Multimedia[]> => {
    const listas: Multimedia[] = [];
    for (let inicio = 0; inicio < fotos.length; inicio += DESCARGAS_SIMULTANEAS) {
      const lote = fotos.slice(inicio, inicio + DESCARGAS_SIMULTANEAS);
      const resultados = await Promise.allSettled(lote.map((foto) => descargar(foto)));
      for (const [indice, resultado] of resultados.entries()) {
        if (resultado.status === "fulfilled") {
          listas.push(resultado.value);
        } else {
          registro.warn(
            { idMensaje: lote[indice]?.key.id, error: String(resultado.reason) },
            "no se pudo descargar una foto",
          );
        }
      }
    }
    return listas;
  };

  return async (chat, inmueble, posicion) => {
    const contacto = await resolverContacto(inmueble);
    if (contacto === null) {
      throw new Error("El inmueble no tiene un contacto al que se pueda escribir");
    }
    const original = repositorio.buscarOriginal(inmueble.idMensaje);
    const textoOriginal = original === null ? null : extraerTextoMensaje(original);
    const fotos = original === null ? [] : elegirFotos(original, repositorio.buscarCercanos(original));
    const descargadas = await descargarFotos(fotos);
    const faltantes = fotos.length - descargadas.length;
    const fichas = contacto.secundaria === null ? [contacto.principal] : [contacto.principal, contacto.secundaria];

    return [
      textoOriginal === null
        ? { chat, texto: formatearInmueble(inmueble, posicion) }
        : { chat, texto: textoOriginal, textoAjeno: true },
      ...descargadas.map((multimedia) => ({ chat, texto: "foto de la publicación", multimedia })),
      ...(faltantes > 0 ? [{ chat, texto: formatearFotosFaltantes(faltantes) }] : []),
      {
        chat,
        texto: formatearContacto({
          contacto,
          nombreGrupo: inmueble.nombreGrupo,
          publicadoEn: inmueble.publicadoEn,
          otrosGrupos: inmueble.otrosGrupos ?? 0,
        }),
      },
      ...fichas.map((ficha) => ({ chat, texto: "ficha de contacto", ficha })),
    ];
  };
}
