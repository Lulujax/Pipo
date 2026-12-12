import { describe, expect, it } from "vitest";
import { crearSesionesPaginas } from "../src/busqueda/sesionesPaginas.js";
import type { InmuebleGuardado } from "../src/datos/repositorioInmuebles.js";
import { MAX_RESULTADOS } from "../src/dominio/filtros.js";

function crearListaInmuebles(cantidad: number): InmuebleGuardado[] {
  return Array.from({ length: cantidad }, (_valor, indice) => ({
    id: indice + 1,
    tipo: "galpon",
    operacion: "venta",
    zona: "Valencia",
    metrajeM2: 3000,
    precio: 400000,
    moneda: "USD",
    habitaciones: null,
    banos: 2,
    telefonoContacto: "584121234567",
    descripcion: `Inmueble ${indice + 1}`,
    idMensaje: `msg-${indice + 1}`,
    idGrupo: "grupo@g.us",
    nombreGrupo: "Grupo",
    contactoRemitente: "584121234567",
    rutaFoto: null,
    publicadoEn: "2026-12-01T12:00:00.000Z",
  }));
}

describe("sesionesPaginas", () => {
  it("entrega páginas sucesivas respetando la posición y devuelve null al agotarse", () => {
    const sesiones = crearSesionesPaginas();
    const resultados = crearListaInmuebles(7);
    const chat = "584120000000@s.whatsapp.net";

    sesiones.guardar(chat, resultados, 3, 3);

    const segunda = sesiones.siguientePagina(chat);
    expect(segunda?.desde).toBe(3);
    expect(segunda?.total).toBe(7);
    expect(segunda?.resultados.map((item) => item.id)).toEqual([4, 5, 6]);

    const tercera = sesiones.siguientePagina(chat);
    expect(tercera?.desde).toBe(6);
    expect(tercera?.total).toBe(7);
    expect(tercera?.resultados.map((item) => item.id)).toEqual([7]);

    expect(sesiones.siguientePagina(chat)).toBeNull();
  });

  it("limita la cantidad por página a MAX_RESULTADOS aunque se guarde una mayor", () => {
    const sesiones = crearSesionesPaginas();
    const resultados = crearListaInmuebles(10);
    const chat = "agente@s.whatsapp.net";

    sesiones.guardar(chat, resultados, 0, 20);
    const pagina = sesiones.siguientePagina(chat);

    expect(pagina?.resultados).toHaveLength(MAX_RESULTADOS);
    expect(pagina?.resultados.map((item) => item.id)).toEqual([1, 2, 3, 4, 5]);
  });

  it("devuelve null si no existe sesión o tras limpiarla", () => {
    const sesiones = crearSesionesPaginas();
    const chat = "agente@s.whatsapp.net";

    expect(sesiones.siguientePagina(chat)).toBeNull();

    sesiones.guardar(chat, crearListaInmuebles(4), 0, 2);
    sesiones.limpiar(chat);
    expect(sesiones.siguientePagina(chat)).toBeNull();
  });

  it("lanza error ante parámetros inválidos", () => {
    const sesiones = crearSesionesPaginas();

    expect(() => sesiones.guardar("", [], 0, 3)).toThrowError(/chat/);
    expect(() => sesiones.guardar("chat", [], -1, 3)).toThrowError(/posición/);
    expect(() => sesiones.guardar("chat", [], 0, 0)).toThrowError(/cantidad/);
    expect(() => sesiones.siguientePagina("   ")).toThrowError(/chat/);
  });
});
