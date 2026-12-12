const LONGITUD_PREFIJO_TELEFONO = 5;
const LONGITUD_SUFIJO_TELEFONO = 2;
const LONGITUD_MINIMA_PARCIAL = LONGITUD_PREFIJO_TELEFONO + LONGITUD_SUFIJO_TELEFONO + 1;

export interface DescripcionTexto {
  largo: number;
}

export function enmascararTelefono(telefono: string): string {
  if (typeof telefono !== "string") {
    throw new Error("El teléfono debe ser una cadena de texto");
  }

  const limpio = telefono.trim();
  if (limpio.length === 0) {
    throw new Error("El teléfono no puede estar vacío");
  }

  if (!/^[\d\s+\-()]+$/.test(limpio)) {
    throw new Error("El teléfono contiene caracteres inválidos");
  }

  const digitos = limpio.replace(/\D/g, "");
  if (digitos.length === 0) {
    throw new Error("El teléfono no contiene dígitos");
  }

  const resultado =
    digitos.length >= LONGITUD_MINIMA_PARCIAL
      ? `${digitos.slice(0, LONGITUD_PREFIJO_TELEFONO)}${"*".repeat(
          digitos.length - LONGITUD_PREFIJO_TELEFONO - LONGITUD_SUFIJO_TELEFONO,
        )}${digitos.slice(-LONGITUD_SUFIJO_TELEFONO)}`
      : "*".repeat(digitos.length);

  if (!resultado.includes("*") || resultado === digitos) {
    throw new Error("No se pudo enmascarar el teléfono de forma segura");
  }

  return resultado;
}

export function enmascararJid(jid: string): string {
  if (typeof jid !== "string") {
    throw new Error("El JID debe ser una cadena de texto");
  }

  const limpio = jid.trim();
  if (limpio.length === 0) {
    throw new Error("El JID no puede estar vacío");
  }

  const partes = limpio.split("@");
  if (partes.length !== 2) {
    throw new Error("El JID debe tener el formato usuario@dominio");
  }

  const usuario = partes[0];
  const dominio = partes[1];
  if (!usuario || !dominio) {
    throw new Error("El JID debe incluir usuario y dominio");
  }

  const parteBase = usuario.split(":")[0];
  if (!parteBase || !/^\d+$/.test(parteBase)) {
    throw new Error("El JID debe contener un identificador numérico");
  }

  return `${enmascararTelefono(parteBase)}@${dominio}`;
}

export function describirTexto(texto: string): DescripcionTexto {
  if (typeof texto !== "string") {
    throw new Error("El texto a describir debe ser una cadena");
  }

  return { largo: texto.length };
}
