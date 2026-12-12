import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { configurarNivelLogger, crearLogger } from "../src/logs/logger.js";

describe("logger", () => {
  it("crea un logger con el nivel especificado y escribe mensajes permitidos", () => {
    const lineas: string[] = [];
    const destino = new Writable({
      write(trozo, _codificacion, continuar) {
        lineas.push(String(trozo));
        continuar();
      },
    });

    const instancia = crearLogger("warn", destino);
    instancia.info("este mensaje no debe salir");
    instancia.warn({ grupo: "Prueba" }, "advertencia registrada");

    expect(instancia.level).toBe("warn");
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).toContain("advertencia registrada");
  });

  it("actualiza el nivel del logger principal con configurarNivelLogger", () => {
    const actualizado = configurarNivelLogger("debug");
    expect(actualizado.level).toBe("debug");

    configurarNivelLogger("info");
    expect(actualizado.level).toBe("info");
  });

  it("lanza error si recibe un nivel de log inválido", () => {
    expect(() =>
      crearLogger("invalido" as unknown as "info"),
    ).toThrowError(/Nivel de log inválido/);
  });
});
