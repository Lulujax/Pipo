import type { WAMessage } from "baileys";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { crearLector } from "../src/busqueda/lector.js";
import { pareceInmueble } from "../src/busqueda/pareceInmueble.js";
import { abrirBaseDatos } from "../src/datos/baseDatos.js";
import { crearRepositorioGrupos, type RepositorioGrupos } from "../src/datos/repositorioGrupos.js";
import { crearRepositorioMensajes, type RepositorioMensajes } from "../src/datos/repositorioMensajes.js";

function mensaje(id: string, texto: string, idGrupo = "1@g.us"): WAMessage {
  return {
    key: { id, remoteJid: idGrupo, fromMe: false, participant: "584121112233@s.whatsapp.net" },
    messageTimestamp: 1_700_000_000,
    message: { conversation: texto },
  } as unknown as WAMessage;
}

describe("lectura al consultar", () => {
  let grupos: RepositorioGrupos;
  let mensajes: RepositorioMensajes;

  beforeEach(() => {
    const baseDatos = abrirBaseDatos(":memory:");
    grupos = crearRepositorioGrupos(baseDatos);
    mensajes = crearRepositorioMensajes(baseDatos);
  });

  it("guarda solo mensajes de grupo con texto y sin duplicar", () => {
    grupos.activar(["1@g.us"]);
    const lista = [mensaje("A", "Vendo galpón"), mensaje("B", ""), mensaje("C", "Vendo casa", "5@s.whatsapp.net")];

    expect(mensajes.guardar(lista)).toBe(1);
    expect(mensajes.guardar(lista)).toBe(0);
    expect(mensajes.guardar([])).toBe(0);
    expect(() => mensajes.guardar(null as never)).toThrow("lista");
  });

  it("no guarda mensajes de grupos no activados y sí desde que se activan", () => {
    expect(mensajes.guardar([mensaje("A", "Vendo galpón", "2@g.us")])).toBe(0);

    grupos.activar(["2@g.us"]);

    expect(mensajes.guardar([mensaje("B", "Vendo galpón", "2@g.us")])).toBe(1);
    expect(mensajes.listarPendientes()).toHaveLength(1);
  });

  it("borra lo guardado de grupos que ya no están activados y conserva lo de los activos", () => {
    grupos.activar(["1@g.us", "2@g.us"]);
    mensajes.guardar([mensaje("A", "Vendo galpón", "1@g.us"), mensaje("B", "Vendo casa", "2@g.us")]);

    expect(mensajes.borrarDeGruposNoActivados()).toBe(0);

    grupos.desactivar(["2@g.us"]);

    expect(mensajes.borrarDeGruposNoActivados()).toBe(1);
    expect(mensajes.listarPendientes()).toHaveLength(1);
    expect(mensajes.borrarDeGruposNoActivados()).toBe(0);
  });

  it("lee al pedir y solo lo del tipo buscado", async () => {
    grupos.activar(["1@g.us"]);
    mensajes.guardar([mensaje("A", "Vendo galpón 300 m2"), mensaje("B", "Vendo casa"), mensaje("C", "Alquilo galpón", "2@g.us")]);
    const procesar = vi.fn(async (_mensaje: WAMessage) => {});
    const alEmpezar = vi.fn();
    const lector = crearLector({ repositorio: mensajes, procesar });
    expect(await lector("terreno", alEmpezar)).toEqual({ leidos: 0, sinLeer: 0 });
    expect(alEmpezar).not.toHaveBeenCalled();

    expect(await lector("galpon", alEmpezar)).toEqual({ leidos: 1, sinLeer: 0 });
    expect(procesar.mock.calls[0]?.[0].key.id).toBe("A");
    expect(alEmpezar).toHaveBeenCalledTimes(1);
    expect(mensajes.listarPendientes()).toHaveLength(1);
  });

  it("lee todo lo nuevo, no solo 30", async () => {
    grupos.activar(["1@g.us"]);
    mensajes.guardar(Array.from({ length: 35 }, (_, indice) => mensaje(`M${indice}`, "Vendo galpón")));

    expect(await crearLector({ repositorio: mensajes, procesar: async () => {} })(undefined, () => {})).toEqual({ leidos: 35, sinLeer: 0 });
  });

  it("si la lectura falla sigue y lo deja para la próxima consulta", async () => {
    grupos.activar(["1@g.us"]);
    mensajes.guardar([mensaje("A", "Vendo galpón")]);
    const procesar = vi.fn(async () => {
      throw new Error("429");
    });

    expect(await crearLector({ repositorio: mensajes, procesar })(undefined, () => {})).toEqual({ leidos: 0, sinLeer: 1 });
    expect(mensajes.listarPendientes()).toHaveLength(1);
  });

  it("al llegar al límite de la IA se detiene sin descartar mensajes", async () => {
    grupos.activar(["1@g.us"]);
    mensajes.guardar(Array.from({ length: 12 }, (_, indice) => mensaje(`M${indice}`, "Vendo galpón")));
    const procesar = vi.fn(async () => {
      throw Object.assign(new Error("límite"), { status: 429 });
    });
    const lector = crearLector({ repositorio: mensajes, procesar });

    for (let intento = 0; intento < 4; intento += 1) {
      expect(await lector(undefined, () => {})).toEqual({ leidos: 0, sinLeer: 12 });
    }
    expect(procesar).toHaveBeenCalledTimes(20);
    expect(mensajes.listarPendientes()).toHaveLength(12);
  });

  it("recupera el mensaje guardado con su remitente y texto", () => {
    grupos.activar(["1@g.us"]);
    mensajes.guardar([mensaje("A", "Vendo galpón")]);

    const [recuperado] = mensajes.listarPendientes();

    expect(recuperado?.key.participant).toBe("584121112233@s.whatsapp.net");
    expect(recuperado?.message?.conversation).toBe("Vendo galpón");
    expect(Number(recuperado?.messageTimestamp)).toBe(1_700_000_000);
  });

  it("reconoce textos de inmuebles", () => {
    expect(pareceInmueble("Galpon en La Quizanda 300mts")).toBe(true);
    expect(pareceInmueble("feliz cumpleaños")).toBe(false);
    expect(pareceInmueble("")).toBe(false);
    expect(() => pareceInmueble(null as never)).toThrow("cadena");
  });

  it("los fallos temporales de la IA (5xx, 408, corte de red) no gastan intentos ni descartan publicaciones", async () => {
    grupos.activar(["1@g.us"]);
    mensajes.guardar([mensaje("A", "Vendo galpón")]);
    const errores = [
      Object.assign(new Error("caído"), { status: 503 }),
      Object.assign(new Error("tardó"), { status: 408 }),
      Object.assign(new Error("Connection error."), { name: "APIConnectionError" }),
      Object.assign(new Error("reset"), { code: "ECONNRESET" }),
    ];

    for (const error of errores) {
      const lector = crearLector({ repositorio: mensajes, procesar: async () => { throw error; } });
      expect(await lector(undefined, () => {})).toEqual({ leidos: 0, sinLeer: 1 });
    }
    for (let intento = 0; intento < 5; intento += 1) {
      await crearLector({ repositorio: mensajes, procesar: async () => { throw Object.assign(new Error("x"), { status: 500 }); } })(undefined, () => {});
    }

    expect(mensajes.listarPendientes()).toHaveLength(1);
    expect(mensajes.contarPendientes()).toBe(1);
  });

  it("un error propio de la publicación sí gasta intentos y al tercero se descarta", async () => {
    grupos.activar(["1@g.us"]);
    mensajes.guardar([mensaje("A", "Vendo galpón")]);
    const lector = crearLector({ repositorio: mensajes, procesar: async () => { throw new Error("texto ilegible"); } });

    for (let intento = 0; intento < 3; intento += 1) {
      await lector(undefined, () => {});
    }

    expect(mensajes.contarPendientes()).toBe(0);
  });
});
