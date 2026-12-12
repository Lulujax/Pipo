import { describe, expect, it } from "vitest";
import {
  esChatDeAgente,
  extraerTelefonoDeJid,
  resolverTelefonoRemitente,
  type ClaveMensaje,
} from "../src/whatsapp/contactos.js";

const NUMERO_AGENTE = "584141234567";

function crearClave(campos: Partial<ClaveMensaje>): ClaveMensaje {
  return { id: "ABC", ...campos } as ClaveMensaje;
}

describe("extraerTelefonoDeJid", () => {
  it("devuelve los dígitos de un JID de persona", () => {
    expect(extraerTelefonoDeJid("584141234567@s.whatsapp.net")).toBe("584141234567");
  });

  it("quita el sufijo de dispositivo", () => {
    expect(extraerTelefonoDeJid("584141234567:12@s.whatsapp.net")).toBe("584141234567");
  });

  it("devuelve null con LID, grupo, vacío o indefinido", () => {
    expect(extraerTelefonoDeJid("123456789@lid")).toBeNull();
    expect(extraerTelefonoDeJid("120363@g.us")).toBeNull();
    expect(extraerTelefonoDeJid("")).toBeNull();
    expect(extraerTelefonoDeJid(undefined)).toBeNull();
    expect(extraerTelefonoDeJid("abc@s.whatsapp.net")).toBeNull();
  });
});

describe("resolverTelefonoRemitente", () => {
  it("usa participantAlt cuando el participante viene como LID", () => {
    const clave = crearClave({
      participant: "999@lid",
      participantAlt: "584121112233@s.whatsapp.net",
    });
    expect(resolverTelefonoRemitente(clave)).toBe("584121112233");
  });

  it("usa participantPn si participantAlt no existe", () => {
    const clave = crearClave({
      participant: "999@lid",
      participantPn: "584120001111@s.whatsapp.net",
    });
    expect(resolverTelefonoRemitente(clave)).toBe("584120001111");
  });

  it("usa participant cuando ya es un JID de teléfono", () => {
    const clave = crearClave({ participant: "584245556677@s.whatsapp.net" });
    expect(resolverTelefonoRemitente(clave)).toBe("584245556677");
  });

  it("devuelve null si solo hay LID", () => {
    const clave = crearClave({ participant: "999@lid" });
    expect(resolverTelefonoRemitente(clave)).toBeNull();
  });

  it("devuelve null si no hay ningún campo de participante", () => {
    expect(resolverTelefonoRemitente(crearClave({}))).toBeNull();
  });

  it("lanza error si la clave no es un objeto válido", () => {
    expect(() => resolverTelefonoRemitente(null as unknown as ClaveMensaje)).toThrow(
      "clave del mensaje",
    );
  });
});

describe("esChatDeAgente", () => {
  it("acepta el chat privado con remoteJid de la agente", () => {
    const clave = crearClave({ remoteJid: `${NUMERO_AGENTE}@s.whatsapp.net` });
    expect(esChatDeAgente(clave, NUMERO_AGENTE)).toBe(true);
  });

  it("acepta cuando remoteJid es LID pero remoteJidAlt es la agente", () => {
    const clave = crearClave({
      remoteJid: "777@lid",
      remoteJidAlt: `${NUMERO_AGENTE}@s.whatsapp.net`,
    });
    expect(esChatDeAgente(clave, NUMERO_AGENTE)).toBe(true);
  });

  it("rechaza otro número", () => {
    const clave = crearClave({ remoteJid: "584149998888@s.whatsapp.net" });
    expect(esChatDeAgente(clave, NUMERO_AGENTE)).toBe(false);
  });

  it("rechaza un grupo aunque el participante sea la agente", () => {
    const clave = crearClave({
      remoteJid: "120363@g.us",
      participant: `${NUMERO_AGENTE}@s.whatsapp.net`,
      remoteJidAlt: `${NUMERO_AGENTE}@s.whatsapp.net`,
    });
    expect(esChatDeAgente(clave, NUMERO_AGENTE)).toBe(false);
  });

  it("rechaza si no hay remoteJid", () => {
    expect(esChatDeAgente(crearClave({}), NUMERO_AGENTE)).toBe(false);
  });

  it("lanza error si el número de la agente no son dígitos", () => {
    expect(() => esChatDeAgente(crearClave({}), "")).toThrow("solo dígitos");
    expect(() => esChatDeAgente(crearClave({}), "+58 414")).toThrow("solo dígitos");
  });
});
