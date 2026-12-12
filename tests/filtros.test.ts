import { describe, expect, it } from "vitest";
import {
  crearFiltrosBusqueda,
  MAX_RESULTADOS,
  RESULTADOS_POR_DEFECTO,
} from "../src/dominio/filtros.js";

describe("crearFiltrosBusqueda", () => {
  it("crea filtros válidos con cantidad por defecto cuando no se especifica", () => {
    const filtros = crearFiltrosBusqueda({
      tipo: "galpon",
      operacion: "alquiler",
      zona: "Valencia",
      metrajeM2: 3000,
      precioMaximo: 5000,
    });

    expect(filtros).toEqual({
      tipo: "galpon",
      operacion: "alquiler",
      zona: "Valencia",
      metrajeM2: 3000,
      precioMaximo: 5000,
      cantidad: RESULTADOS_POR_DEFECTO,
    });
  });

  it("recorta cantidad mayor a 5 hasta el máximo permitido de 5", () => {
    const filtros = crearFiltrosBusqueda({
      tipo: "casa",
      cantidad: 20,
    });

    expect(filtros.cantidad).toBe(MAX_RESULTADOS);
  });

  it("acepta cantidad mínima de 1 y máxima de 5 sin modificarla", () => {
    expect(crearFiltrosBusqueda({ cantidad: 1 }).cantidad).toBe(1);
    expect(crearFiltrosBusqueda({ cantidad: 5 }).cantidad).toBe(5);
  });

  it("lanza error si cantidad es menor que 1 o no es entera", () => {
    expect(() => crearFiltrosBusqueda({ cantidad: 0 })).toThrowError(/cantidad/);
    expect(() => crearFiltrosBusqueda({ cantidad: -2 })).toThrowError(/cantidad/);
    expect(() => crearFiltrosBusqueda({ cantidad: 2.5 })).toThrowError(/cantidad/);
  });

  it("lanza error si metrajeM2 o precioMaximo no son positivos", () => {
    expect(() => crearFiltrosBusqueda({ metrajeM2: 0 })).toThrowError(
      /metrajeM2/,
    );
    expect(() => crearFiltrosBusqueda({ metrajeM2: -100 })).toThrowError(
      /metrajeM2/,
    );
    expect(() => crearFiltrosBusqueda({ precioMaximo: -50 })).toThrowError(
      /precioMaximo/,
    );
  });
});
