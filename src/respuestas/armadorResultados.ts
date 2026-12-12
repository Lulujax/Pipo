import type { WAMessage } from "baileys";
import { pareceInmueble } from "../busqueda/pareceInmueble.js";
import type { InmuebleGuardado } from "../datos/repositorioInmuebles.js";
import type { MensajesCercanos, RepositorioMensajes } from "../datos/repositorioMensajes.js";
import type { EnvioMensaje } from "../envio/colaEnvio.js";
import { extraerTelefonoDeJid } from "../whatsapp/contactos.js";
import { extraerTextoMensaje } from "../whatsapp/manejadorGrupos.js";
import { formatearContacto, formatearInmueble } from "./formateador.js";

export const MAX_FOTOS_POR_INMUEBLE = 30;

export interface DependenciasArmador {
  repositorio: RepositorioMensajes;
  resolverTelefonoDeLid: (lid: string) => Promise<string | null>;
}

export type ArmadorResultados = (
  chat: string,
  inmueble: InmuebleGuardado,
  posicion: number,
) => Promise<EnvioMensaje[]>;

const momento = (mensaje: WAMessage): number => Number(mensaje.messageTimestamp ?? 0);

export function elegirFotos(original: WAMessage, cercanos: MensajesCercanos): WAMessage[] {
  const otrasPublicaciones = cercanos.textos.filter((mensaje) => pareceInmueble(extraerTextoMensaje(mensaje) ?? ""));
  const idsConTexto = new Set(cercanos.textos.map((mensaje) => mensaje.key.id));
  const distanciaA = (foto: WAMessage, publicacion: WAMessage): number => Math.abs(momento(foto) - momento(publicacion));

  return cercanos.fotos
    .filter((foto) => !idsConTexto.has(foto.key.id))
    .filter((foto) => otrasPublicaciones.every((otra) => distanciaA(foto, original) <= distanciaA(foto, otra)))
    .sort((primera, segunda) => momento(primera) - momento(segunda))
    .slice(0, MAX_FOTOS_POR_INMUEBLE);
}

export function crearArmadorResultados(dependencias: DependenciasArmador): ArmadorResultados {
  const { repositorio, resolverTelefonoDeLid } = dependencias;
  if (!repositorio || typeof resolverTelefonoDeLid !== "function") {
    throw new Error("repositorio y resolverTelefonoDeLid son obligatorios");
  }

  const telefonoDelRemitente = async (original: WAMessage): Promise<string | null> => {
    const clave = original.key as WAMessage["key"] & { participantAlt?: string | null };
    const directo = extraerTelefonoDeJid(clave.participantAlt) ?? extraerTelefonoDeJid(clave.participant);
    if (directo !== null || !clave.participant?.endsWith("@lid")) {
      return directo;
    }
    return extraerTelefonoDeJid(await resolverTelefonoDeLid(clave.participant));
  };

  return async (chat, inmueble, posicion) => {
    const original = repositorio.buscarOriginal(inmueble.idMensaje);
    if (original === null) {
      return [{ chat, texto: formatearInmueble(inmueble, posicion) }];
    }
    const fotos = elegirFotos(original, repositorio.buscarCercanos(original));
    const telefonoRemitente = await telefonoDelRemitente(original);
    const telefonoPublicacion =
      inmueble.telefonoContacto !== null && inmueble.telefonoContacto !== telefonoRemitente
        ? inmueble.telefonoContacto
        : null;
    return [
      { chat, texto: "publicación original", reenviar: original },
      ...fotos.map((foto) => ({ chat, texto: "foto de la publicación", reenviar: foto })),
      {
        chat,
        texto: formatearContacto({
          nombre: original.pushName ?? null,
          telefonoRemitente,
          telefonoPublicacion,
          nombreGrupo: inmueble.nombreGrupo,
          publicadoEn: inmueble.publicadoEn,
        }),
      },
    ];
  };
}
