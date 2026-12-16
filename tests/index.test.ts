import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { calcularFechaMinima, cargarArchivoEntorno, usanElMismoNumero } from "../src/index.js";

describe("cargarArchivoEntorno", () => {
  it("lanza error claro indicando copiar .env.example cuando no existe .env", () => {
    const carpeta = mkdtempSync(path.join(tmpdir(), "pipo-env-"));
    try {
      const rutaInexistente = path.join(carpeta, ".env");
      expect(() => cargarArchivoEntorno(rutaInexistente)).toThrow("copia .env.example a .env");
    } finally {
      rmSync(carpeta, { recursive: true, force: true });
    }
  });
});

describe("calcularFechaMinima", () => {
  it("resta los días pedidos y rechaza valores inválidos", () => {
    expect(calcularFechaMinima(90, Date.parse("2026-12-15T00:00:00.000Z"))).toBe("2026-09-16T00:00:00.000Z");
    expect(() => calcularFechaMinima(0, 0)).toThrow("entero positivo");
  });
});

describe("usanElMismoNumero", () => {
  it("detecta el mismo número y no confunde una conexión que aún no abre", () => {
    expect(usanElMismoNumero("584141112233", "584141112233")).toBe(true);
    expect(usanElMismoNumero("584141112233", "584120000000")).toBe(false);
    expect(usanElMismoNumero(null, null)).toBe(false);
  });
});
