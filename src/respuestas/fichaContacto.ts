import type { WAMessage } from "baileys";
import type { RepositorioContactos } from "../datos/repositorioContactos.js";
import type { InmuebleGuardado } from "../datos/repositorioInmuebles.js";
import type { RepositorioMensajes } from "../datos/repositorioMensajes.js";
import { normalizarTelefono } from "../dominio/telefono.js";
import { resolverTelefonoRemitente } from "../whatsapp/contactos.js";

export const NOMBRE_ASESOR_DESCONOCIDO = "Asesor";

export interface FichaContacto {
  nombre: string;
  telefono: string;
}

export interface ContactoAsesor {
  principal: FichaContacto;
  secundaria: FichaContacto | null;
  remitenteConocido: boolean;
}

export interface DependenciasContacto {
  repositorio: Pick<RepositorioMensajes, "buscarOriginal">;
  contactos: Pick<RepositorioContactos, "buscarNombres" | "telefonoDeLid" | "vincular">;
  telefonoDeLid: (lid: string) => Promise<string | null>;
  numeroPropio: () => string | null;
}

export type ResolutorContacto = (inmueble: InmuebleGuardado) => Promise<ContactoAsesor | null>;

function escaparVcard(texto: string): string {
  return texto.replace(/[\r\n]+/g, " ").replace(/([\\;,])/g, "\\$1");
}

export function crearVcard(ficha: FichaContacto): string {
  if (!/^\d{10,15}$/.test(ficha.telefono)) {
    throw new Error("La ficha de contacto necesita un teléfono válido");
  }
  const nombre = escaparVcard(ficha.nombre.trim() || NOMBRE_ASESOR_DESCONOCIDO);
  return [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:;${nombre};;;`,
    `FN:${nombre}`,
    `TEL;type=CELL;type=VOICE;waid=${ficha.telefono}:+${ficha.telefono}`,
    "END:VCARD",
  ].join("\n");
}

export async function recordarTelefonos(
  repositorio: Pick<RepositorioMensajes, "listarRemitentesOcultos">,
  contactos: Pick<RepositorioContactos, "vincular">,
  telefonoDeLid: (lid: string) => Promise<string | null>,
): Promise<number> {
  let recordados = 0;
  for (const lid of repositorio.listarRemitentesOcultos()) {
    const telefono = await telefonoDeLid(lid);
    if (telefono !== null) {
      contactos.vincular(lid, telefono);
      recordados += 1;
    }
  }
  return recordados;
}

function elegirNombre(...candidatos: (string | null | undefined)[]): string {
  const nombres = candidatos.map((candidato) => candidato?.trim() ?? "");
  return nombres.find((nombre) => nombre.length > 0) ?? NOMBRE_ASESOR_DESCONOCIDO;
}

export function crearResolutorContacto(dependencias: DependenciasContacto): ResolutorContacto {
  const { repositorio, contactos, telefonoDeLid, numeroPropio } = dependencias;
  if (!repositorio || !contactos || typeof telefonoDeLid !== "function" || typeof numeroPropio !== "function") {
    throw new Error("repositorio, contactos, telefonoDeLid y numeroPropio son obligatorios");
  }

  const telefonoDelMensaje = async (original: WAMessage): Promise<string | null> => {
    const directo = resolverTelefonoRemitente(original.key) ?? (original.key.fromMe ? numeroPropio() : null);
    const lid = original.key.participant;
    if (!lid?.endsWith("@lid")) {
      return directo;
    }
    const telefono = directo ?? contactos.telefonoDeLid(lid) ?? (await telefonoDeLid(lid).catch(() => null));
    if (telefono !== null) {
      contactos.vincular(lid, telefono);
    }
    return telefono;
  };

  return async (inmueble) => {
    const original = repositorio.buscarOriginal(inmueble.idMensaje);
    const remitente =
      (original === null ? null : await telefonoDelMensaje(original)) ?? normalizarTelefono(inmueble.contactoRemitente);
    const enPublicacion = normalizarTelefono(inmueble.telefonoContacto);
    const telefono = remitente ?? enPublicacion;
    if (telefono === null) {
      return null;
    }

    const nombres = contactos.buscarNombres(telefono);
    const otroTelefono = remitente !== null && enPublicacion !== remitente ? enPublicacion : null;
    return {
      principal: {
        telefono,
        nombre: elegirNombre(
          nombres.guardado,
          otroTelefono === null ? inmueble.nombreContacto : null,
          remitente === null ? null : original?.pushName,
          nombres.perfil,
        ),
      },
      secundaria:
        otroTelefono === null
          ? null
          : {
              telefono: otroTelefono,
              nombre: elegirNombre(contactos.buscarNombres(otroTelefono).guardado, inmueble.nombreContacto),
            },
      remitenteConocido: remitente !== null,
    };
  };
}
