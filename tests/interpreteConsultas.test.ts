import { Writable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { crearFiltrosBusqueda, MAX_RESULTADOS, RESULTADOS_POR_DEFECTO } from "../src/dominio/filtros.js";
import type { ClienteIa } from "../src/ia/clienteIa.js";
import { describirFiltros, empiezaConSaludo, interpretarConsulta } from "../src/ia/interpreteConsultas.js";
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

  it("con contexto de búsqueda entiende 'envíame solo 1 más' y le manda el resumen a la IA", async () => {
    const { logger } = crearLoggerConCaptura();
    const completar = vi.fn<ClienteIa["completar"]>().mockResolvedValue(
      JSON.stringify({ continuar: true, cantidad: 1, esBusqueda: true }),
    );
    const contexto = { descripcion: "galpon, en venta", mostrados: 3, total: 7 };

    const resultado = await interpretarConsulta("enviame solo 1 mas porfavor", { completar }, logger, contexto);

    expect(resultado).toEqual({ tipo: "mas", cantidad: 1 });
    expect(completar.mock.calls[0]?.[0]).toContain("ya se le mostraron 3 de 7 resultados");
    expect(completar.mock.calls[0]?.[0]).toContain("galpon, en venta");
  });

  it("sin contexto ignora continuar y con contexto detecta comentarios sobre la búsqueda", async () => {
    const { logger } = crearLoggerConCaptura();
    const sinContexto: ClienteIa = {
      completar: vi.fn<ClienteIa["completar"]>().mockResolvedValue(JSON.stringify({ continuar: true, esBusqueda: true })),
    };
    expect(await interpretarConsulta("más por favor", sinContexto, logger)).toEqual({ tipo: "vaga" });

    const comentario: ClienteIa = {
      completar: vi.fn<ClienteIa["completar"]>().mockResolvedValue(JSON.stringify({ comentario: true, esBusqueda: true })),
    };
    const contexto = { descripcion: "casa", mostrados: 2, total: 5 };
    expect(await interpretarConsulta("me dijiste 3 y enviaste 2", comentario, logger, contexto)).toEqual({ tipo: "comentario" });
  });

  it("describe los filtros de la búsqueda en una frase corta", () => {
    expect(describirFiltros(crearFiltrosBusqueda({ tipo: "galpon", operacion: "venta", zona: "Valencia", metrajeMinimo: 300 }))).toBe(
      "galpon, en venta, zona Valencia, mínimo 300 m²",
    );
    expect(describirFiltros(crearFiltrosBusqueda({ zona: "Naguanagua" }))).toBe("inmueble, zona Naguanagua");
  });

  it("manda las reglas del negocio y el historial a la IA y devuelve su respuesta a un reclamo", async () => {
    const { logger } = crearLoggerConCaptura();
    const completar = vi.fn<ClienteIa["completar"]>().mockResolvedValue(
      JSON.stringify({ esBusqueda: true, respuesta: "Te mostré 3 de los 7 que encontré. Escribe más para ver los siguientes." }),
    );
    const contexto = {
      descripcion: "galpon",
      mostrados: 3,
      total: 7,
      historial: [
        { rol: "agente" as const, texto: "busca 3 galpones" },
        { rol: "pipo" as const, texto: "Busqué (galpon), encontré 7 y envié los primeros 3." },
      ],
    };

    const resultado = await interpretarConsulta("pero me dijiste 3 y me enviaste 2", { completar }, logger, contexto);

    expect(resultado).toEqual({
      tipo: "responder",
      texto: "Te mostré 3 de los 7 que encontré. Escribe más para ver los siguientes.",
    });
    const instruccion = completar.mock.calls[0]?.[0] ?? "";
    expect(instruccion).toContain("Reglas del negocio");
    expect(instruccion).toContain("Agente: busca 3 galpones");
    expect(instruccion).toContain("Pipo: Busqué (galpon), encontré 7");
  });

  it("ignora la respuesta de la IA si no hay contexto o si en realidad pide más", async () => {
    const { logger } = crearLoggerConCaptura();
    const conRespuesta = (extra: object): ClienteIa => ({
      completar: vi.fn<ClienteIa["completar"]>().mockResolvedValue(JSON.stringify({ esBusqueda: true, respuesta: "hola", ...extra })),
    });

    expect(await interpretarConsulta("algo", conRespuesta({}), logger)).toEqual({ tipo: "vaga" });
    expect(
      await interpretarConsulta("dame otros dos", conRespuesta({ continuar: true, cantidad: 2 }), logger, {
        descripcion: "casa",
        mostrados: 1,
        total: 4,
      }),
    ).toEqual({ tipo: "mas", cantidad: 2 });
  });
});
