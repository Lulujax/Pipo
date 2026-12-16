import { generateWAMessageContent, type WAMessage, type WASocket } from "baileys";
import { describe, expect, it, vi } from "vitest";
import { conTiempoLimite } from "../src/dominio/tiempoLimite.js";
import { construirContenido, crearEnviadorWhatsApp } from "../src/envio/enviadorWhatsApp.js";
import { crearLogger } from "../src/logs/logger.js";
import { crearAccesoGrupos, MAX_BYTES_MULTIMEDIA } from "../src/whatsapp/accesoGrupos.js";
import { COLECCION_AGENDA, pedirAgendaSiFalta } from "../src/whatsapp/agenda.js";
import { bloquearEnvios, elegirMensajesPorResponder } from "../src/whatsapp/conexion.js";

const CHAT = "584141234567@s.whatsapp.net";
const registro = crearLogger("silent");

describe("conexión de los grupos", () => {
  it("tiene bloqueado el envío de mensajes", async () => {
    const sendMessage = vi.fn();
    const socket = { sendMessage, relayMessage: vi.fn() } as unknown as WASocket;

    bloquearEnvios(socket);

    await expect(socket.sendMessage(CHAT, { text: "hola" })).rejects.toThrow("solo lectura");
    await expect(socket.relayMessage(CHAT, {}, {} as never)).rejects.toThrow("solo lectura");
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("descarga la foto con sus medidas y rechaza lo vacío, lo enorme y lo que no es foto", async () => {
    const conImagen = (imagen: object) => ({ key: {}, message: { imageMessage: imagen } }) as unknown as WAMessage;
    const acceso = crearAccesoGrupos(() => null, registro, async () => Buffer.from("foto"));
    const vacio = crearAccesoGrupos(() => null, registro, async () => Buffer.alloc(0));

    expect(
      await acceso.descargar(conImagen({ mimetype: "image/jpeg", width: 10, height: 20, jpegThumbnail: Buffer.from("a") })),
    ).toEqual({ clase: "imagen", contenido: Buffer.from("foto"), mimetype: "image/jpeg", miniatura: "YQ==", ancho: 10, alto: 20 });
    await expect(vacio.descargar(conImagen({}))).rejects.toThrow("vacía");
    await expect(acceso.descargar(conImagen({ fileLength: MAX_BYTES_MULTIMEDIA + 1 }))).rejects.toThrow("tamaño");
    await expect(acceso.descargar({ message: { conversation: "hola" } } as WAMessage)).rejects.toThrow("no tiene foto");
  });

  it("sin conexión lo dice al pedir los grupos y no rompe al buscar un teléfono", async () => {
    const acceso = crearAccesoGrupos(() => null, registro);

    expect(acceso.conectado()).toBe(false);
    expect(acceso.numeroPropio()).toBeNull();
    expect(await acceso.telefonoDeLid("1@lid")).toBeNull();
    await expect(acceso.listarGrupos()).rejects.toThrow("No hay conexión");
  });
});

describe("agenda", () => {
  const crearSocket = () => ({ authState: { keys: { set: vi.fn(async () => {}) } }, resyncAppState: vi.fn(async () => {}) });

  it("la pide solo si no hay ningún nombre guardado", async () => {
    const socket = crearSocket();

    await pedirAgendaSiFalta(socket as never, { contarConNombreGuardado: () => 12 }, registro);
    expect(socket.resyncAppState).not.toHaveBeenCalled();

    await pedirAgendaSiFalta(socket as never, { contarConNombreGuardado: () => 0 }, registro);
    expect(socket.resyncAppState).toHaveBeenCalledWith([COLECCION_AGENDA], false);
  });

  it("si WhatsApp no la entrega, no detiene a Pipo", async () => {
    const socket = crearSocket();
    socket.resyncAppState.mockRejectedValue(new Error("sin llave"));

    await expect(pedirAgendaSiFalta(socket as never, { contarConNombreGuardado: () => 0 }, registro)).resolves.toBeUndefined();
  });
});

describe("enviador de Pipo", () => {
  const sinEsperar = { maxIntentos: 2, esperar: async () => {} };

  it("marca lo que escribe Pipo y deja intacta la descripción ajena", () => {
    expect(construirContenido({ chat: CHAT, texto: "Hola" })).toEqual({ text: "🤖 Hola" });
    expect(construirContenido({ chat: CHAT, texto: "Vendo casa", textoAjeno: true })).toEqual({ text: "Vendo casa" });
    expect(construirContenido({ chat: CHAT, texto: "Galpón", rutaImagen: "a.jpg" })).toEqual({
      image: { url: "a.jpg" },
      caption: "🤖 Galpón",
    });
  });

  it("la librería de WhatsApp convierte la ficha en una tarjeta de contacto real", async () => {
    const contenido = construirContenido({
      chat: CHAT,
      texto: "ficha",
      ficha: { nombre: "Ana Pérez", telefono: "584141112233" },
    });

    const generado = await generateWAMessageContent(contenido, { upload: vi.fn() as never });

    expect(generado.contactMessage?.displayName).toBe("Ana Pérez");
    expect(generado.contactMessage?.vcard).toContain("waid=584141112233");
  });

  it("la librería de WhatsApp acepta la foto descargada sin volver a calcular su miniatura", async () => {
    const contenido = construirContenido({
      chat: CHAT,
      texto: "foto",
      multimedia: { clase: "imagen", contenido: Buffer.from("foto"), mimetype: "image/jpeg", miniatura: "YQ==", ancho: 10, alto: 20 },
    });
    const upload = vi.fn(async () => ({ mediaUrl: "https://prueba.test/a", directPath: "/a" }));

    const generado = await generateWAMessageContent(contenido, { upload: upload as never });

    expect(upload).toHaveBeenCalledTimes(1);
    expect(generado.imageMessage?.width).toBe(10);
    expect(generado.imageMessage?.mimetype).toBe("image/jpeg");
  });

  it("espera a que vuelva la conexión y falla con mensaje claro si no vuelve", async () => {
    const sendMessage = vi.fn(async () => undefined);
    const obtenerSocket = vi.fn().mockReturnValueOnce(null).mockReturnValue({ sendMessage });

    await crearEnviadorWhatsApp(obtenerSocket, sinEsperar)({ chat: CHAT, texto: "Hola" });

    expect(sendMessage).toHaveBeenCalledWith(CHAT, { text: "🤖 Hola" });
    await expect(crearEnviadorWhatsApp(() => null, sinEsperar)({ chat: CHAT, texto: "Hola" })).rejects.toThrow(
      "No hay conexión activa",
    );
  });
});

describe("mensajes que Pipo responde", () => {
  const ahoraMs = 1_800_000_000_000;
  const hace = (horas: number): WAMessage =>
    ({ key: { remoteJid: CHAT, id: String(horas) }, messageTimestamp: ahoraMs / 1000 - horas * 3600 }) as unknown as WAMessage;

  it("atiende lo que llegó mientras estaba apagado, pero no el historial ni lo viejo", () => {
    const mensajes = [hace(0), hace(2), hace(30)];

    expect(elegirMensajesPorResponder(mensajes, "nuevos", ahoraMs)).toHaveLength(2);
    expect(elegirMensajesPorResponder(mensajes, "recuperados", ahoraMs)).toHaveLength(1);
    expect(elegirMensajesPorResponder(mensajes, "historial", ahoraMs)).toEqual([]);
  });
});

describe("conTiempoLimite", () => {
  it("devuelve el resultado a tiempo, corta lo que tarda y valida el límite", async () => {
    expect(await conTiempoLimite(Promise.resolve("ok"), 50, "tarde")).toBe("ok");
    await expect(conTiempoLimite(new Promise(() => {}), 5, "tarde")).rejects.toThrow("tarde");
    await expect(conTiempoLimite(Promise.resolve(1), 0, "tarde")).rejects.toThrow("positivo");
  });
});
