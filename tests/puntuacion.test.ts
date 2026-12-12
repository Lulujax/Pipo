import { describe, expect, it } from "vitest";
import {
  PUNTOS_METRAJE_MAX,
  PUNTOS_PRECIO,
  PUNTOS_ZONA,
  puntuarInmueble,
} from "../src/busqueda/puntuacion.js";
import type { Inmueble } from "../src/dominio/inmueble.js";

function crearInmuebleBase(sobreescritura: Partial<Inmueble> = {}): Inmueble {
  return {
    tipo: "galpon",
    operacion: "venta",
    zona: "Zona Industrial Castillito, Valencia",
    metrajeM2: 3000,
    precio: 450000,
    moneda: "USD",
    habitaciones: null,
    banos: 2,
    telefonoContacto: "584121234567",
    descripcion: "Galpón con altura doble",
    ...sobreescritura,
  };
}

describe("puntuarInmueble", () => {
  it("suma puntuación máxima cuando coinciden zona sin acentos/mayúsculas, metraje exacto y precio dentro del máximo", () => {
    const puntos = puntuarInmueble(
      crearInmuebleBase({ zona: "Urb. El Viñedo, Valencia" }),
      {
        tipo: "galpon",
        operacion: "venta",
        zona: "el vinedo",
        metrajeM2: 3000,
        precioMaximo: 450000,
      },
    );

    expect(puntos).toBe(PUNTOS_ZONA + PUNTOS_METRAJE_MAX + PUNTOS_PRECIO);
  });

  it("descarta devolviendo null si no coincide tipo, operación o si el precio supera el máximo", () => {
    expect(
      puntuarInmueble(crearInmuebleBase({ tipo: "casa" }), { tipo: "galpon" }),
    ).toBeNull();
    expect(
      puntuarInmueble(crearInmuebleBase({ operacion: "alquiler" }), {
        operacion: "venta",
      }),
    ).toBeNull();
    expect(
      puntuarInmueble(crearInmuebleBase({ precio: 500001 }), {
        precioMaximo: 500000,
      }),
    ).toBeNull();
  });

  it("otorga más puntos mientras más cerca esté el metraje dentro de ±30% y 0 fuera de rango", () => {
    const exacto = puntuarInmueble(crearInmuebleBase({ metrajeM2: 3000 }), {
      metrajeM2: 3000,
    });
    const cercano = puntuarInmueble(crearInmuebleBase({ metrajeM2: 3300 }), {
      metrajeM2: 3000,
    });
    const lejanoDentro = puntuarInmueble(crearInmuebleBase({ metrajeM2: 2400 }), {
      metrajeM2: 3000,
    });
    const enBorde = puntuarInmueble(crearInmuebleBase({ metrajeM2: 3900 }), {
      metrajeM2: 3000,
    });
    const fueraDeRango = puntuarInmueble(crearInmuebleBase({ metrajeM2: 4000 }), {
      metrajeM2: 3000,
    });

    expect(exacto).toBe(30);
    expect(cercano).toBe(20);
    expect(lejanoDentro).toBe(10);
    expect(enBorde).toBe(0);
    expect(fueraDeRango).toBe(0);
  });

  it("otorga 0 en metraje o precio cuando el inmueble no tiene esos datos", () => {
    const puntos = puntuarInmueble(
      crearInmuebleBase({ metrajeM2: null, precio: null }),
      {
        tipo: "galpon",
        zona: "Castillito",
        metrajeM2: 3000,
        precioMaximo: 500000,
      },
    );

    expect(puntos).toBe(PUNTOS_ZONA);
  });

  it("lanza error si inmueble o filtros son inválidos", () => {
    expect(() =>
      puntuarInmueble(null as unknown as Inmueble, {}),
    ).toThrowError(/inmueble/);
    expect(() =>
      puntuarInmueble(crearInmuebleBase(), null as unknown as Record<string, never>),
    ).toThrowError(/filtros/);
  });
});
