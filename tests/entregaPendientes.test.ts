import { describe, expect, it } from "vitest";
import {
  debePedirOtroLote,
  MAX_PEDIDOS_DE_LOTE,
  MS_SIN_PENDIENTES_PARA_PEDIR,
} from "../src/whatsapp/entregaPendientes.js";

const AHORA = 1_000_000;

describe("debePedirOtroLote", () => {
  it("pide otro lote cuando WhatsApp dejó de entregar sin terminar", () => {
    expect(debePedirOtroLote({ completo: false, ultimoPendienteMs: AHORA - MS_SIN_PENDIENTES_PARA_PEDIR, pedidos: 0 }, AHORA)).toBe(true);
  });

  it("no pide si terminó, si siguen llegando o si llegó al máximo", () => {
    expect(debePedirOtroLote({ completo: true, ultimoPendienteMs: 0, pedidos: 0 }, AHORA)).toBe(false);
    expect(debePedirOtroLote({ completo: false, ultimoPendienteMs: AHORA - 1000, pedidos: 0 }, AHORA)).toBe(false);
    expect(debePedirOtroLote({ completo: false, ultimoPendienteMs: 0, pedidos: MAX_PEDIDOS_DE_LOTE }, AHORA)).toBe(false);
  });

  it("lanza error ante tiempos inválidos", () => {
    expect(() => debePedirOtroLote({ completo: false, ultimoPendienteMs: Number.NaN, pedidos: 0 }, AHORA)).toThrow("válidos");
  });
});
