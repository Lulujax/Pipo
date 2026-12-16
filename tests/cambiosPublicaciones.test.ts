import { WAMessageStubType, type WAMessage, type WAMessageUpdate } from "baileys";
import type Database from "better-sqlite3";
import { beforeEach, describe, expect, it } from "vitest";
import { buscarInmuebles } from "../src/busqueda/buscador.js";
import { crearSesionesPaginas, type SesionesPaginas } from "../src/busqueda/sesionesPaginas.js";
import { abrirBaseDatos } from "../src/datos/baseDatos.js";
import { crearRepositorioGrupos } from "../src/datos/repositorioGrupos.js";
import { crearRepositorioInmuebles, type RepositorioInmuebles } from "../src/datos/repositorioInmuebles.js";
import { crearRepositorioMensajes, type RepositorioMensajes } from "../src/datos/repositorioMensajes.js";
import { crearVigilanteCambios, type VigilanteCambios } from "../src/whatsapp/cambiosPublicaciones.js";
import { extraerTextoMensaje } from "../src/whatsapp/manejadorGrupos.js";

const GRUPO = "1@g.us";
const CHAT = "584141234567@s.whatsapp.net";

function mensaje(id: string, segundos: number, contenido: object, remoteJid = GRUPO): WAMessage {
  return {
    key: { id, remoteJid, fromMe: false, participant: "584141112233@s.whatsapp.net" },
    messageTimestamp: segundos,
    message: contenido,
  } as unknown as WAMessage;
}

const respuesta = (texto: string, idCitado: string, remoteJid = GRUPO): WAMessage =>
  mensaje(`R-${idCitado}-${texto}`, 2000, { extendedTextMessage: { text: texto, contextInfo: { stanzaId: idCitado } } }, remoteJid);

const borrado = (id: string): WAMessageUpdate => ({
  key: { id, remoteJid: GRUPO },
  update: { message: null, messageStubType: WAMessageStubType.REVOKE },
});

const editado = (id: string, texto: string): WAMessageUpdate => ({
  key: { id, remoteJid: GRUPO },
  update: { message: { editedMessage: { message: { conversation: texto } } } },
});

describe("vigilante de cambios en las publicaciones", () => {
  let baseDatos: Database.Database;
  let mensajes: RepositorioMensajes;
  let inmuebles: RepositorioInmuebles;
  let sesiones: SesionesPaginas;
  let vigilante: VigilanteCambios;

  const total = (): number => buscarInmuebles(inmuebles, { tipo: "galpon" }).total;

  beforeEach(() => {
    baseDatos = abrirBaseDatos(":memory:");
    const grupos = crearRepositorioGrupos(baseDatos);
    grupos.activar([GRUPO]);
    mensajes = crearRepositorioMensajes(baseDatos);
    inmuebles = crearRepositorioInmuebles(baseDatos);
    sesiones = crearSesionesPaginas(baseDatos);
    vigilante = crearVigilanteCambios({
      repositorio: mensajes,
      estaActivo: grupos.estaActivo,
      quitarDeBusquedas: sesiones.quitar,
    });

    mensajes.guardar([
      mensaje("P1", 1000, { conversation: "Vendo galpón 500 m2 en Castillito" }),
      mensaje("F1", 1005, { imageMessage: { mimetype: "image/jpeg" } }),
    ]);
    mensajes.marcarLeido("P1");
    inmuebles.guardarInmueble({
      tipo: "galpon",
      operacion: "venta",
      zona: "Castillito",
      metrajeM2: 500,
      precio: 100000,
      moneda: "USD",
      habitaciones: null,
      banos: null,
      telefonoContacto: null,
      descripcion: "Galpón",
      idMensaje: "P1",
      idGrupo: GRUPO,
      nombreGrupo: "Colegas",
      contactoRemitente: "584141112233",
      rutaFoto: null,
      publicadoEn: new Date(1_000_000).toISOString(),
    });
    sesiones.guardar(CHAT, inmuebles.buscarCandidatos({}), 0, 5);
    expect(total()).toBe(1);
  });

  it("una publicación borrada desaparece de los datos y de la búsqueda en curso", () => {
    vigilante.alActualizar([borrado("P1")]);

    expect(total()).toBe(0);
    expect(mensajes.buscarOriginal("P1")).toBeNull();
    expect(sesiones.siguientePagina(CHAT)).toBeNull();
    expect(crearSesionesPaginas(baseDatos).siguientePagina(CHAT)).toBeNull();
  });

  it("una publicación editada cambia su texto y queda pendiente de leer", () => {
    vigilante.alActualizar([editado("P1", "Vendo galpón 500 m2 en Castillito, ahora 80.000$")]);

    expect(extraerTextoMensaje(mensajes.buscarOriginal("P1") as WAMessage)).toContain("80.000$");
    expect(mensajes.contarPendientes()).toBe(1);
    expect(total()).toBe(0);
  });

  it("responder «vendido» a la publicación o a su foto deja de mostrarla", () => {
    vigilante.alGuardar([respuesta("¿ya se vendió?", "P1")]);
    expect(total()).toBe(1);

    vigilante.alGuardar([respuesta("Ya se vendió", "F1")]);
    expect(total()).toBe(0);
    expect(sesiones.siguientePagina(CHAT)).toBeNull();
  });

  it("editar la publicación para decir que se vendió la quita sin volver a leerla", () => {
    vigilante.alActualizar([editado("P1", "VENDIDO galpón 500 m2 en Castillito")]);

    expect(total()).toBe(0);
    expect(mensajes.contarPendientes()).toBe(0);
  });

  it("ignora cambios de grupos no activados y de mensajes desconocidos", () => {
    vigilante.alGuardar([respuesta("vendido", "P1", "2@g.us")]);
    vigilante.alActualizar([{ ...borrado("P1"), key: { id: "P1", remoteJid: "2@g.us" } }, borrado("NADA"), editado("NADA", "hola")]);

    expect(total()).toBe(1);
  });

  it("exige sus dependencias y textos válidos", () => {
    expect(() => crearVigilanteCambios({} as never)).toThrow("obligatorios");
    expect(() => mensajes.editarTexto("P1", " ")).toThrow("vacío");
    expect(() => mensajes.marcarBaja("P1", "ayer")).toThrow("fecha válida");
  });

  it("las publicaciones más viejas que la fecha mínima no se leen ni se muestran", () => {
    const fechaMinima = (): string => new Date(5_000_000).toISOString();
    mensajes.guardar([mensaje("P2", 1500, { conversation: "Vendo galpón 900 m2" })]);

    expect(mensajes.contarPendientes()).toBe(1);
    expect(crearRepositorioMensajes(baseDatos, fechaMinima).contarPendientes()).toBe(0);
    expect(crearRepositorioMensajes(baseDatos, fechaMinima).listarPendientes()).toEqual([]);
    expect(crearRepositorioInmuebles(baseDatos, undefined, fechaMinima).buscarCandidatos({})).toEqual([]);
  });
});
