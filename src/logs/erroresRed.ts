const CODIGOS_DE_RED = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EPIPE",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
]);

export function esErrorDeRed(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const codigo = (error as Error & { code?: unknown }).code;
  if (typeof codigo === "string" && CODIGOS_DE_RED.has(codigo)) {
    return true;
  }
  return error.cause !== error && esErrorDeRed(error.cause);
}
