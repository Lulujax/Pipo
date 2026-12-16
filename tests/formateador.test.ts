import { describe, expect, it } from "vitest";
import type { PublicacionInmueble } from "../src/datos/repositorioInmuebles.js";
import {
  formatearAclaracion,
  formatearError,
  formatearInmueble,
  formatearAvanceBusqueda,
  formatearCierre,
  formatearCriterios,
  formatearEstado,
  formatearResumen,
  marcarComoPipo,
  SEPARADOR_RESULTADOS,
  formatearSinMas,
  formatearSinResultados,
} from "../src/respuestas/formateador.js";
import { crearFiltrosBusqueda } from "../src/dominio/filtros.js";

function crearPublicacionBase(
  sobreescritura: Partial<PublicacionInmueble> = {},
): PublicacionInmueble {
  return {
    tipo: "galpon",
    operacion: "venta",
    zona: "Zona Industrial Castillito, Valencia",
    metrajeM2: 3000,
    precio: 450000,
    moneda: "USD",
    habitaciones: null,
    banos: null,
    telefonoContacto: "+58 412 1234567",
    descripcion: "Galpón amplio",
    idMensaje: "msg-1",
    idGrupo: "grupo@g.us",
    nombreGrupo: "Inmobiliaria Carabobo",
    contactoRemitente: "584149999999",
    rutaFoto: null,
    publicadoEn: "2026-12-02T14:30:00.000Z",
    ...sobreescritura,
  };
}

describe("formateador", () => {
  it("formatea un inmueble con todas sus líneas esperadas y sin habitaciones/baños cuando son null", () => {
    const texto = formatearInmueble(crearPublicacionBase(), 1);

    expect(texto).toBe(
      [
        "🏢 1. Galpón en venta — Zona Industrial Castillito, Valencia",
        "Metraje: 3.000 m²",
        "Precio: 450.000 USD",
        "Contacto: +58 412 1234567",
        "Publicado en: Inmobiliaria Carabobo, 02/12/2026",
      ].join("\n"),
    );
  });

  it("incluye habitaciones y baños cuando existen y usa contacto no disponible si falta", () => {
    const texto = formatearInmueble(
      crearPublicacionBase({
        tipo: "apartamento",
        operacion: "alquiler",
        zona: "El Rosal",
        metrajeM2: null,
        precio: null,
        moneda: "desconocida",
        habitaciones: 3,
        banos: 2,
        telefonoContacto: null,
        contactoRemitente: "no disponible",
      }),
      2,
    );

    expect(texto).toContain("🏢 2. Apartamento en alquiler — El Rosal");
    expect(texto).toContain("Metraje: no especificado");
    expect(texto).toContain("Precio: no especificado");
    expect(texto).toContain("Habitaciones: 3 | Baños: 2");
    expect(texto).toContain("Contacto: no disponible");
  });

  it("formatea el resumen con o sin invitación a escribir más según queden resultados", () => {
    expect(formatearResumen(47, 3, 0)).toBe(
      "He encontrado 47 resultados. Te envío del 1 al 3. Escribe *más* para ver otros.",
    );
    expect(formatearResumen(5, 2, 3)).toBe(
      "Te envío del 4 al 5 de 5.",
    );
    expect(formatearResumen(7, 1, 4)).toBe("Te envío el resultado 5 de 7.");
    expect(formatearResumen(1, 1, 0)).toBe(
      "He encontrado 1 resultado.",
    );
  });

  it("entrega los textos fijos de sin resultados, aclaración, error y sin más", () => {
    expect(formatearAclaracion()).toBe(
      "Soy Pipo 🙂 Para buscarte bien necesito un poco más: ¿qué tipo de inmueble, en qué zona y de qué tamaño o precio?",
    );
    expect(formatearSinResultados()).toContain("No encontré inmuebles");
    expect(formatearError()).toContain("Pipo");
    expect(formatearSinMas()).toContain("No hay más resultados");
  });

  it("lanza error ante parámetros inválidos en formatearInmueble y formatearResumen", () => {
    expect(() =>
      formatearInmueble(crearPublicacionBase(), 0),
    ).toThrowError(/posición/);
    expect(() =>
      formatearInmueble(crearPublicacionBase({ publicadoEn: "invalida" }), 1),
    ).toThrowError(/fecha/);
    expect(() => formatearResumen(0, 1, 0)).toThrowError(/total/);
    expect(() => formatearResumen(5, 0, 0)).toThrowError(/mostrada/);
    expect(() => formatearResumen(5, 3, -1)).toThrowError(/inicial/);
    expect(() => formatearResumen(5, 3, 4)).toThrowError(/superar/);
  });
});

