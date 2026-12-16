import type { WAMessage } from "baileys";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { abrirBaseDatos } from "../src/datos/baseDatos.js";
import { crearRepositorioContactos, type RepositorioContactos } from "../src/datos/repositorioContactos.js";
import { crearRepositorioGrupos } from "../src/datos/repositorioGrupos.js";
import type { InmuebleGuardado } from "../src/datos/repositorioInmuebles.js";
import { crearRepositorioMensajes, type RepositorioMensajes } from "../src/datos/repositorioMensajes.js";
import type { Multimedia } from "../src/envio/colaEnvio.js";
import { crearArmadorResultados } from "../src/respuestas/armadorResultados.js";
import { crearResolutorContacto, crearVcard, recordarTelefonos, type ResolutorContacto } from "../src/respuestas/fichaContacto.js";

const REMITENTE = "999000@lid";
const TELEFONO = "584141112233";
const CHAT = "yo@s.whatsapp.net";

function mensaje(id: string, segundos: number, contenido: object, participant = REMITENTE): WAMessage {
  return {
    key: { id, remoteJid: "1@g.us", fromMe: false, participant },
    messageTimestamp: segundos,
    pushName: "Ana Perfil",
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

let repositorio: RepositorioMensajes;
let contactos: RepositorioContactos;
let telefonoDeLid: ReturnType<typeof vi.fn<(lid: string) => Promise<string | null>>>;
let resolverContacto: ResolutorContacto;

beforeEach(() => {
  const baseDatos = abrirBaseDatos(":memory:");
  crearRepositorioGrupos(baseDatos).activar(["1@g.us"]);
  repositorio = crearRepositorioMensajes(baseDatos);
  contactos = crearRepositorioContactos(baseDatos);
  telefonoDeLid = vi.fn(async () => TELEFONO);
  resolverContacto = crearResolutorContacto({ repositorio, contactos, telefonoDeLid, numeroPropio: () => "584160000000" });
});

describe("armador de resultados", () => {
  const descargar = async (original: WAMessage): Promise<Multimedia> => ({
    clase: "imagen",
    contenido: Buffer.from(original.key.id ?? ""),
  });

  it("envía la descripción tal cual, sus fotos en orden, quién lo compartió y la ficha", async () => {
    repositorio.guardar([
      foto("F1", 990),
      mensaje("T1", 1000, { conversation: "Vendo terreno 2500 m2" }),
      foto("F2", 1010),
      foto("AJENA", 1005, "555@lid"),
      mensaje("T2", 1200, { conversation: "Vendo casa" }),
      foto("DE-T2", 1195),
    ]);

    const envios = await crearArmadorResultados({ repositorio, resolverContacto, descargar })(
      CHAT,
      { ...inmueble, otrosGrupos: 2 },
      1,
    );

    expect(envios[0]).toEqual({ chat: CHAT, texto: "Vendo terreno 2500 m2", textoAjeno: true });
    expect(envios.slice(1, 3).map((envio) => envio.multimedia?.contenido.toString())).toEqual(["F1", "F2"]);
    expect(envios[3]?.texto).toBe(
      "*Lo compartió en el grupo:*\nAna Perfil\nWhatsApp: +584141112233\nGrupo: Colegas, 07/12/2026\nTambién está en 2 grupos más.",
    );
    expect(envios[4]?.ficha).toEqual({ nombre: "Ana Perfil", telefono: TELEFONO });
    expect(envios).toHaveLength(5);
  });

  it("si la publicación es una foto con texto también envía esa foto, y avisa cuántas faltaron", async () => {
    repositorio.guardar([
      mensaje("T1", 1000, { imageMessage: { mimetype: "image/jpeg", caption: "Vendo terreno 2500 m2" } }),
      foto("F2", 1010),
    ]);
    const armar = crearArmadorResultados({
      repositorio,
      resolverContacto,
      descargar: async (original) => {
        if (original.key.id === "F2") {
          throw new Error("410");
        }
        return descargar(original);
      },
    });

    const envios = await armar(CHAT, inmueble, 1);

    expect(envios.map((envio) => envio.multimedia?.contenido.toString() ?? envio.texto.split("\n")[0])).toEqual([
      "Vendo terreno 2500 m2",
      "T1",
      "Una foto de este inmueble ya no está disponible en WhatsApp. Puedes pedírsela al asesor.",
      "*Lo compartió en el grupo:*",
      "ficha de contacto",
    ]);
  });

  it("sin el mensaje original manda el resumen con su ficha, y sin contacto falla", async () => {
    const armar = crearArmadorResultados({ repositorio, resolverContacto, descargar });

    const envios = await armar(CHAT, { ...inmueble, contactoRemitente: TELEFONO }, 1);

    expect(envios[0]?.texto).toContain("Terreno en venta");
    expect(envios.at(-1)?.ficha).toEqual({ nombre: "Asesor", telefono: TELEFONO });
    await expect(armar(CHAT, inmueble, 1)).rejects.toThrow("contacto");
  });

  it("exige sus dependencias", () => {
    expect(() => crearArmadorResultados({} as never)).toThrow("obligatorios");
    expect(() => crearResolutorContacto({} as never)).toThrow("obligatorios");
  });
});

describe("contacto del asesor", () => {
  beforeEach(() => {
    repositorio.guardar([mensaje("T1", 1000, { conversation: "Vendo terreno 2500 m2" })]);
  });

  it("prefiere el nombre guardado en la agenda, luego el de la publicación y luego el del perfil", async () => {
    expect((await resolverContacto(inmueble))?.principal.nombre).toBe("Ana Perfil");
    expect((await resolverContacto({ ...inmueble, nombreContacto: "Ana Pérez" }))?.principal.nombre).toBe("Ana Pérez");

    contactos.guardar([{ id: REMITENTE, name: "Ana Century" }]);
    expect((await resolverContacto({ ...inmueble, nombreContacto: "Ana Pérez" }))?.principal.nombre).toBe("Ana Century");
  });

  it("si la publicación trae otro teléfono manda dos fichas y la principal es de quien la compartió", async () => {
    const contacto = await resolverContacto({ ...inmueble, telefonoContacto: "0412-9998877", nombreContacto: "Luisa" });

    expect(contacto).toEqual({
      principal: { telefono: TELEFONO, nombre: "Ana Perfil" },
      secundaria: { telefono: "584129998877", nombre: "Luisa" },
      remitenteConocido: true,
    });
  });

  it("si WhatsApp no da el número usa el de la publicación, y sin ninguno devuelve null", async () => {
    telefonoDeLid.mockRejectedValue(new Error("sin conexión"));

    expect(await resolverContacto({ ...inmueble, telefonoContacto: "0412-9998877" })).toEqual({
      principal: { telefono: "584129998877", nombre: "Asesor" },
      secundaria: null,
      remitenteConocido: false,
    });
    expect(await resolverContacto(inmueble)).toBeNull();
  });

  it("sin conexión sigue teniendo el contacto que guardó mientras estaba conectado", async () => {
    expect(await recordarTelefonos(repositorio, contactos, telefonoDeLid)).toBe(1);
    expect(await recordarTelefonos(repositorio, contactos, telefonoDeLid)).toBe(0);
    telefonoDeLid.mockResolvedValue(null);

    expect((await resolverContacto(inmueble))?.principal.telefono).toBe(TELEFONO);
  });

  it("recuerda el teléfono de un código interno para no volver a preguntarlo", async () => {
    await resolverContacto(inmueble);
    await resolverContacto(inmueble);

    expect(telefonoDeLid).toHaveBeenCalledTimes(1);
  });
});

describe("crearVcard", () => {
  it("arma la ficha con el número para escribirle y escapa caracteres especiales", () => {
    const vcard = crearVcard({ nombre: "Pérez, Ana; C21\nValencia", telefono: TELEFONO });

    expect(vcard).toContain("FN:Pérez\\, Ana\\; C21 Valencia");
    expect(vcard).toContain("waid=584141112233:+584141112233");
    expect(() => crearVcard({ nombre: "Ana", telefono: "123" })).toThrow("válido");
  });
});

describe("repositorio de contactos", () => {
  it("guarda personas, ignora grupos y no pierde el nombre guardado al llegar el de perfil", () => {
    contactos.guardar([
      { id: `${TELEFONO}@s.whatsapp.net`, name: "Ana Century" },
      { id: `${TELEFONO}@s.whatsapp.net`, notify: "anita" },
      { id: "1@g.us", name: "Colegas" },
      { id: "584120000000@s.whatsapp.net", name: "+58 412 0000000" },
    ]);

    expect(contactos.buscarNombres(TELEFONO)).toEqual({ guardado: "Ana Century", perfil: "anita" });
    expect(contactos.contarConNombreGuardado()).toBe(1);
    expect(() => contactos.buscarNombres("abc")).toThrow("dígitos");
    expect(() => contactos.guardar(null as never)).toThrow("lista");
  });
});
