function buscarObjetoBalanceado(
  texto: string,
  indiceBusqueda: number,
): { inicio: number; bloque: string } | null {
  const inicio = texto.indexOf("{", indiceBusqueda);
  if (inicio === -1) {
    return null;
  }

  let profundidad = 0;
  let enCadena = false;
  let escapado = false;

  for (let indice = inicio; indice < texto.length; indice += 1) {
    const caracter = texto[indice];
    if (caracter === undefined) {
      break;
    }

    if (enCadena) {
      if (escapado) {
        escapado = false;
      } else if (caracter === "\\") {
        escapado = true;
      } else if (caracter === '"') {
        enCadena = false;
      }
      continue;
    }

    if (caracter === '"') {
      enCadena = true;
    } else if (caracter === "{") {
      profundidad += 1;
    } else if (caracter === "}") {
      profundidad -= 1;
      if (profundidad === 0) {
        return {
          inicio,
          bloque: texto.slice(inicio, indice + 1),
        };
      }
    }
  }

  return null;
}

function limpiarRespuestaIa(texto: string): string {
  return texto
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```(?:json)?/gi, "")
    .trim();
}

export function extraerJson(texto: string): Record<string, unknown> {
  if (typeof texto !== "string") {
    throw new Error("La respuesta de la IA debe ser una cadena de texto");
  }

  const limpio = limpiarRespuestaIa(texto);
  if (limpio.length === 0) {
    throw new Error("La respuesta de la IA está vacía después de limpiar etiquetas");
  }

  let indice = 0;
  while (indice < limpio.length) {
    const candidato = buscarObjetoBalanceado(limpio, indice);
    if (!candidato) {
      break;
    }

    try {
      const parseado: unknown = JSON.parse(candidato.bloque);
      if (typeof parseado === "object" && parseado !== null && !Array.isArray(parseado)) {
        return parseado as Record<string, unknown>;
      }
    } catch {
      indice = candidato.inicio + 1;
      continue;
    }

    indice = candidato.inicio + 1;
  }

  throw new Error("No se encontró un objeto JSON válido en la respuesta");
}
