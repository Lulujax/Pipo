import { Writable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  crearColaEnvio,
  VENTANA_MINUTO_MS,
  type EnvioMensaje,
} from "../src/envio/colaEnvio.js";
import { crearLogger } from "../src/logs/logger.js";

function crearLoggerConCaptura() {
  const lineas: string[] = [];
  const destino = new Writable({
    write(trozo, _codificacion, continuar) {
      lineas.push(String(trozo));
      continuar();
    },
  });
  return {
    logger: crearLogger("info", destino),
    lineas,
  };
}

describe("colaEnvio", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("envía mensajes de uno en uno respetando msEntreMensajes y enmascara datos en logs", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T12:00:00.000Z"));

    const { logger, lineas } = crearLoggerConCaptura();
    const marcasTiempo: number[] = [];
    const textosRecibidos: string[] = [];
    const enviar = vi.fn(async (envio: EnvioMensaje) => {
      marcasTiempo.push(Date.now());
      textosRecibidos.push(envio.texto);
    });

    const cola = crearColaEnvio({
      enviar,
      msEntreMensajes: 3000,
      maxPorMinuto: 20,
      logger,
    });

    const p1 = cola.encolar({
      chat: "584121234567@s.whatsapp.net",
      texto: "Primer inmueble secreto",
      rutaImagen: "data/fotos/1.jpg",
    });
    const p2 = cola.encolar({
      chat: "584121234567@s.whatsapp.net",
      texto: "Segundo inmueble secreto",
    });
    const p3 = cola.encolar({
      chat: "584121234567@s.whatsapp.net",
      texto: "Tercer inmueble secreto",
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(enviar).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2999);
    expect(enviar).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(enviar).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(3000);
    expect(enviar).toHaveBeenCalledTimes(3);

    await Promise.all([p1, p2, p3]);

    expect(textosRecibidos).toEqual([
      "Primer inmueble secreto",
      "Segundo inmueble secreto",
      "Tercer inmueble secreto",
    ]);
    expect(marcasTiempo[1]! - marcasTiempo[0]!).toBe(3000);
    expect(marcasTiempo[2]! - marcasTiempo[1]!).toBe(3000);
    expect(lineas).toHaveLength(3);
    expect(lineas[0]).toContain("58412*****67@s.whatsapp.net");
    expect(lineas[0]).not.toContain("584121234567");
    expect(lineas[0]).not.toContain("Primer inmueble secreto");
  });

  it("nunca supera maxPorMinuto dentro de una ventana deslizante de 60 segundos", async () => {
    vi.useFakeTimers();
    const inicio = 1_700_000_000_000;
    vi.setSystemTime(inicio);

    const { logger } = crearLoggerConCaptura();
    const marcasTiempo: number[] = [];
    const enviar = vi.fn(async () => {
      marcasTiempo.push(Date.now());
    });

    const cola = crearColaEnvio({
      enviar,
      msEntreMensajes: 1000,
      maxPorMinuto: 2,
      logger,
    });

    const promesas = [
      cola.encolar({ chat: "chat-a", texto: "Mensaje 1" }),
      cola.encolar({ chat: "chat-a", texto: "Mensaje 2" }),
      cola.encolar({ chat: "chat-a", texto: "Mensaje 3" }),
      cola.encolar({ chat: "chat-a", texto: "Mensaje 4" }),
    ];

    await vi.advanceTimersByTimeAsync(1000);
    expect(enviar).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(VENTANA_MINUTO_MS - 1001);
    expect(enviar).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(enviar).toHaveBeenCalledTimes(3);

    await vi.advanceTimersByTimeAsync(1000);
    expect(enviar).toHaveBeenCalledTimes(4);

    await Promise.all(promesas);

    expect(marcasTiempo).toEqual([
      inicio,
      inicio + 1000,
      inicio + VENTANA_MINUTO_MS,
      inicio + VENTANA_MINUTO_MS + 1000,
    ]);
  });

  it("registra error, rechaza la promesa fallida y continúa con los siguientes envíos", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T12:00:00.000Z"));

    const { logger, lineas } = crearLoggerConCaptura();
    const enviar = vi
      .fn<(envio: EnvioMensaje) => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Socket desconectado"))
      .mockResolvedValueOnce(undefined);

    const cola = crearColaEnvio({
      enviar,
      msEntreMensajes: 0,
      maxPorMinuto: 10,
      logger,
    });

    const primero = cola.encolar({ chat: "584121234567@s.whatsapp.net", texto: "Uno" });
    const segundo = cola.encolar({ chat: "584121234567@s.whatsapp.net", texto: "Dos" });
    const tercero = cola.encolar({ chat: "584121234567@s.whatsapp.net", texto: "Tres" });

    const segundoEsperado = expect(segundo).rejects.toThrowError("Socket desconectado");
    await vi.runAllTimersAsync();

    await expect(primero).resolves.toBeUndefined();
    await segundoEsperado;
    await expect(tercero).resolves.toBeUndefined();
    expect(enviar).toHaveBeenCalledTimes(3);
    expect(lineas.some((linea) => linea.includes("fallo al enviar mensaje"))).toBe(true);
  });

  it("valida opciones de creación y rechaza envíos inválidos", async () => {
    expect(() =>
      crearColaEnvio({
        enviar: null as unknown as (envio: EnvioMensaje) => Promise<void>,
        msEntreMensajes: 1000,
        maxPorMinuto: 10,
      }),
    ).toThrowError(/función de envío/);

    expect(() =>
      crearColaEnvio({
        enviar: async () => {},
        msEntreMensajes: -1,
        maxPorMinuto: 10,
      }),
    ).toThrowError(/msEntreMensajes/);

    expect(() =>
      crearColaEnvio({
        enviar: async () => {},
        msEntreMensajes: 1000,
        maxPorMinuto: 0,
      }),
    ).toThrowError(/maxPorMinuto/);

    const { logger } = crearLoggerConCaptura();
    const cola = crearColaEnvio({
      enviar: async () => {},
      msEntreMensajes: 1000,
      maxPorMinuto: 10,
      logger,
    });

    await expect(cola.encolar({ chat: "", texto: "Hola" })).rejects.toThrowError(/chat/);
    await expect(cola.encolar({ chat: "chat", texto: "   " })).rejects.toThrowError(/texto/);
  });

  it("envía un grupo seguido y espera entre grupos", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T12:00:00.000Z"));
    const textos: string[] = [];
    const cola = crearColaEnvio({
      enviar: async (envio) => {
        textos.push(envio.texto);
      },
      msEntreMensajes: 3000,
      maxPorMinuto: 20,
      logger: crearLoggerConCaptura().logger,
    });
    const chat = "584121234567@s.whatsapp.net";

    const primero = cola.encolarGrupo([{ chat, texto: "A1" }, { chat, texto: "A2" }, { chat, texto: "A3" }]);
    const segundo = cola.encolarGrupo([{ chat, texto: "B1" }]);

    await vi.advanceTimersByTimeAsync(0);
    expect(textos).toEqual(["A1", "A2", "A3"]);

    await vi.advanceTimersByTimeAsync(3000);
    expect(textos).toEqual(["A1", "A2", "A3", "B1"]);
    await Promise.all([primero, segundo]);
  });

  it("cuenta la espera desde que terminó el grupo anterior, aunque haya tardado en enviarse", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T12:00:00.000Z"));
    const marcas: Array<[string, number]> = [];
    const cola = crearColaEnvio({
      enviar: async (envio) => {
        await new Promise((resolver) => setTimeout(resolver, 5000));
        marcas.push([envio.texto, Date.now()]);
      },
      msEntreMensajes: 3000,
      maxPorMinuto: 20,
      logger: crearLoggerConCaptura().logger,
    });
    const chat = "584121234567@s.whatsapp.net";

    const primero = cola.encolarGrupo([{ chat, texto: "A" }]);
    const segundo = cola.encolarGrupo([{ chat, texto: "B" }]);
    await vi.advanceTimersByTimeAsync(20_000);
    await Promise.all([primero, segundo]);

    const inicio = Date.parse("2026-12-02T12:00:00.000Z");
    expect(marcas).toEqual([
      ["A", inicio + 5000],
      ["B", inicio + 5000 + 3000 + 5000],
    ]);
  });

  it("deja el tiempo configurado entre los mensajes de un mismo grupo", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T12:00:00.000Z"));
    const marcas: Array<[string, number]> = [];
    const cola = crearColaEnvio({
      enviar: async (envio) => {
        marcas.push([envio.texto, Date.now()]);
      },
      msEntreMensajes: 7000,
      msDentroDelGrupo: 1000,
      maxPorMinuto: 20,
      logger: crearLoggerConCaptura().logger,
    });
    const chat = "584121234567@s.whatsapp.net";

    const primero = cola.encolarGrupo([{ chat, texto: "A1" }, { chat, texto: "A2" }, { chat, texto: "A3" }]);
    const segundo = cola.encolarGrupo([{ chat, texto: "B1" }]);
    await vi.advanceTimersByTimeAsync(20_000);
    await Promise.all([primero, segundo]);

    const inicio = Date.parse("2026-12-02T12:00:00.000Z");
    expect(marcas).toEqual([
      ["A1", inicio],
      ["A2", inicio + 1000],
      ["A3", inicio + 2000],
      ["B1", inicio + 2000 + 7000],
    ]);
  });

  it("rechaza un tiempo dentro del grupo negativo", () => {
    expect(() =>
      crearColaEnvio({ enviar: async () => {}, msEntreMensajes: 1000, msDentroDelGrupo: -1, maxPorMinuto: 5 }),
    ).toThrow("msDentroDelGrupo");
  });

  it("rechaza un grupo vacío y sigue enviando si falla un mensaje del grupo", async () => {
    const textos: string[] = [];
    const cola = crearColaEnvio({
      enviar: async (envio) => {
        if (envio.texto === "falla") {
          throw new Error("sin conexión");
        }
        textos.push(envio.texto);
      },
      msEntreMensajes: 0,
      maxPorMinuto: 20,
      logger: crearLoggerConCaptura().logger,
    });
    const chat = "584121234567@s.whatsapp.net";

    await expect(cola.encolarGrupo([])).rejects.toThrow("al menos un mensaje");
    await expect(cola.encolarGrupo([{ chat, texto: "falla" }, { chat, texto: "sigue" }])).rejects.toThrow("sin conexión");
    expect(textos).toEqual(["sigue"]);
  });
});
