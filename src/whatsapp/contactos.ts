import type { WAMessageKey } from "baileys";
import { z } from "zod";
import { enmascararTelefono } from "../logs/enmascarar.js";
import { logger } from "../logs/logger.js";

export const SUFIJO_JID_PERSONA = "@s.whatsapp.net";
export const SUFIJO_JID_GRUPO = "@g.us";
export const CONTACTO_NO_DISPONIBLE = "no disponible";

export type ClaveMensaje = WAMessageKey & { participantPn?: string | null };

const esquemaClaveMensaje = z.object({
  remoteJid: z.string().nullish(),
  remoteJidAlt: z.string().nullish(),
  participant: z.string().nullish(),
  participantAlt: z.string().nullish(),
  participantPn: z.string().nullish(),
});

function validarClave(clave: unknown): z.infer<typeof esquemaClaveMensaje> {
  const resultado = esquemaClaveMensaje.safeParse(clave);
  if (!resultado.success) {
    throw new Error("La clave del mensaje de WhatsApp es inválida");
  }
  return resultado.data;
}

export function extraerTelefonoDeJid(jid: string | null | undefined): string | null {
  if (typeof jid !== "string" || !jid.endsWith(SUFIJO_JID_PERSONA)) {
    return null;
  }
  const usuario = jid.slice(0, -SUFIJO_JID_PERSONA.length).split(":")[0];
  if (usuario === undefined || !/^\d+$/.test(usuario)) {
    return null;
  }
  return usuario;
}

export function resolverTelefonoRemitente(clave: ClaveMensaje): string | null {
  const datos = validarClave(clave);
  const candidatos = [datos.participantAlt, datos.participantPn, datos.participant];

  for (const candidato of candidatos) {
    const telefono = extraerTelefonoDeJid(candidato);
    if (telefono !== null) {
      logger.debug({ telefono: enmascararTelefono(telefono) }, "teléfono del remitente resuelto");
      return telefono;
    }
  }

  logger.debug("teléfono del remitente no disponible");
  return null;
}

export interface IdentidadPropia {
  numero: string | null;
  lid: string | null;
}

export function extraerUsuarioDeJid(jid: string | null | undefined): string | null {
  if (typeof jid !== "string" || !jid.includes("@")) {
    return null;
  }
  const usuario = jid.split("@")[0]?.split(":")[0];
  return usuario !== undefined && /^\d+$/.test(usuario) ? usuario : null;
}

export function esChatPropio(clave: ClaveMensaje, identidad: IdentidadPropia): boolean {
  const jid = validarClave(clave).remoteJid;
  if (typeof jid !== "string" || jid.endsWith(SUFIJO_JID_GRUPO)) {
    return false;
  }
  const usuario = extraerUsuarioDeJid(jid);
  if (usuario === null) {
    return false;
  }
  if (jid.endsWith("@lid")) {
    return usuario === identidad.lid;
  }
  return jid.endsWith(SUFIJO_JID_PERSONA) && usuario === identidad.numero;
}

export function esChatDeAgente(clave: ClaveMensaje, numeroAgente: string): boolean {
  if (typeof numeroAgente !== "string" || !/^\d+$/.test(numeroAgente.trim())) {
    throw new Error("El número de la agente debe contener solo dígitos");
  }
  const datos = validarClave(clave);

  if (datos.remoteJid?.endsWith(SUFIJO_JID_GRUPO)) {
    return false;
  }

  const numeroLimpio = numeroAgente.trim();
  return [datos.remoteJid, datos.remoteJidAlt].some(
    (jid) => extraerTelefonoDeJid(jid) === numeroLimpio,
  );
}
