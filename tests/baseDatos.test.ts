import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { abrirBaseDatos } from "../src/datos/baseDatos.js";

describe("abrirBaseDatos", () => {
  it("crea la tabla inmuebles y el índice único en memoria", () => {
    const baseDatos = abrirBaseDatos(":memory:");
    try {
      const tabla = baseDatos
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'inmuebles'",
        )
        .get() as { name: string } | undefined;

      const indice = baseDatos
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'inmuebles'",
        )
        .all() as Array<{ name: string }>;

      expect(tabla?.name).toBe("inmuebles");
      expect(indice.length).toBeGreaterThanOrEqual(1);
    } finally {
      baseDatos.close();
    }
  });

  it("crea la carpeta padre si no existe al abrir un archivo", () => {
    const carpetaTemporal = mkdtempSync(path.join(tmpdir(), "pipo-bd-"));
    const rutaArchivo = path.join(carpetaTemporal, "subcarpeta", "pipo.db");
    const baseDatos = abrirBaseDatos(rutaArchivo);
    try {
      expect(existsSync(path.dirname(rutaArchivo))).toBe(true);
      expect(existsSync(rutaArchivo)).toBe(true);
    } finally {
      baseDatos.close();
      rmSync(carpetaTemporal, { recursive: true, force: true });
    }
  });

  it("lanza error si la ruta está vacía", () => {
    expect(() => abrirBaseDatos("")).toThrowError(/ruta/);
    expect(() => abrirBaseDatos("   ")).toThrowError(/ruta/);
  });
});
