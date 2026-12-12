import type { WAMessage } from "baileys";
import { describe, expect, it } from "vitest";
import { puntuarInmueble } from "../src/busqueda/puntuacion.js";
import { abrirBaseDatos } from "../src/datos/baseDatos.js";
import type { InmuebleGuardado } from "../src/datos/repositorioInmuebles.js";
import { crearRepositorioGrupos } from "../src/datos/repositorioGrupos.js";
import { crearRepositorioMensajes } from "../src/datos/repositorioMensajes.js";
import { crearArmadorResultados } from "../src/respuestas/armadorResultados.js";

const REMITENTE = "999000@lid";

function mensaje(id: string, segundos: number, contenido: object, participant = REMITENTE): WAMessage {
  return {
    key: { id, remoteJid: "1@g.us", fromMe: false, participant },
    messageTimestamp: segundos,
    pushName: "Ana Asesora",
    message: contenido,
  } as unknown as WAMessage;
}

const foto = (id: string, segundos: number, participant?: string) =>
  mensaje(id, segundos, { imageMessage: { mimetype: "image/jpeg" } }, participant);

const inmueble: InmuebleGuardado = {
  id: 1,
  tipo: "terreno",
  operacion: "venta",
  zona: "Naguanagua",
  metrajeM2: 2500,
  precio: null,
  moneda: "desconocida",
  habitaciones: null,
  banos: null,
  telefonoContacto: null,
  descripcion: "Terreno",
  idMensaje: "T1",
  idGrupo: "1@g.us",
  nombreGrupo: "Colegas",
  contactoRemitente: "no disponible",
  rutaFoto: null,
  publicadoEn: "2026-12-07T12:00:00.000Z",
};

describe("armador de resultados", () => {
  const preparar = () => {
    const baseDatos = abrirBaseDatos(":memory:");
    crearRepositorioGrupos(baseDatos).activar(["1@g.us"]);
    const repositorio = crearRepositorioMensajes(baseDatos);
    const armar = crearArmadorResultados({
      repositorio,
      resolverTelefonoDeLid: async () => "584141112233:0@s.whatsapp.net",
    });
    return { repositorio, armar };
  };

  it("reenvía publicación, sus fotos y el contacto, sin fotos ajenas ni de otra publicación", async () => {
    const { repositorio, armar } = preparar();
    repositorio.guardar([
      foto("F1", 990),
      mensaje("T1", 1000, { conversation: "Vendo terreno 2500 m2" }),
      foto("F2", 1010),
      foto("AJENA", 1005, "555@lid"),
      mensaje("T2", 1200, { conversation: "Vendo casa" }),
      foto("DE-T2", 1195),
    ]);

    const envios = await armar("yo@s.whatsapp.net", inmueble, 1);

    expect(envios.map((envio) => envio.reenviar?.key.id)).toEqual(["T1", "F1", "F2", undefined]);
    expect(envios.at(-1)?.texto).toContain("Ana Asesora\nWhatsApp: +584141112233\nGrupo: Colegas, 07/12/2026");
  });

  it("sin el mensaje original manda el resumen", async () => {
    const { armar } = preparar();

    const envios = await armar("yo@s.whatsapp.net", inmueble, 1);

    expect(envios).toHaveLength(1);
    expect(envios[0]?.texto).toContain("Terreno en venta");
  });

  it("exige sus dependencias", () => {
    expect(() => crearArmadorResultados({} as never)).toThrow("obligatorios");
  });

  it("acepta varias zonas y descarta lo menor al metraje mínimo", () => {
    const filtros = { zona: "Centro, Zona industrial, Av Lara, Naguanagua", metrajeMinimo: 2000 };

    expect(puntuarInmueble(inmueble, filtros)).toBe(40);
    expect(puntuarInmueble({ ...inmueble, metrajeM2: 1500 }, filtros)).toBeNull();
  });
});