describe("marcarComoPipo", () => {
  it("agrega el 🤖 una sola vez", () => {
    expect(marcarComoPipo("Hola")).toBe("🤖 Hola");
    expect(marcarComoPipo("🤖 Hola")).toBe("🤖 Hola");
  });

  it("deja igual el separador y rechaza lo que no es texto", () => {
    expect(marcarComoPipo(SEPARADOR_RESULTADOS)).toBe(SEPARADOR_RESULTADOS);
    expect(() => marcarComoPipo(null as never)).toThrowError(/cadena/);
  });

  it("avisa al cerrar si ya envió todo o cuántos faltan", () => {
    expect(formatearCierre(7, 7)).toBe("Listo, te envié todos los resultados.");
    expect(formatearCierre(7, 3)).toBe("Te envié 3 de 7. Escribe *más* para ver los siguientes.");
    expect(() => formatearCierre(0, 1)).toThrowError(/total/);
    expect(() => formatearCierre(5, 0)).toThrowError(/enviada/);
    expect(() => formatearCierre(5, 6)).toThrowError(/enviada/);
  });

  it("el estado describe las dos conexiones, los grupos, lo pendiente y la IA", () => {
    const ahoraMs = 1_800_000_000_000;
    const con = (conectado: boolean, ultimoMensajeMs: number | null) => ({ conectado, ultimoMensajeMs });
    const texto = formatearEstado({
      pipo: con(true, ahoraMs - 125 * 60_000),
      grupos: con(false, null),
      ahoraMs,
      gruposActivos: 2,
      pendientes: 27,
      modeloIa: "gemini",
    });

    expect(texto).toContain("Mi número: conectado. Último mensaje: hace 2 h 5 min.");
    expect(texto).toContain("WhatsApp de los grupos: sin conexión. Último mensaje: ninguno desde que me encendieron.");
    expect(texto).toContain("Grupos que leo: 2");
    expect(texto).toContain("Publicaciones sin leer: 27");
    expect(texto).toContain("IA: gemini");
    expect(() => formatearEstado(null as never)).toThrow("obligatorios");
  });

  it("explica cuántos resultados se han enviado de la última búsqueda", () => {
    expect(formatearAvanceBusqueda(3, 7)).toContain("encontré 7 y te he enviado 3");
    expect(formatearAvanceBusqueda(7, 7)).toContain("ya te los envié todos");
    expect(() => formatearAvanceBusqueda(8, 7)).toThrow("válidos");
    expect(() => formatearAvanceBusqueda(-1, 7)).toThrow("válidos");
  });

  it("dice con qué coinciden los resultados sin prometer el metraje aproximado", () => {
    const filtros = crearFiltrosBusqueda({ tipo: "galpon", operacion: "venta", zona: "Valencia", metrajeMinimo: 2000, precioMaximo: 150000 });

    expect(formatearResumen(2, 2, 0, filtros)).toBe(
      "He encontrado 2 resultados que coinciden con: galpón, venta, Valencia, desde 2.000 m², hasta 150.000.",
    );
    expect(formatearResumen(7, 5, 0, crearFiltrosBusqueda({ tipo: "casa", metrajeM2: 300 }))).toBe(
      "He encontrado 7 resultados que coinciden con: casa. Primero van los más cercanos a 300 m². Te envío del 1 al 5. Escribe *más* para ver otros.",
    );
    expect(formatearCriterios(crearFiltrosBusqueda({}))).toBe("");
  });
});
