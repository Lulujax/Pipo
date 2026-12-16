import { describe, expect, it } from "vitest";
import {
  leerEntorno,
  MAX_MENSAJES_POR_MINUTO_POR_DEFECTO,
  MODELO_IA_POR_DEFECTO,
  MS_DENTRO_DEL_GRUPO_POR_DEFECTO,
  MS_ENTRE_MENSAJES_POR_DEFECTO,
  URL_IA_POR_DEFECTO,
} from "../src/config/entorno.js";

const VARIABLES_MINIMAS = {
  IA_API_KEY: "sk-prueba-123",
  NUMERO_AGENTE: "584121234567",
};

describe("leerEntorno", () => {
  it("carga la configuración válida con valores por defecto", () => {
    const entorno = leerEntorno(VARIABLES_MINIMAS);

    expect(entorno).toEqual({
      LOG_LEVEL: "info",
      IA_BASE_URL: URL_IA_POR_DEFECTO,
      IA_API_KEY: "sk-prueba-123",
      IA_MODELO: MODELO_IA_POR_DEFECTO,
      NUMERO_AGENTE: "584121234567",
      ACCESO_PIPO: "solo-agente",
      DIAS_MAXIMOS_PUBLICACION: 90,
      ENVIO_MS_ENTRE_MENSAJES: MS_ENTRE_MENSAJES_POR_DEFECTO,
      ENVIO_MS_DENTRO_DEL_GRUPO: MS_DENTRO_DEL_GRUPO_POR_DEFECTO,
      ENVIO_MAX_POR_MINUTO: MAX_MENSAJES_POR_MINUTO_POR_DEFECTO,
    });
  });

  it("parsea la lista de grupos permitidos separada por comas y valores explícitos", () => {
    const entorno = leerEntorno({
      ...VARIABLES_MINIMAS,
      LOG_LEVEL: "debug",
      IA_BASE_URL: "https://integrate.api.nvidia.com/v1",
      IA_MODELO: "modelo-personalizado",
      ENVIO_MS_ENTRE_MENSAJES: "4500",
      ENVIO_MAX_POR_MINUTO: "15",
    });

    expect(entorno.LOG_LEVEL).toBe("debug");
    expect(entorno.IA_BASE_URL).toBe("https://integrate.api.nvidia.com/v1");
    expect(entorno.IA_MODELO).toBe("modelo-personalizado");
    expect(entorno.ENVIO_MS_ENTRE_MENSAJES).toBe(4500);
    expect(entorno.ENVIO_MAX_POR_MINUTO).toBe(15);
  });

  it("solo permite dejar NUMERO_AGENTE vacío cuando el acceso es abierto", () => {
    const entorno = leerEntorno({ ...VARIABLES_MINIMAS, NUMERO_AGENTE: "   ", ACCESO_PIPO: "abierto" });

    expect(entorno.NUMERO_AGENTE).toBeNull();
    expect(() => leerEntorno({ ...VARIABLES_MINIMAS, NUMERO_AGENTE: "" })).toThrowError(/NUMERO_AGENTE/);
    expect(() => leerEntorno({ ...VARIABLES_MINIMAS, ACCESO_PIPO: "todos" })).toThrowError(/ACCESO_PIPO/);
    expect(() => leerEntorno({ ...VARIABLES_MINIMAS, DIAS_MAXIMOS_PUBLICACION: "0" })).toThrowError(/DIAS_MAXIMOS/);
  });

  it("lanza error si falta IA_API_KEY o está vacía", () => {
    expect(() => leerEntorno({ NUMERO_AGENTE: "584121234567" })).toThrowError(
      /IA_API_KEY/,
    );
    expect(() =>
      leerEntorno({ ...VARIABLES_MINIMAS, IA_API_KEY: "   " }),
    ).toThrowError(/IA_API_KEY/);
  });

  it("lanza error si NUMERO_AGENTE contiene caracteres no numéricos", () => {
    expect(() =>
      leerEntorno({ ...VARIABLES_MINIMAS, NUMERO_AGENTE: "+584121234567" }),
    ).toThrowError(/NUMERO_AGENTE/);
    expect(() =>
      leerEntorno({ ...VARIABLES_MINIMAS, NUMERO_AGENTE: "abc" }),
    ).toThrowError(/NUMERO_AGENTE/);
  });

  it("lanza error si LOG_LEVEL o IA_BASE_URL son inválidos", () => {
    expect(() =>
      leerEntorno({ ...VARIABLES_MINIMAS, LOG_LEVEL: "verbose" }),
    ).toThrowError(/LOG_LEVEL/);
    expect(() =>
      leerEntorno({ ...VARIABLES_MINIMAS, IA_BASE_URL: "no-es-url" }),
    ).toThrowError(/IA_BASE_URL/);
  });

  it("lanza error si los valores numéricos de envío son cero, negativos o no enteros", () => {
    expect(() =>
      leerEntorno({ ...VARIABLES_MINIMAS, ENVIO_MS_ENTRE_MENSAJES: "0" }),
    ).toThrowError(/ENVIO_MS_ENTRE_MENSAJES/);
    expect(() =>
      leerEntorno({ ...VARIABLES_MINIMAS, ENVIO_MAX_POR_MINUTO: "-5" }),
    ).toThrowError(/ENVIO_MAX_POR_MINUTO/);
    expect(() =>
      leerEntorno({ ...VARIABLES_MINIMAS, ENVIO_MAX_POR_MINUTO: "2.5" }),
    ).toThrowError(/ENVIO_MAX_POR_MINUTO/);
  });

  it("acepta cero como espera dentro del grupo pero rechaza negativos y decimales", () => {
    expect(leerEntorno({ ...VARIABLES_MINIMAS, ENVIO_MS_DENTRO_DEL_GRUPO: "0" }).ENVIO_MS_DENTRO_DEL_GRUPO).toBe(0);
    expect(leerEntorno({ ...VARIABLES_MINIMAS, ENVIO_MS_DENTRO_DEL_GRUPO: "500" }).ENVIO_MS_DENTRO_DEL_GRUPO).toBe(500);
    expect(() => leerEntorno({ ...VARIABLES_MINIMAS, ENVIO_MS_DENTRO_DEL_GRUPO: "-1" })).toThrowError(/ENVIO_MS_DENTRO_DEL_GRUPO/);
    expect(() => leerEntorno({ ...VARIABLES_MINIMAS, ENVIO_MS_DENTRO_DEL_GRUPO: "1.5" })).toThrowError(/ENVIO_MS_DENTRO_DEL_GRUPO/);
  });
});
