import { normalizeMessageContent, WAMessageStubType, type WAMessage, type WAMessageUpdate } from "baileys";
import type { Logger } from "pino";
import { mensajeAvisaVenta, respuestaAvisaVenta } from "../busqueda/vendidos.js";
import type { RepositorioMensajes } from "../datos/repositorioMensajes.js";
import { logger as loggerPorDefecto } from "../logs/logger.js";
import { SUFIJO_JID_GRUPO } from "./contactos.js";
import { calcularFechaPublicacion, extraerTextoMensaje } from "./manejadorGrupos.js";

export interface DependenciasCambios {
  repositorio: Pick<RepositorioMensajes, "borrar" | "editarTexto" | "marcarBaja" | "buscarPublicacionDe">;
  estaActivo: (idGrupo: string) => boolean;
  quitarDeBusquedas: (idMensaje: string) => void;
  logger?: Logger;
}

export interface VigilanteCambios {
  alGuardar(mensajes: readonly WAMessage[]): void;
  alActualizar(cambios: readonly WAMessageUpdate[]): void;
}

function idMensajeCitado(mensaje: WAMessage): string | null {
  const contenido = normalizeMessageContent(mensaje.message);
  return (
    contenido?.extendedTextMessage?.contextInfo?.stanzaId ?? contenido?.imageMessage?.contextInfo?.stanzaId ?? null
  );
}

export function crearVigilanteCambios(dependencias: DependenciasCambios): VigilanteCambios {
  const { repositorio, estaActivo, quitarDeBusquedas, logger: registro = loggerPorDefecto } = dependencias;
  if (!repositorio || typeof estaActivo !== "function" || typeof quitarDeBusquedas !== "function") {
    throw new Error("repositorio, estaActivo y quitarDeBusquedas son obligatorios");
  }

  const borrar = (idMensaje: string): void => {
    if (repositorio.borrar(idMensaje)) {
      quitarDeBusquedas(idMensaje);
      registro.info({ idMensaje }, "mensaje borrado en WhatsApp: ya no se mostrará");
    }
  };

  const darDeBaja = (idMensaje: string, fecha: string): void => {
    const idPublicacion = repositorio.buscarPublicacionDe(idMensaje);
    repositorio.marcarBaja(idPublicacion, fecha);
    quitarDeBusquedas(idPublicacion);
    registro.info({ idMensaje: idPublicacion }, "un mensaje avisó que se vendió o alquiló: ya no se mostrará");
  };

  const esDeGrupoActivo = (idGrupo: string | null | undefined): boolean =>
    typeof idGrupo === "string" && idGrupo.endsWith(SUFIJO_JID_GRUPO) && estaActivo(idGrupo);

  const aplicarEdicion = (idMensaje: string, mensajeNuevo: WAMessage): void => {
    const textoNuevo = extraerTextoMensaje(mensajeNuevo);
    if (textoNuevo === null) {
      return;
    }
    if (respuestaAvisaVenta(textoNuevo) || mensajeAvisaVenta(textoNuevo)) {
      darDeBaja(idMensaje, new Date().toISOString());
      return;
    }
    if (repositorio.editarTexto(idMensaje, textoNuevo)) {
      registro.info({ idMensaje }, "publicación editada: la vuelvo a leer en la próxima búsqueda");
    }
  };

  return {
    alGuardar(mensajes) {
      for (const mensaje of mensajes) {
        const idMensaje = mensaje.key?.id;
        if (!idMensaje || !esDeGrupoActivo(mensaje.key.remoteJid)) {
          continue;
        }
        if (mensaje.messageStubType === WAMessageStubType.REVOKE) {
          borrar(idMensaje);
          continue;
        }
        const idCitado = idMensajeCitado(mensaje);
        if (idCitado !== null && respuestaAvisaVenta(extraerTextoMensaje(mensaje) ?? "")) {
          darDeBaja(idCitado, calcularFechaPublicacion(mensaje, new Date()));
        }
      }
    },
    alActualizar(cambios) {
      for (const { key, update } of cambios) {
        if (!key.id || !esDeGrupoActivo(key.remoteJid)) {
          continue;
        }
        if (update.messageStubType === WAMessageStubType.REVOKE) {
          borrar(key.id);
        } else if (update.message?.editedMessage) {
          aplicarEdicion(key.id, { key, message: update.message } as WAMessage);
        }
      }
    },
  };
}
