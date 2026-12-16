import { beforeEach, describe, expect, it } from "vitest";
import { abrirBaseDatos } from "../src/datos/baseDatos.js";
import { crearRepositorioGrupos, type RepositorioGrupos } from "../src/datos/repositorioGrupos.js";
import { crearProcesadorComandos, interpretarComando, type ProcesadorComandos } from "../src/whatsapp/comandosGrupos.js";

describe("comandos de grupos", () => {
  let repositorio: RepositorioGrupos;
  let procesar: ProcesadorComandos;

  beforeEach(() => {
    repositorio = crearRepositorioGrupos(abrirBaseDatos(":memory:"));
    procesar = crearProcesadorComandos({
      repositorio,
      obtenerGrupos: async () => [
        { id: "2@g.us", nombre: "Locales" },
        { id: "1@g.us", nombre: "Galpones" },
      ],
    });
  });

  it("lista ordenado, activa por número y marca los activos", async () => {
    expect(await procesar("Grupos")).toContain("1. Galpones\n2. Locales");
    expect(await procesar("revisar 1")).toContain("buscar: 1 grupo");
    expect(repositorio.estaActivo("1@g.us")).toBe(true);
    expect(await procesar("grupos")).toContain("1. ✅ Galpones");
  });

  it("activa y quita todos", async () => {
    await procesar("revisar todos");
    expect(repositorio.listarActivos()).toHaveLength(2);
    expect(await procesar("quitar todos")).toContain("buscar: 0 grupo");
  });

  it("avisa cuando el número no existe", async () => {
    expect(await procesar("revisar 9")).toContain("No encontré esos números");
    expect(repositorio.listarActivos()).toHaveLength(0);
  });

  it("no confunde una consulta con un comando", async () => {
    expect(interpretarComando("busco un galpón")).toBeNull();
    expect(interpretarComando("quitar")).toBeNull();
    expect(await procesar("necesito 3 grupos de locales")).toBeNull();
  });

  it("sin conexión con los grupos lo explica en vez de fallar", async () => {
    const sinConexion = crearProcesadorComandos({
      repositorio,
      obtenerGrupos: async () => {
        throw new Error("No hay conexión");
      },
    });

    expect(await sinConexion("grupos")).toContain("no tengo conexión con tus grupos");
  });

  it("rechaza ids que no son de grupo", () => {
    expect(() => repositorio.activar(["584121234567"])).toThrow("inválidos");
  });

  it("responde el estado con lo que informa la conexión y avisa si no puede leerlo", async () => {
    expect(await procesar("estado")).toBe("No puedo leer mi estado en este momento.");
    expect(interpretarComando("  ESTADO ")).toEqual({ tipo: "estado" });

    const conEstado = crearProcesadorComandos({
      repositorio,
      obtenerGrupos: async () => [],
      obtenerEstado: () => "Estado: conectado a WhatsApp.",
    });
    expect(await conEstado("estado")).toBe("Estado: conectado a WhatsApp.");
    expect(await conEstado("ayuda")).toContain("*estado*");
  });
});
