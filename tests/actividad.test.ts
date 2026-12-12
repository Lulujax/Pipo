import { describe, expect, it } from "vitest";
import { crearRastreadorActividad, UMBRAL_SILENCIO_MS } from "../src/whatsapp/actividad.js";

const INICIO = 1_800_000_000_000;

describe("rastreador de actividad", () => {
  it("no avisa silencio mientras llegan mensajes y sí cuando pasan más de 3 horas", () => {
    const rastreador = crearRastreadorActividad();
    rastreador.registrarConexion(true, INICIO);
    rastreador.registrarMensaje(INICIO + 1000);

    expect(rastreador.haySilencio(INICIO + UMBRAL_SILENCIO_MS)).toBe(false);
    expect(rastreador.haySilencio(INICIO + 1000 + UMBRAL_SILENCIO_MS + 1)).toBe(true);
    expect(rastreador.estado()).toEqual({ conectado: true, ultimoMensajeMs: INICIO + 1000, conectadoDesdeMs: INICIO });
  });

  it("cuenta el silencio desde la conexión si nunca llegó un mensaje y no avisa desconectado", () => {
    const rastreador = crearRastreadorActividad();
    expect(rastreador.haySilencio(INICIO)).toBe(false);

    rastreador.registrarConexion(true, INICIO);
    expect(rastreador.haySilencio(INICIO + UMBRAL_SILENCIO_MS + 1)).toBe(true);

    rastreador.registrarConexion(false, INICIO + 10);
    expect(rastreador.haySilencio(INICIO + UMBRAL_SILENCIO_MS * 5)).toBe(false);
  });

  it("lanza error ante momentos o umbrales inválidos", () => {
    const rastreador = crearRastreadorActividad();
    expect(() => rastreador.registrarMensaje(Number.NaN)).toThrow("válido");
    expect(() => rastreador.registrarConexion(true, -1)).toThrow("válido");
    expect(() => rastreador.haySilencio(INICIO, 0)).toThrow("umbral");
  });
});
