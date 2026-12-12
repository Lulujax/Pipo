import type Database from "better-sqlite3";
import { SUFIJO_JID_GRUPO } from "../whatsapp/contactos.js";

export interface RepositorioGrupos {
  estaActivo(idGrupo: string): boolean;
  listarActivos(): string[];
  activar(idsGrupo: readonly string[]): void;
  desactivar(idsGrupo: readonly string[]): void;
}

function validarIdsGrupo(idsGrupo: readonly string[]): void {
  if (!Array.isArray(idsGrupo) || idsGrupo.some((id) => typeof id !== "string" || !id.endsWith(SUFIJO_JID_GRUPO))) {
    throw new Error("Los ids de grupo son inválidos");
  }
}

export function crearRepositorioGrupos(baseDatos: Database.Database): RepositorioGrupos {
  const ejecutarPorCada = (sql: string, idsGrupo: readonly string[]): void => {
    validarIdsGrupo(idsGrupo);
    const sentencia = baseDatos.prepare(sql);
    baseDatos.transaction(() => idsGrupo.forEach((id) => sentencia.run(id)))();
  };

  return {
    estaActivo: (idGrupo) =>
      baseDatos.prepare("SELECT 1 FROM grupos_activos WHERE idGrupo = ?").get(idGrupo) !== undefined,
    listarActivos: () =>
      baseDatos
        .prepare("SELECT idGrupo FROM grupos_activos ORDER BY idGrupo")
        .all()
        .map((fila) => String((fila as { idGrupo: unknown }).idGrupo)),
    activar: (idsGrupo) =>
      ejecutarPorCada("INSERT OR IGNORE INTO grupos_activos (idGrupo) VALUES (?)", idsGrupo),
    desactivar: (idsGrupo) => ejecutarPorCada("DELETE FROM grupos_activos WHERE idGrupo = ?", idsGrupo),
  };
}
