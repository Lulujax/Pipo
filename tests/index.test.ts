import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { WAMessage, WASocket } from "baileys";
import { describe, expect, it, vi } from "vitest";
import {
  cargarArchivoEntorno,
  crearEnrutadorMensajes,
  crearEnviadorWhatsApp,
  JID_ESTADOS,
} from "../src/index.js";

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

describe("crearEnviadorWhatsApp", () => {
  it("envía texto plano cuando no hay rutaImagen", async () => {
    const sendMessage = vi.fn(async () => undefined);
    const enviar = crearEnviadorWhatsApp(() => ({ sendMessage: sendMessage as never }));

    await enviar({ chat: "584141234567@s.whatsapp.net", texto: "Hola Pipo" });

    expect(sendMessage).toHaveBeenCalledWith("584141234567@s.whatsapp.net", {
      text: "🤖 Hola Pipo",
    }, { messageId: expect.any(String) });
  });

  it("envía imagen con caption cuando hay rutaImagen", async () => {
    const sendMessage = vi.fn(async () => undefined);
    const enviar = crearEnviadorWhatsApp(() => ({ sendMessage: sendMessage as never }));

    await enviar({
      chat: "584141234567@s.whatsapp.net",
      texto: "Galpón",
      rutaImagen: "data/fotos/1.jpg",
    });

    expect(sendMessage).toHaveBeenCalledWith("584141234567@s.whatsapp.net", {
      image: { url: "data/fotos/1.jpg" },
      caption: "🤖 Galpón",
    }, { messageId: expect.any(String) });
  });

  it("lanza error cuando no hay socket conectado", async () => {
    const enviar = crearEnviadorWhatsApp(() => null);

    await expect(
      enviar({ chat: "584141234567@s.whatsapp.net", texto: "Hola" }),
    ).rejects.toThrow("No hay conexión activa");
  });
});

describe("crearEnrutadorMensajes", () => {
  it("manda grupos a manejadorGrupos, privados a manejadorConsultas e ignora status@broadcast", async () => {
    const manejadorGrupos = vi.fn(async () => {});
    const manejadorConsultas = vi.fn(async () => {});
    const enrutar = crearEnrutadorMensajes({ manejadorGrupos, manejadorConsultas });
    const socket = {} as WASocket;

    const mensajeGrupo = { key: { remoteJid: "120363@g.us" } } as WAMessage;
    const mensajePrivado = { key: { remoteJid: "584141234567@s.whatsapp.net" } } as WAMessage;
    const mensajeEstado = { key: { remoteJid: JID_ESTADOS } } as WAMessage;

    await enrutar(socket, mensajeGrupo);
    await enrutar(socket, mensajePrivado);
    await enrutar(socket, mensajeEstado);
    await enrutar(socket, {} as WAMessage);

    expect(manejadorGrupos).toHaveBeenCalledTimes(1);
    expect(manejadorGrupos).toHaveBeenCalledWith(mensajeGrupo, socket);
    expect(manejadorConsultas).toHaveBeenCalledTimes(1);
    expect(manejadorConsultas).toHaveBeenCalledWith(mensajePrivado);
  });
});
