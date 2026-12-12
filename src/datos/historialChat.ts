import type Database from "better-sqlite3";

export const MENSAJES_EN_HISTORIAL = 10;
export const MAX_CARACTERES_POR_MENSAJE = 300;

export type RolHistorial = "agente" | "pipo";

export interface MensajeHistorial {
  rol: RolHistorial;
  texto: string;
}

export interface HistorialChat {
  agregar(chat: string, rol: RolHistorial, texto: string): void;
  ultimos(chat: string): MensajeHistorial[];
}

function validarChat(chat: string): string {
  if (typeof chat !== "string" || chat.trim().length === 0) {
    throw new Error("El identificador de chat es obligatorio");
  }
  return chat.trim();
}

export function crearHistorialChat(baseDatos: Database.Database): HistorialChat {
  const insertar = baseDatos.prepare("INSERT INTO historial_chat (chat, rol, texto) VALUES (?, ?, ?)");
  const podar = baseDatos.prepare(
    "DELETE FROM historial_chat WHERE chat = ? AND id NOT IN (SELECT id FROM historial_chat WHERE chat = ? ORDER BY id DESC LIMIT ?)",
  );
  const leerUltimos = baseDatos.prepare("SELECT rol, texto FROM historial_chat WHERE chat = ? ORDER BY id DESC LIMIT ?");

  return {
    agregar(chat, rol, texto) {
      const chatValido = validarChat(chat);
      if (rol !== "agente" && rol !== "pipo") {
        throw new Error("El rol del historial debe ser agente o pipo");
      }
      const limpio = typeof texto === "string" ? texto.replace(/\s+/g, " ").trim() : "";
      if (limpio.length === 0) {
        throw new Error("El texto del historial no puede estar vacío");
      }
      insertar.run(chatValido, rol, limpio.slice(0, MAX_CARACTERES_POR_MENSAJE));
      podar.run(chatValido, chatValido, MENSAJES_EN_HISTORIAL * 2);
    },
    ultimos(chat) {
      const filas = leerUltimos.all(validarChat(chat), MENSAJES_EN_HISTORIAL) as MensajeHistorial[];
      return filas.reverse();
    },
  };
}
