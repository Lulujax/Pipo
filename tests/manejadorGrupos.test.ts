import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import type { WAMessage } from "baileys";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Inmueble } from "../src/dominio/inmueble.js";
import type {
  PublicacionInmueble,
  RepositorioInmuebles,
} from "../src/datos/repositorioInmuebles.js";
import { crearLogger } from "../src/logs/logger.js";
import {
  calcularFechaPublicacion,
  construirRutaFoto,
  crearManejadorGrupos,
  describirContactoEnmascarado,
  elegirTelefonoContacto,
  extraerTextoMensaje,
} from "../src/whatsapp/manejadorGrupos.js";

const ID_GRUPO = "120363000000000001@g.us";
const REMITENTE = "584121112233@s.whatsapp.net";

function crearInmuebleBase(sobreescritura: Partial<Inmueble> = {}): Inmueble {
  return {
    tipo: "galpon",
    operacion: "venta",
    zona: "Valencia",
    metrajeM2: 3000,
    precio: 400000,
    moneda: "USD",
    habitaciones: null,
    banos: null,
    telefonoContacto: null,
    descripcion: "galpon industrial",
    ...sobreescritura,
  };
}

function crearMensaje(campos: Record<string, unknown> = {}): WAMessage {
  return {
    key: { id: "MSG1", remoteJid: ID_GRUPO, fromMe: false, participant: REMITENTE },
    messageTimestamp: 1_700_000_000,
    message: { conversation: "Vendo galpón en Valencia 3000m2" },
    ...campos,
  } as unknown as WAMessage;
}

function crearLoggerSilencioso() {
  const destino = new Writable({
    write(_trozo, _codificacion, continuar) {
      continuar();
    },
  });
  return crearLogger("silent", destino);
}

describe("funciones auxiliares de manejadorGrupos", () => {
  it("extraerTextoMensaje toma conversation, extendedTextMessage y caption", () => {
    expect(extraerTextoMensaje(crearMensaje())).toBe("Vendo galpón en Valencia 3000m2");
    expect(
      extraerTextoMensaje(crearMensaje({ message: { extendedTextMessage: { text: "hola" } } })),
    ).toBe("hola");
    expect(
      extraerTextoMensaje(crearMensaje({ message: { imageMessage: { caption: "pie" } } })),
    ).toBe("pie");
  });

  it("extraerTextoMensaje devuelve null sin texto o con texto en blanco", () => {
    expect(extraerTextoMensaje(crearMensaje({ message: { imageMessage: {} } }))).toBeNull();
    expect(extraerTextoMensaje(crearMensaje({ message: { conversation: "   " } }))).toBeNull();
    expect(extraerTextoMensaje(crearMensaje({ message: null }))).toBeNull();
  });

  it("calcularFechaPublicacion usa la marca del mensaje o la hora actual", () => {
    const ahora = new Date("2026-01-01T00:00:00.000Z");
    expect(calcularFechaPublicacion(crearMensaje(), ahora)).toBe("2023-11-14T22:13:20.000Z");
    expect(calcularFechaPublicacion(crearMensaje({ messageTimestamp: null }), ahora)).toBe(
      ahora.toISOString(),
    );
  });

  it("construirRutaFoto limpia el id y rechaza ids vacíos", () => {
    expect(construirRutaFoto("data/fotos", "AB/..C")).toBe(path.join("data/fotos", "AB___C.jpg"));
    expect(() => construirRutaFoto("data/fotos", "  ")).toThrow("id del mensaje");
  });

  it("elegirTelefonoContacto prefiere el del inmueble, luego el remitente, luego null", () => {
    expect(elegirTelefonoContacto(crearInmuebleBase({ telefonoContacto: "0414-1" }), "58412")).toBe(
      "0414-1",
    );
    expect(elegirTelefonoContacto(crearInmuebleBase(), "58412")).toBe("58412");
    expect(elegirTelefonoContacto(crearInmuebleBase(), null)).toBeNull();
  });

  it("describirContactoEnmascarado nunca devuelve el número completo", () => {
    expect(describirContactoEnmascarado("584121112233")).toBe("58412*****33");
    expect(describirContactoEnmascarado(null)).toBe("no disponible");
    expect(describirContactoEnmascarado("sin digitos")).toBe("no disponible");
  });
});

