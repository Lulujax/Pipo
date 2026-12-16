import { describe, expect, it } from "vitest";
import { elegirVigentes, esMismoInmueble } from "../src/busqueda/repetidos.js";
import { encontrarVendidos, mensajeAvisaVenta, respuestaAvisaVenta } from "../src/busqueda/vendidos.js";
import { coincideAlgunaZona } from "../src/busqueda/zonas.js";
import type { InmuebleGuardado } from "../src/datos/repositorioInmuebles.js";
import { normalizarTelefono } from "../src/dominio/telefono.js";

function inmueble(id: number, cambios: Partial<InmuebleGuardado> = {}): InmuebleGuardado {
  return {
    id,
    tipo: "galpon",
    operacion: "venta",
    zona: "Castillito, San Diego",
    metrajeM2: 500,
    precio: 100000,
    moneda: "USD",
    habitaciones: null,
    banos: null,
    telefonoContacto: null,
    descripcion: "Galpón",
    idMensaje: `M${id}`,
    idGrupo: "1@g.us",
    nombreGrupo: "Colegas",
    contactoRemitente: `58414000000${id}`,
    rutaFoto: null,
    publicadoEn: `2026-12-0${id}T10:00:00.000Z`,
    ...cambios,
  };
}

describe("inmuebles repetidos", () => {
  it("deja solo la publicación más reciente y cuenta los otros grupos", () => {
    const vigentes = elegirVigentes([
      inmueble(1),
      inmueble(2, { idGrupo: "2@g.us", precio: null }),
      inmueble(3, { idGrupo: "3@g.us" }),
      inmueble(4, { metrajeM2: 900, precio: 250000 }),
    ]);

    expect(vigentes.map(({ id, otrosGrupos }) => [id, otrosGrupos])).toEqual([
      [4, 0],
      [3, 2],
    ]);
  });

  it("no junta inmuebles distintos ni los que no traen datos para compararlos", () => {
    expect(esMismoInmueble(inmueble(1), inmueble(2, { precio: 130000 }))).toBe(false);
    expect(esMismoInmueble(inmueble(1), inmueble(2, { zona: "Naguanagua" }))).toBe(false);
    expect(esMismoInmueble(inmueble(1), inmueble(2, { operacion: "alquiler" }))).toBe(false);
    expect(
      esMismoInmueble(inmueble(1, { metrajeM2: null, precio: null }), inmueble(2, { metrajeM2: null, precio: null })),
    ).toBe(false);
  });

  it("acepta que el mismo asesor baje un poco el precio, pero no otro asesor", () => {
    const asesor = "584141112233";
    expect(
      esMismoInmueble(inmueble(1, { contactoRemitente: asesor }), inmueble(2, { contactoRemitente: asesor, precio: 92000 })),
    ).toBe(true);
    expect(esMismoInmueble(inmueble(1), inmueble(2, { precio: 92000 }))).toBe(false);
  });

  it("si una copia se vendió quita las anteriores al aviso, pero no una publicada después", () => {
    const vendido = inmueble(2, { bajaEn: "2026-12-04T00:00:00.000Z" });

    expect(elegirVigentes([inmueble(1), vendido, inmueble(3)])).toEqual([]);
    expect(elegirVigentes([inmueble(1), vendido, inmueble(5)]).map(({ id }) => id)).toEqual([5]);
  });

  it("rechaza una entrada que no es lista", () => {
    expect(() => elegirVigentes(null as never)).toThrow("lista");
  });
});

describe("avisos de venta", () => {
  it.each(["Vendido", "Ya se vendió colega", "ya lo alquilaron", "No disponible", "Esa ya está alquilada", "VENDIDA ✅"])(
    "reconoce la respuesta «%s»",
    (texto) => {
      expect(respuestaAvisaVenta(texto)).toBe(true);
    },
  );

  it.each(["¿Ya se vendió?", "Aún no se ha vendido", "no está vendido", "Disponible", "Se vende", "precio?", "todavía no se vende"])(
    "no confunde «%s»",
    (texto) => {
      expect(respuestaAvisaVenta(texto)).toBe(false);
    },
  );

  it("en un mensaje suelto exige que el aviso sea claro", () => {
    expect(mensajeAvisaVenta("VENDIDO galpón de 500 m2 en Castillito")).toBe(true);
    expect(mensajeAvisaVenta("Colegas, ya se vendió el galpón de Castillito")).toBe(true);
    expect(mensajeAvisaVenta("Vendo local comercial alquilado, genera renta mensual")).toBe(false);
    expect(mensajeAvisaVenta("Se vende galpón en Castillito")).toBe(false);
  });

  it("señala el inmueble solo cuando los datos apuntan a uno", () => {
    const aviso = {
      inmueble: { ...inmueble(9), precio: null },
      contactoRemitente: "584129999999",
      publicadoEn: "2026-12-09T00:00:00.000Z",
    };
    const otro = inmueble(3, { metrajeM2: 800, precio: 300000 });

    expect(encontrarVendidos(aviso, [inmueble(1), inmueble(2), otro]).map(({ id }) => id)).toEqual([1, 2]);

    const ambiguo = { ...aviso, contactoRemitente: "584140000001", inmueble: { ...aviso.inmueble, metrajeM2: null } };
    const delMismoAsesor = { contactoRemitente: "584140000001" };
    expect(encontrarVendidos(ambiguo, [inmueble(1, delMismoAsesor), { ...otro, ...delMismoAsesor }])).toEqual([]);
    expect(() => encontrarVendidos({ ...aviso, publicadoEn: "ayer" }, [])).toThrow("inválida");
  });
});

describe("zona pedida", () => {
  it("exige las palabras de la zona sin importar acentos, orden ni artículos", () => {
    expect(coincideAlgunaZona("Zona Industrial Norte, Valencia", "zona industrial de Valencia")).toBe(true);
    expect(coincideAlgunaZona("El Viñedo, Valencia", "viñedo")).toBe(true);
    expect(coincideAlgunaZona("San Diego", "Naguanagua, San Diego")).toBe(true);
    expect(coincideAlgunaZona("San Diego", "Valencia")).toBe(false);
    expect(coincideAlgunaZona("", "Valencia")).toBe(false);
  });
});

describe("normalizarTelefono", () => {
  it("entiende los formatos venezolanos y descarta lo que no es teléfono", () => {
    expect(normalizarTelefono("0414-111.22.33")).toBe("584141112233");
    expect(normalizarTelefono("+58 (414) 1112233")).toBe("584141112233");
    expect(normalizarTelefono("4141112233 / 0412-9998877")).toBe("584141112233");
    expect(normalizarTelefono("0241-8581234")).toBe("582418581234");
    expect(normalizarTelefono("no disponible")).toBeNull();
    expect(normalizarTelefono("1234")).toBeNull();
    expect(normalizarTelefono(null)).toBeNull();
  });
});
