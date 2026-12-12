import { describe, expect, it } from "vitest";
import { abrirBaseDatos } from "../src/datos/baseDatos.js";
import { crearHistorialChat, MAX_CARACTERES_POR_MENSAJE, MENSAJES_EN_HISTORIAL } from "../src/datos/historialChat.js";

describe("historial del chat", () => {
  it("devuelve los mensajes en orden y separados por chat", () => {
    const historial = crearHistorialChat(abrirBaseDatos(":memory:"));
    historial.agregar("a", "agente", "busco galpones");
    historial.agregar("a", "pipo", "Encontré 7");
    historial.agregar("b", "agente", "hola");

    expect(historial.ultimos("a")).toEqual([
      { rol: "agente", texto: "busco galpones" },
      { rol: "pipo", texto: "Encontré 7" },
    ]);
    expect(historial.ultimos("c")).toEqual([]);
  });

  it("solo conserva los últimos mensajes, recorta los largos y sobrevive a una instancia nueva", () => {
    const baseDatos = abrirBaseDatos(":memory:");
    const historial = crearHistorialChat(baseDatos);
    for (let numero = 1; numero <= MENSAJES_EN_HISTORIAL * 3; numero += 1) {
      historial.agregar("a", "agente", `mensaje ${numero}`);
    }
    historial.agregar("a", "pipo", "x".repeat(MAX_CARACTERES_POR_MENSAJE * 2));

    const recuperado = crearHistorialChat(baseDatos).ultimos("a");

    expect(recuperado).toHaveLength(MENSAJES_EN_HISTORIAL);
    expect(recuperado.at(-1)?.texto).toHaveLength(MAX_CARACTERES_POR_MENSAJE);
    expect(recuperado.at(-2)?.texto).toBe(`mensaje ${MENSAJES_EN_HISTORIAL * 3}`);
  });

  it("lanza error ante chat, rol o texto inválidos", () => {
    const historial = crearHistorialChat(abrirBaseDatos(":memory:"));
    expect(() => historial.agregar(" ", "agente", "hola")).toThrow("chat");
    expect(() => historial.agregar("a", "otro" as never, "hola")).toThrow("rol");
    expect(() => historial.agregar("a", "pipo", "   ")).toThrow("vacío");
    expect(() => historial.ultimos("")).toThrow("chat");
  });
});