describe("crearManejadorGrupos", () => {
  let carpetaFotos: string;
  let guardados: PublicacionInmueble[];
  let repositorio: RepositorioInmuebles;
  let extraer: ReturnType<typeof vi.fn>;
  let descargarFoto: ReturnType<typeof vi.fn>;
  let groupMetadata: ReturnType<typeof vi.fn>;

  const crearManejador = () =>
    crearManejadorGrupos({
      estaActivo: (idGrupo: string) => idGrupo === ID_GRUPO,
      extraer: extraer as unknown as (texto: string) => Promise<Inmueble | null>,
      repositorio,
      descargarFoto: descargarFoto as unknown as (mensaje: WAMessage) => Promise<Buffer>,
      carpetaFotos,
      logger: crearLoggerSilencioso(),
      ahora: () => new Date("2026-01-01T00:00:00.000Z"),
    });

  const socket = () => ({ groupMetadata: groupMetadata as never });

  beforeEach(() => {
    carpetaFotos = path.join(mkdtempSync(path.join(tmpdir(), "pipo-fotos-")), "fotos");
    guardados = [];
    repositorio = {
      guardarInmueble: (publicacion) => {
        guardados.push(publicacion);
        return { guardado: true, id: guardados.length };
      },
      buscarCandidatos: () => [],
    };
    extraer = vi.fn(async () => crearInmuebleBase());
    descargarFoto = vi.fn(async () => Buffer.from("foto"));
    groupMetadata = vi.fn(async () => ({ subject: "Grupo Galpones" }));
  });

  afterEach(() => {
    rmSync(path.dirname(carpetaFotos), { recursive: true, force: true });
  });

  it("guarda un inmueble de texto con nombre de grupo y contacto del remitente", async () => {
    await crearManejador()(crearMensaje(), socket());

    expect(guardados).toHaveLength(1);
    expect(guardados[0]).toMatchObject({
      idMensaje: "MSG1",
      idGrupo: ID_GRUPO,
      nombreGrupo: "Grupo Galpones",
      contactoRemitente: "584121112233",
      telefonoContacto: "584121112233",
      rutaFoto: null,
      publicadoEn: "2023-11-14T22:13:20.000Z",
    });
  });

  it("prefiere el teléfono del inmueble sobre el del remitente", async () => {
    extraer.mockResolvedValue(crearInmuebleBase({ telefonoContacto: "04245556677" }));
    await crearManejador()(crearMensaje(), socket());
    expect(guardados[0]?.telefonoContacto).toBe("04245556677");
    expect(guardados[0]?.contactoRemitente).toBe("584121112233");
  });

  it("guarda null y 'no disponible' cuando no hay ningún teléfono", async () => {
    const mensaje = crearMensaje({
      key: { id: "MSG1", remoteJid: ID_GRUPO, fromMe: false, participant: "999@lid" },
    });
    await crearManejador()(mensaje, socket());
    expect(guardados[0]?.telefonoContacto).toBeNull();
    expect(guardados[0]?.contactoRemitente).toBe("no disponible");
  });

  it("descarga y guarda la foto con el pie de foto como texto", async () => {
    const mensaje = crearMensaje({ message: { imageMessage: { caption: "Galpón 3000m2" } } });
    await crearManejador()(mensaje, socket());

    const rutaEsperada = path.join(carpetaFotos, "MSG1.jpg");
    expect(guardados[0]?.rutaFoto).toBe(rutaEsperada);
    expect(existsSync(rutaEsperada)).toBe(true);
    expect(extraer).toHaveBeenCalledWith("Galpón 3000m2");
  });

  it("guarda sin foto si la descarga falla", async () => {
    descargarFoto.mockRejectedValue(new Error("sin red"));
    const mensaje = crearMensaje({ message: { imageMessage: { caption: "Galpón" } } });
    await crearManejador()(mensaje, socket());

    expect(guardados).toHaveLength(1);
    expect(guardados[0]?.rutaFoto).toBeNull();
  });

  it("guarda sin foto si la descarga viene vacía", async () => {
    descargarFoto.mockResolvedValue(Buffer.alloc(0));
    const mensaje = crearMensaje({ message: { imageMessage: { caption: "Galpón" } } });
    await crearManejador()(mensaje, socket());
    expect(guardados[0]?.rutaFoto).toBeNull();
  });

  it("ignora chats privados y grupos no activados", async () => {
    const manejador = crearManejador();
    await manejador(
      crearMensaje({ key: { id: "B", remoteJid: "584141234567@s.whatsapp.net", fromMe: false } }),
      socket(),
    );
    await manejador(
      crearMensaje({ key: { id: "C", remoteJid: "999@g.us", fromMe: false } }),
      socket(),
    );

    expect(extraer).not.toHaveBeenCalled();
    expect(guardados).toHaveLength(0);
  });

  it("guarda lo que la dueña publica en un grupo activado", async () => {
    await crearManejador()(
      crearMensaje({ key: { id: "MIO", remoteJid: ID_GRUPO, fromMe: true } }),
      socket(),
    );

    expect(guardados).toHaveLength(1);
  });

  it("ignora mensajes sin texto sin llamar al extractor", async () => {
    await crearManejador()(crearMensaje({ message: { imageMessage: {} } }), socket());
    expect(extraer).not.toHaveBeenCalled();
    expect(descargarFoto).not.toHaveBeenCalled();
  });

  it("no guarda ni descarga foto si el mensaje no es un inmueble", async () => {
    extraer.mockResolvedValue(null);
    const mensaje = crearMensaje({ message: { imageMessage: { caption: "buenos días" } } });
    await crearManejador()(mensaje, socket());
    expect(guardados).toHaveLength(0);
    expect(descargarFoto).not.toHaveBeenCalled();
  });

  it("consulta los metadatos del grupo una sola vez gracias a la caché", async () => {
    const manejador = crearManejador();
    await manejador(crearMensaje(), socket());
    await manejador(
      crearMensaje({ key: { id: "MSG2", remoteJid: ID_GRUPO, fromMe: false, participant: REMITENTE } }),
      socket(),
    );
    expect(groupMetadata).toHaveBeenCalledTimes(1);
    expect(guardados).toHaveLength(2);
  });

  it("usa un nombre por defecto si fallan los metadatos del grupo", async () => {
    groupMetadata.mockRejectedValue(new Error("rate-overlimit"));
    await crearManejador()(crearMensaje(), socket());
    expect(guardados[0]?.nombreGrupo).toBe("grupo desconocido");
  });

  it("ignora un mensaje sin clave válida", async () => {
    await crearManejador()({} as WAMessage, socket());
    expect(extraer).not.toHaveBeenCalled();
  });

  it("lanza error al crear el manejador con dependencias inválidas", () => {
    expect(() =>
      crearManejadorGrupos({
        estaActivo: "no" as never,
        extraer: extraer as never,
        repositorio,
        descargarFoto: descargarFoto as never,
      }),
    ).toThrow("estaActivo");
  });
});
