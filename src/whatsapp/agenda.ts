import type { WASocket } from "baileys";
import type { Logger } from "pino";
import type { RepositorioContactos } from "../datos/repositorioContactos.js";

export const COLECCION_AGENDA = "critical_unblock_low";

export interface SocketAgenda {
  authState: { keys: Pick<WASocket["authState"]["keys"], "set"> };
  resyncAppState: WASocket["resyncAppState"];
}

export async function pedirAgendaSiFalta(
  socket: SocketAgenda,
  contactos: Pick<RepositorioContactos, "contarConNombreGuardado">,
  registro: Logger,
): Promise<void> {
  const guardados = contactos.contarConNombreGuardado();
  if (guardados > 0) {
    registro.info({ contactosConNombre: guardados }, "agenda disponible para las fichas");
    return;
  }
  try {
    await socket.authState.keys.set({ "app-state-sync-version": { [COLECCION_AGENDA]: null } });
    await socket.resyncAppState([COLECCION_AGENDA], false);
    registro.info("agenda pedida a WhatsApp para las fichas");
  } catch (error) {
    registro.warn(
      { error: String(error) },
      "WhatsApp no entregó la agenda: las fichas usarán el nombre de la publicación o del perfil",
    );
  }
}
