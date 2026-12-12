import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import {
  crearClienteIaOpenAi,
  TEMPERATURA_IA,
  type ClienteCompletadoCompatible,
} from "../src/ia/clienteIa.js";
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

describe("crearClienteIaOpenAi", () => {
  it("envía temperatura 0, registra modelo y duración y nunca expone la clave en logs", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    let parametrosRecibidos: unknown;
    const clienteFalso: ClienteCompletadoCompatible = {
      chat: {
        completions: {
          async create(parametros) {
            parametrosRecibidos = parametros;
            return {
              choices: [{ message: { content: "{\"ok\":true}" } }],
            };
          },
        },
      },
    };

    const cliente = crearClienteIaOpenAi(
      {
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: "sk-clave-secreta-super-privada",
        modelo: "nvidia/nemotron-3.5-lightning:free",
      },
      { logger, clienteOpenAi: clienteFalso },
    );

    const respuesta = await cliente.completar(
      "Instrucción de prueba",
      "Mensaje de prueba",
    );

    expect(respuesta).toBe("{\"ok\":true}");
    expect(parametrosRecibidos).toEqual({
      model: "nvidia/nemotron-3.5-lightning:free",
      temperature: TEMPERATURA_IA,
      messages: [
        { role: "system", content: "Instrucción de prueba" },
        { role: "user", content: "Mensaje de prueba" },
      ],
    });
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).toContain("nvidia/nemotron-3.5-lightning:free");
    expect(lineas[0]).toContain("duracionMs");
    expect(lineas[0]).not.toContain("sk-clave-secreta-super-privada");
    expect(lineas[0]).not.toContain("Mensaje de prueba");
  });

  it("lanza error y registra fallo si la IA devuelve contenido vacío", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const clienteFalso: ClienteCompletadoCompatible = {
      chat: {
        completions: {
          async create() {
            return { choices: [{ message: { content: "   " } }] };
          },
        },
      },
    };

    const cliente = crearClienteIaOpenAi(
      {
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: "sk-secreta",
        modelo: "modelo-prueba",
      },
      { logger, clienteOpenAi: clienteFalso },
    );

    await expect(
      cliente.completar("Sistema", "Usuario"),
    ).rejects.toThrowError(/vacía/);
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).not.toContain("sk-secreta");
  });

  it("lanza error si la configuración o los parámetros de entrada son inválidos", async () => {
    expect(() =>
      crearClienteIaOpenAi({
        baseUrl: "url-invalida",
        apiKey: "sk-123",
        modelo: "modelo",
      }),
    ).toThrowError(/baseUrl/);

    expect(() =>
      crearClienteIaOpenAi({
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: "",
        modelo: "modelo",
      }),
    ).toThrowError(/apiKey/);

    const { logger } = crearLoggerConCaptura();
    const cliente = crearClienteIaOpenAi(
      {
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: "sk-123",
        modelo: "modelo",
      },
      { logger },
    );

    await expect(cliente.completar("", "hola")).rejects.toThrowError(/sistema/);
    await expect(cliente.completar("sistema", "")).rejects.toThrowError(/usuario/);
  });
});
