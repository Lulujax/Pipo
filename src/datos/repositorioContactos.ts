import { jidNormalizedUser, type Contact } from "baileys";
import type Database from "better-sqlite3";
import { SUFIJO_JID_PERSONA, extraerTelefonoDeJid } from "../whatsapp/contactos.js";

const SUFIJO_LID = "@lid";

export interface NombresContacto {
  guardado: string | null;
  perfil: string | null;
}

export interface RepositorioContactos {
  guardar(contactos: readonly Partial<Contact>[]): number;
  buscarNombres(telefono: string): NombresContacto;
  telefonoDeLid(lid: string): string | null;
  vincular(lid: string, telefono: string): void;
  contarConNombreGuardado(): number;
}

function limpiarNombre(nombre: string | null | undefined): string | null {
  const limpio = nombre?.replace(/\s+/g, " ").trim() ?? "";
  return /\p{L}/u.test(limpio) ? limpio : null;
}

function esPersona(jid: string): boolean {
  return jid.endsWith(SUFIJO_JID_PERSONA) || jid.endsWith(SUFIJO_LID);
}

export function crearRepositorioContactos(baseDatos: Database.Database): RepositorioContactos {
  const insertar = baseDatos.prepare(`
    INSERT INTO contactos (jid, lid, telefono, nombreGuardado, nombrePerfil) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (jid) DO UPDATE SET
      lid = COALESCE(excluded.lid, lid),
      telefono = COALESCE(excluded.telefono, telefono),
      nombreGuardado = COALESCE(excluded.nombreGuardado, nombreGuardado),
      nombrePerfil = COALESCE(excluded.nombrePerfil, nombrePerfil)
  `);

  const guardarUno = (contacto: Partial<Contact>): number => {
    const jid = jidNormalizedUser(contacto.id ?? undefined);
    if (!esPersona(jid)) {
      return 0;
    }
    const lid = jid.endsWith(SUFIJO_LID) ? jid : jidNormalizedUser(contacto.lid ?? undefined) || null;
    const telefono = extraerTelefonoDeJid(jid) ?? extraerTelefonoDeJid(contacto.phoneNumber);
    return insertar.run(
      jid,
      lid,
      telefono,
      limpiarNombre(contacto.name),
      limpiarNombre(contacto.verifiedName) ?? limpiarNombre(contacto.notify),
    ).changes;
  };

  const telefonoDeLid = (lid: string): string | null => {
    const fila = baseDatos
      .prepare("SELECT telefono FROM contactos WHERE lid = ? AND telefono IS NOT NULL LIMIT 1")
      .get(jidNormalizedUser(lid)) as { telefono: string } | undefined;
    return fila?.telefono ?? null;
  };

  return {
    vincular: (lid, telefono) => {
      if (telefonoDeLid(lid) !== telefono) {
        guardarUno({ id: lid, phoneNumber: `${telefono}${SUFIJO_JID_PERSONA}` });
      }
    },
    guardar: (contactos) => {
      if (!Array.isArray(contactos)) {
        throw new Error("Los contactos a guardar deben ser una lista");
      }
      return baseDatos.transaction(() => contactos.reduce((total, contacto) => total + guardarUno(contacto), 0))();
    },
    buscarNombres: (telefono) => {
      if (!/^\d+$/.test(telefono)) {
        throw new Error("El teléfono a buscar debe tener solo dígitos");
      }
      const filas = baseDatos
        .prepare(
          `SELECT nombreGuardado, nombrePerfil FROM contactos
           WHERE telefono = ? OR lid IN (SELECT lid FROM contactos WHERE telefono = ? AND lid IS NOT NULL)`,
        )
        .all(telefono, telefono) as { nombreGuardado: string | null; nombrePerfil: string | null }[];
      return {
        guardado: filas.find((fila) => fila.nombreGuardado !== null)?.nombreGuardado ?? null,
        perfil: filas.find((fila) => fila.nombrePerfil !== null)?.nombrePerfil ?? null,
      };
    },
    telefonoDeLid,
    contarConNombreGuardado: () =>
      (baseDatos.prepare("SELECT COUNT(*) AS total FROM contactos WHERE nombreGuardado IS NOT NULL").get() as { total: number }).total,
  };
}
