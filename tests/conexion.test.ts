import type { WAMessage } from "baileys";
import { describe, expect, it } from "vitest";
import { DisconnectReason } from "baileys";
import { debeReconectar, esMensajePrivadoReciente } from "../src/whatsapp/conexion.js";

const AHORA_MS = 1_800_000_000_000;

function mensaje(remoteJid: string, segundos: number | undefined): WAMessage {
  return { key: { remoteJid, id: "A" }, messageTimestamp: segundos } as unknown as WAMessage;
}

describe("esMensajePrivadoReciente", () => {
  it("acepta un privado de hace segundos", () => {
    expect(esMensajePrivadoReciente(mensaje("584141234567@s.whatsapp.net", AHORA_MS / 1000 - 10), AHORA_MS)).toBe(true);
  });

  it("rechaza uno viejo, uno de grupo y uno sin fecha", () => {
    expect(esMensajePrivadoReciente(mensaje("584141234567@s.whatsapp.net", AHORA_MS / 1000 - 1200), AHORA_MS)).toBe(false);
    expect(esMensajePrivadoReciente(mensaje("120363@g.us", AHORA_MS / 1000 - 5), AHORA_MS)).toBe(false);
    expect(esMensajePrivadoReciente(mensaje("584141234567@s.whatsapp.net", undefined), AHORA_MS)).toBe(false);
  });

  it("lanza error ante tiempos inválidos", () => {
    expect(() => esMensajePrivadoReciente(mensaje("1@s.whatsapp.net", 1), Number.NaN)).toThrow("válidos");
    expect(() => esMensajePrivadoReciente(mensaje("1@s.whatsapp.net", 1), AHORA_MS, 0)).toThrow("válidos");
  });
});

describe("debeReconectar", () => {
  it("reconecta ante cortes normales pero no si la sesión se cerró o fue reemplazada por otra copia", () => {
    expect(debeReconectar(DisconnectReason.connectionClosed)).toBe(true);
    expect(debeReconectar(DisconnectReason.restartRequired)).toBe(true);
    expect(debeReconectar(null)).toBe(true);
    expect(debeReconectar(DisconnectReason.loggedOut)).toBe(false);
    expect(debeReconectar(DisconnectReason.connectionReplaced)).toBe(false);
  });
});
