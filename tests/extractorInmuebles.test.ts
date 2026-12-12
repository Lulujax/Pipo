import { Writable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { ClienteIa } from "../src/ia/clienteIa.js";
import {
  extraerInmueble,
  INSTRUCCION_SISTEMA_EXTRACTOR,
  LONGITUD_MINIMA_PUBLICACION,
} from "../src/ia/extractorInmuebles.js";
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

describe("extractorInmuebles", () => {
  it("extrae y valida un inmueble cuando la IA responde un JSON válido", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const completar = vi.fn<ClienteIa["completar"]>().mockResolvedValue(
      `<think>Analizando mensaje</think>\n\`\`\`json\n${JSON.stringify({
        esInmueble: true,
        inmueble: {
          tipo: "galpon",
          operacion: "venta",
          zona: "Zona Industrial Castillito, Valencia",
          metrajeM2: 3000,
          precio: 450000,
          moneda: "USD",
          habitaciones: null,
          banos: 2,
          telefonoContacto: "+58 412 1234567",
          descripcion: "Galpón amplio con portón de gandola",
        },
      })}\n\`\`\``,
    );
    const clienteFalso: ClienteIa = { completar };
    const textoPublicacion =
      "Vendo galpón de 3000 mts en Castillito Valencia $450.000 llamar 04121234567";

    const resultado = await extraerInmueble(textoPublicacion, clienteFalso, logger);

    expect(completar).toHaveBeenCalledTimes(1);
    expect(completar).toHaveBeenCalledWith(
      INSTRUCCION_SISTEMA_EXTRACTOR,
      textoPublicacion,
    );
    expect(resultado).toEqual({
      tipo: "galpon",
      operacion: "venta",
      zona: "Zona Industrial Castillito, Valencia",
      metrajeM2: 3000,
      precio: 450000,
      moneda: "USD",
      habitaciones: null,
      banos: 2,
      telefonoContacto: "+58 412 1234567",
      descripcion: "Galpón amplio con portón de gandola",
    });
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).toContain("inmueble extraído");
    expect(lineas[0]).not.toContain("04121234567");
  });

  it("devuelve null cuando la IA indica que el mensaje no es un inmueble", async () => {
    const { logger } = crearLoggerConCaptura();
    const clienteFalso: ClienteIa = {
      completar: vi.fn<ClienteIa["completar"]>().mockResolvedValue(
        JSON.stringify({ esInmueble: false, inmueble: null }),
      ),
    };

    const resultado = await extraerInmueble(
      "Buenos días colegas, feliz inicio de semana para todos en el grupo",
      clienteFalso,
      logger,
    );

    expect(resultado).toBeNull();
  });

  it("devuelve null sin llamar a la IA si el texto tiene menos de 15 caracteres o está vacío", async () => {
    const { logger } = crearLoggerConCaptura();
    const completar = vi.fn<ClienteIa["completar"]>();
    const clienteFalso: ClienteIa = { completar };

    const textoCorto = "a".repeat(LONGITUD_MINIMA_PUBLICACION - 1);
    expect(await extraerInmueble(textoCorto, clienteFalso, logger)).toBeNull();
    expect(await extraerInmueble("   ", clienteFalso, logger)).toBeNull();
    expect(await extraerInmueble("", clienteFalso, logger)).toBeNull();
    expect(completar).not.toHaveBeenCalled();
  });

  it("registra error y devuelve null si la IA falla o responde JSON inválido", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const clienteErrorIa: ClienteIa = {
      completar: vi.fn<ClienteIa["completar"]>().mockRejectedValue(
        new Error("Tiempo de espera agotado"),
      ),
    };
    const clienteJsonMalo: ClienteIa = {
      completar: vi.fn<ClienteIa["completar"]>().mockResolvedValue("no hay json aqui"),
    };
    const texto = "Alquilo apartamento en El Rosal con 3 habitaciones";

    expect(await extraerInmueble(texto, clienteErrorIa, logger)).toBeNull();
    expect(await extraerInmueble(texto, clienteJsonMalo, logger)).toBeNull();
    expect(lineas).toHaveLength(2);
    expect(lineas[0]).toContain("fallo al extraer inmueble");
    expect(lineas[0]).not.toContain(texto);
    expect(lineas[1]).toContain("fallo al extraer inmueble");
  });

  it("registra error y devuelve null si los datos del inmueble no cumplen el esquema de dominio", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const clienteFalso: ClienteIa = {
      completar: vi.fn<ClienteIa["completar"]>().mockResolvedValue(
        JSON.stringify({
          esInmueble: true,
          inmueble: {
            tipo: "galpon",
            operacion: "venta",
            zona: "Valencia",
            metrajeM2: -100,
            precio: 100000,
            moneda: "USD",
            habitaciones: null,
            banos: null,
            telefonoContacto: null,
            descripcion: "Metraje inválido",
          },
        }),
      ),
    };

    const resultado = await extraerInmueble(
      "Vendo galpón en Valencia excelente ubicación",
      clienteFalso,
      logger,
    );

    expect(resultado).toBeNull();
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).toContain("fallo al extraer inmueble");
  });

  it("lanza error ante precondiciones inválidas", async () => {
    const { logger } = crearLoggerConCaptura();
    const clienteFalso: ClienteIa = {
      completar: vi.fn<ClienteIa["completar"]>(),
    };

    await expect(
      extraerInmueble(123 as unknown as string, clienteFalso, logger),
    ).rejects.toThrowError(/cadena/);
    await expect(
      extraerInmueble("Texto suficientemente largo", null as unknown as ClienteIa, logger),
    ).rejects.toThrowError(/cliente/i);
  });
});
