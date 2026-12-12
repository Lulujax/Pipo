import { Writable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { MAX_RESULTADOS, RESULTADOS_POR_DEFECTO } from "../src/dominio/filtros.js";
import type { ClienteIa } from "../src/ia/clienteIa.js";
import { empiezaConSaludo, interpretarConsulta } from "../src/ia/interpreteConsultas.js";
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

describe("interpreteConsultas", () => {
  it("reconoce más, ver más y siguientes sin acentos ni signos y sin llamar a la IA", async () => {
    const { logger } = crearLoggerConCaptura();
    const completar = vi.fn<ClienteIa["completar"]>();
    const clienteFalso: ClienteIa = { completar };

    expect(await interpretarConsulta("más", clienteFalso, logger)).toEqual({ tipo: "mas" });
    expect(await interpretarConsulta("  ¡VER MÁS! ", clienteFalso, logger)).toEqual({
      tipo: "mas",
    });
    expect(await interpretarConsulta("siguientes...", clienteFalso, logger)).toEqual({
      tipo: "mas",
    });
    expect(completar).not.toHaveBeenCalled();
  });

  it("reconoce pedir la búsqueda de nuevo, con o sin cortesía, sin llamar a la IA", async () => {
    const { logger } = crearLoggerConCaptura();
    const completar = vi.fn<ClienteIa["completar"]>();
    const clienteFalso: ClienteIa = { completar };

    for (const frase of ["busca de nuevo porfavor", "Pipo, busca de nuevo", "¡Otra vez!", "repite la búsqueda por favor"]) {
      expect(await interpretarConsulta(frase, clienteFalso, logger)).toEqual({ tipo: "repetir" });
    }
    expect(completar).not.toHaveBeenCalled();
  });

  it("responde saludos y gracias sin llamar a la IA, aunque lleven el nombre del bot", async () => {
    const { logger } = crearLoggerConCaptura();
    const completar = vi.fn<ClienteIa["completar"]>();
    const cliente: ClienteIa = { completar };

    expect(await interpretarConsulta("Hola Pipo", cliente, logger)).toEqual({ tipo: "saludo" });
    expect(await interpretarConsulta("¡Buenos días!", cliente, logger)).toEqual({ tipo: "saludo" });
    expect(await interpretarConsulta("Muchas gracias Pipo", cliente, logger)).toEqual({ tipo: "gracias" });
    expect(completar).not.toHaveBeenCalled();
  });

  it("detecta un tema que no es buscar inmuebles", async () => {
    const { logger } = crearLoggerConCaptura();
    const cliente: ClienteIa = {
      completar: vi.fn<ClienteIa["completar"]>().mockResolvedValue(JSON.stringify({ esBusqueda: false })),
    };

    expect(await interpretarConsulta("cuéntame un chiste", cliente, logger)).toEqual({ tipo: "otro" });
  });

  it("si la IA responde operación desconocida, no filtra por operación", async () => {
    const { logger } = crearLoggerConCaptura();
    const cliente: ClienteIa = {
      completar: vi.fn<ClienteIa["completar"]>().mockResolvedValue(
        JSON.stringify({ esBusqueda: true, tipo: "galpon", operacion: "desconocida", cantidad: 2 }),
      ),
    };

    const resultado = await interpretarConsulta("pipo buscame 2 galpones", cliente, logger);

    expect(resultado.tipo).toBe("busqueda");
    if (resultado.tipo === "busqueda") {
      expect(resultado.filtros.operacion).toBeUndefined();
      expect(resultado.filtros.tipo).toBe("galpon");
    }
  });

  it("reconoce cuando una solicitud empieza con saludo", () => {
    expect(empiezaConSaludo("Hola pipo buscame 2 galpones")).toBe(true);
    expect(empiezaConSaludo("buscame 2 galpones")).toBe(false);
    expect(empiezaConSaludo("holanda en venta")).toBe(false);
    expect(() => empiezaConSaludo(null as never)).toThrow("cadena");
  });

  it("interpreta una consulta válida y recorta cantidad al máximo permitido", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const completar = vi.fn<ClienteIa["completar"]>().mockResolvedValue(
      JSON.stringify({
        tipo: "galpon",
        operacion: "venta",
        zona: "Valencia",
        metrajeM2: 3000,
        precioMaximo: 500000,
        cantidad: 20,
      }),
    );
    const clienteFalso: ClienteIa = { completar };

    const resultado = await interpretarConsulta(
      "Mándame 20 galpones en venta en Valencia de 3000 m2 hasta 500000",
      clienteFalso,
      logger,
    );

    expect(completar).toHaveBeenCalledTimes(1);
    expect(resultado).toEqual({
      tipo: "busqueda",
      filtros: {
        tipo: "galpon",
        operacion: "venta",
        zona: "Valencia",
        metrajeM2: 3000,
        precioMaximo: 500000,
        cantidad: MAX_RESULTADOS,
      },
    });
    expect(lineas[0]).toContain("consulta interpretada");
    expect(lineas[0]).not.toContain("Mándame 20 galpones");
  });

  it("maneja campos opcionales en null aplicando la cantidad por defecto", async () => {
    const { logger } = crearLoggerConCaptura();
    const clienteFalso: ClienteIa = {
      completar: vi.fn<ClienteIa["completar"]>().mockResolvedValue(
        JSON.stringify({
          tipo: "apartamento",
          operacion: null,
          zona: null,
          metrajeM2: null,
          precioMaximo: null,
          cantidad: null,
        }),
      ),
    };

    const resultado = await interpretarConsulta(
      "Busco un apartamento",
      clienteFalso,
      logger,
    );

    expect(resultado).toEqual({
      tipo: "busqueda",
      filtros: {
        tipo: "apartamento",
        cantidad: RESULTADOS_POR_DEFECTO,
      },
    });
  });

  it("devuelve vaga cuando no hay tipo ni zona ni metraje", async () => {
    const { logger } = crearLoggerConCaptura();
    const clienteFalso: ClienteIa = {
      completar: vi.fn<ClienteIa["completar"]>().mockResolvedValue(
        JSON.stringify({
          tipo: null,
          operacion: "alquiler",
          zona: "   ",
          metrajeM2: null,
          precioMaximo: 1000,
          cantidad: 3,
        }),
      ),
    };

    const resultado = await interpretarConsulta(
      "Busco algo en alquiler hasta 1000",
      clienteFalso,
      logger,
    );

    expect(resultado).toEqual({ tipo: "vaga" });
  });

  it("registra error y relanza cuando la IA falla o responde JSON inválido", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const clienteFalla: ClienteIa = {
      completar: vi.fn<ClienteIa["completar"]>().mockRejectedValue(
        new Error("Error de red"),
      ),
    };
    const clienteMalo: ClienteIa = {
      completar: vi.fn<ClienteIa["completar"]>().mockResolvedValue("texto sin json"),
    };

    await expect(
      interpretarConsulta("Necesito local en Chacao", clienteFalla, logger),
    ).rejects.toThrowError(/Error de red/);
    await expect(
      interpretarConsulta("Necesito local en Chacao", clienteMalo, logger),
    ).rejects.toThrowError(/JSON/);

    expect(lineas).toHaveLength(2);
    expect(lineas[0]).toContain("fallo al interpretar consulta");
    expect(lineas[0]).not.toContain("Necesito local en Chacao");
  });

  it("lanza error ante texto vacío, no cadena o clienteIa inválido", async () => {
    const { logger } = crearLoggerConCaptura();
    const clienteFalso: ClienteIa = {
      completar: vi.fn<ClienteIa["completar"]>(),
    };

    await expect(interpretarConsulta("", clienteFalso, logger)).rejects.toThrowError(/vacía/);
    await expect(interpretarConsulta("   ", clienteFalso, logger)).rejects.toThrowError(/vacía/);
    await expect(
      interpretarConsulta(null as unknown as string, clienteFalso, logger),
    ).rejects.toThrowError(/cadena/);
    await expect(
      interpretarConsulta("Busco casa", undefined as unknown as ClienteIa, logger),
    ).rejects.toThrowError(/cliente/i);
  });
});
