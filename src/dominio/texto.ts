export function normalizarTexto(texto: string): string {
  if (typeof texto !== "string") {
    throw new Error("El texto a normalizar debe ser una cadena");
  }
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ\s?¿]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
