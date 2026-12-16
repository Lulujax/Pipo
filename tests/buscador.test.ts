import { Writable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import {
  buscarInmuebles,
  paginar,
  UMBRAL_ADVERTENCIA_COINCIDENCIAS,
} from "../src/busqueda/buscador.js";
import type {
  InmuebleGuardado,
  RepositorioInmuebles,
} from "../src/datos/repositorioInmuebles.js";
import { MAX_RESULTADOS } from "../src/dominio/filtros.js";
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

function crearInmuebleGuardado(
  id: number,
  sobreescritura: Partial<InmuebleGuardado> = {},
): InmuebleGuardado {
  return {
    id,
    tipo: "galpon",
    operacion: "venta",
    zona: "Valencia",
    metrajeM2: 3000,
    precio: 400000,
    moneda: "USD",
    habitaciones: null,
    banos: 2,
    telefonoContacto: "584121234567",
    descripcion: "Galpón en zona industrial",
    idMensaje: `msg-${id}`,
    idGrupo: "grupo@g.us",
    nombreGrupo: "Grupo Inmuebles",
    contactoRemitente: "584121234567",
    rutaFoto: null,
    publicadoEn: "2026-12-01T12:00:00.000Z",
    ...sobreescritura,
  };
}

describe("buscador", () => {
  it("ordena por puntos descendente y desempata por fecha más reciente descartando los nulos", () => {
    const { logger } = crearLoggerConCaptura();
    const candidatos: InmuebleGuardado[] = [
      crearInmuebleGuardado(1, {
        zona: "Caracas",
        metrajeM2: 3000,
        precio: 400000,
        publicadoEn: "2026-12-02T10:00:00.000Z",
      }),
      crearInmuebleGuardado(2, {
        zona: "Valencia",
        metrajeM2: 3000,
        precio: 450000,
        contactoRemitente: "584120000002",
        publicadoEn: "2026-12-01T10:00:00.000Z",
      }),
      crearInmuebleGuardado(3, {
        zona: "Valencia",
        metrajeM2: 3000,
        precio: 400000,
        publicadoEn: "2026-12-02T15:00:00.000Z",
      }),
      crearInmuebleGuardado(4, {
        zona: "Valencia",
        metrajeM2: 3000,
        precio: 900000,
      }),
    ];
    const repositorioFalso: RepositorioInmuebles = {
      guardarInmueble: vi.fn(),
      buscarCandidatos: vi.fn().mockReturnValue(candidatos),
    };

    const resultado = buscarInmuebles(
      repositorioFalso,
      {
        tipo: "galpon",
        operacion: "venta",
        zona: "Valencia",
        metrajeM2: 3000,
        precioMaximo: 500000,
      },
      logger,
    );

    expect(resultado.total).toBe(2);
    expect(resultado.resultadosOrdenados.map((item) => item.id)).toEqual([3, 2]);
  });

  it("registra advertencia cuando el total de coincidencias supera 50", () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const candidatos = Array.from(
      { length: UMBRAL_ADVERTENCIA_COINCIDENCIAS + 1 },
      (_valor, indice) => crearInmuebleGuardado(indice + 1, { metrajeM2: 100 * (indice + 1), precio: null }),
    );
    const repositorioFalso: RepositorioInmuebles = {
      guardarInmueble: vi.fn(),
      buscarCandidatos: vi.fn().mockReturnValue(candidatos),
    };

    const resultado = buscarInmuebles(repositorioFalso, { tipo: "galpon" }, logger);

    expect(resultado.total).toBe(UMBRAL_ADVERTENCIA_COINCIDENCIAS + 1);
    expect(lineas.some((linea) => linea.includes("búsqueda superó umbral de coincidencias"))).toBe(
      true,
    );
  });

  it("devuelve resultado vacío cuando no hay candidatos que coincidan", () => {
    const { logger } = crearLoggerConCaptura();
    const repositorioFalso: RepositorioInmuebles = {
      guardarInmueble: vi.fn(),
      buscarCandidatos: vi.fn().mockReturnValue([]),
    };

    const resultado = buscarInmuebles(repositorioFalso, { tipo: "casa" }, logger);

    expect(resultado).toEqual({ total: 0, resultadosOrdenados: [] });
  });

  it("paginar nunca devuelve más de MAX_RESULTADOS aunque se pidan 20", () => {
    const lista = Array.from({ length: 12 }, (_valor, indice) =>
      crearInmuebleGuardado(indice + 1),
    );

    const pagina = paginar(lista, 0, 20);
    const segunda = paginar(lista, 5, 20);
    const vacia = paginar(lista, 12, 3);

    expect(pagina).toHaveLength(MAX_RESULTADOS);
    expect(pagina.map((item) => item.id)).toEqual([1, 2, 3, 4, 5]);
    expect(segunda).toHaveLength(MAX_RESULTADOS);
    expect(segunda.map((item) => item.id)).toEqual([6, 7, 8, 9, 10]);
    expect(vacia).toEqual([]);
  });

  it("lanza error ante repositorio o parámetros de paginación inválidos", () => {
    expect(() =>
      buscarInmuebles(null as unknown as RepositorioInmuebles, {}),
    ).toThrowError(/repositorio/);
    expect(() => paginar([], -1, 3)).toThrowError(/inicial/);
    expect(() => paginar([], 0, 0)).toThrowError(/cantidad/);
    expect(() =>
      paginar(null as unknown as InmuebleGuardado[], 0, 3),
    ).toThrowError(/arreglo/);
  });
});
