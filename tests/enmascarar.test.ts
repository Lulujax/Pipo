import { describe, expect, it } from "vitest";
import {
  describirTexto,
  enmascararJid,
  enmascararTelefono,
} from "../src/logs/enmascarar.js";

describe("enmascararTelefono", () => {
  it("enmascara un teléfono estándar conservando los primeros 5 y últimos 2 dígitos", () => {
    expect(enmascararTelefono("584121234567")).toBe("58412*****67");
  });

  it("enmascara teléfonos con formato de guiones, espacios o signo más", () => {
    expect(enmascararTelefono("+58 412-1234567")).toBe("58412*****67");
  });

  it("enmascara completamente un número corto sin exponer dígitos", () => {
    expect(enmascararTelefono("12345")).toBe("*****");
    expect(enmascararTelefono("12")).toBe("**");
  });

  it("lanza error ante cadena vacía o caracteres inválidos", () => {
    expect(() => enmascararTelefono("")).toThrowError();
    expect(() => enmascararTelefono("   ")).toThrowError();
    expect(() => enmascararTelefono("58412abc67")).toThrowError();
    expect(() => enmascararTelefono("---")).toThrowError();
  });
});

describe("enmascararJid", () => {
  it("enmascara la parte numérica de un JID estándar de WhatsApp", () => {
    expect(enmascararJid("584121234567@s.whatsapp.net")).toBe(
      "58412*****67@s.whatsapp.net",
    );
  });

  it("enmascara la parte numérica de un JID LID corto o con dispositivo", () => {
    expect(enmascararJid("123@lid")).toBe("***@lid");
    expect(enmascararJid("584121234567:2@s.whatsapp.net")).toBe(
      "58412*****67@s.whatsapp.net",
    );
  });

  it("lanza error si el JID está vacío o no tiene formato válido", () => {
    expect(() => enmascararJid("")).toThrowError();
    expect(() => enmascararJid("sin-arroba")).toThrowError();
    expect(() => enmascararJid("usuario@s.whatsapp.net")).toThrowError();
    expect(() => enmascararJid("584121234567@")).toThrowError();
  });
});

describe("describirTexto", () => {
  it("devuelve solo el largo del texto sin incluir contenido", () => {
    expect(describirTexto("Galpón en Valencia")).toEqual({ largo: 18 });
    expect(describirTexto("")).toEqual({ largo: 0 });
  });
});
