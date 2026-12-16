const PATRON_TELEFONO = /\+?\d[\d\s().-]{7,}\d/;
const CODIGO_VENEZUELA = "58";
const MIN_DIGITOS = 10;
const MAX_DIGITOS = 15;

export function normalizarTelefono(texto: string | null | undefined): string | null {
  if (typeof texto !== "string") {
    return null;
  }
  const encontrado = PATRON_TELEFONO.exec(texto)?.[0];
  if (encontrado === undefined) {
    return null;
  }
  const digitos = encontrado.replace(/\D/g, "").replace(/^00/, "");
  if (digitos.length === 11 && digitos.startsWith("0")) {
    return `${CODIGO_VENEZUELA}${digitos.slice(1)}`;
  }
  if (digitos.length === 10 && /^[24]/.test(digitos)) {
    return `${CODIGO_VENEZUELA}${digitos}`;
  }
  return digitos.length >= MIN_DIGITOS && digitos.length <= MAX_DIGITOS && !digitos.startsWith("0") ? digitos : null;
}
