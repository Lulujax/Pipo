import { describe, expect, it } from "vitest";
import {
  crearInmueble,
  MAX_LARGO_DESCRIPCION,
} from "../src/dominio/inmueble.js";

const INMUEBLE_VALIDO = {
  tipo: "galpon" as const,
  operacion: "venta" as const,
  zona: "Zona Industrial Valencia",
  metrajeM2: 3000,
  precio: 450000,
  moneda: "USD" as const,
  habitaciones: 0,
  banos: 2,
  telefonoContacto: "584121234567",
  descripcion: "Galpón amplio con rampa de carga",
};

describe("crearInmueble", () => {
  it("valida y devuelve un inmueble completo correcto", () => {
    const inmueble = crearInmueble(INMUEBLE_VALIDO);

    expect(inmueble).toEqual(INMUEBLE_VALIDO);
  });

  it("acepta valores nulos en campos opcionales y recorta descripciones largas a 300 caracteres", () => {
    const descripcionLarga = "a".repeat(350);
    const inmueble = crearInmueble({
      ...INMUEBLE_VALIDO,
      metrajeM2: null,
      precio: null,
      moneda: "desconocida",
      habitaciones: null,
      banos: null,
      telefonoContacto: "",
      descripcion: descripcionLarga,
    });

    expect(inmueble.metrajeM2).toBeNull();
    expect(inmueble.precio).toBeNull();
    expect(inmueble.telefonoContacto).toBeNull();
    expect(inmueble.descripcion).toHaveLength(MAX_LARGO_DESCRIPCION);
  });

  it("lanza error si metrajeM2 o precio son cero o negativos", () => {
    expect(() =>
      crearInmueble({ ...INMUEBLE_VALIDO, metrajeM2: -10 }),
    ).toThrowError(/metrajeM2/);
    expect(() =>
      crearInmueble({ ...INMUEBLE_VALIDO, metrajeM2: 0 }),
    ).toThrowError(/metrajeM2/);
    expect(() =>
      crearInmueble({ ...INMUEBLE_VALIDO, precio: -1 }),
    ).toThrowError(/precio/);
  });

  it("lanza error si habitaciones o banos son negativos o no enteros", () => {
    expect(() =>
      crearInmueble({ ...INMUEBLE_VALIDO, habitaciones: -1 }),
    ).toThrowError(/habitaciones/);
    expect(() =>
      crearInmueble({ ...INMUEBLE_VALIDO, banos: 1.5 }),
    ).toThrowError(/banos/);
  });

  it("lanza error si tipo, operacion o moneda no son válidos", () => {
    expect(() =>
      crearInmueble({ ...INMUEBLE_VALIDO, tipo: "castillo" }),
    ).toThrowError(/tipo/);
    expect(() =>
      crearInmueble({ ...INMUEBLE_VALIDO, operacion: "permuta" }),
    ).toThrowError(/operacion/);
    expect(() =>
      crearInmueble({ ...INMUEBLE_VALIDO, moneda: "EUR" }),
    ).toThrowError(/moneda/);
  });
});
