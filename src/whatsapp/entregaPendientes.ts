import type { BinaryNode, WASocket } from "baileys";
import type { Logger } from "pino";

export const MS_SIN_PENDIENTES_PARA_PEDIR = 5000;
export const MS_ENTRE_REVISIONES = 2500;
export const MAX_PEDIDOS_DE_LOTE = 60;
export const TAMANO_LOTE_PENDIENTES = "100";

export interface EstadoPendientes {
  completo: boolean;
  ultimoPendienteMs: number;
  pedidos: number;
}

export function debePedirOtroLote(estado: EstadoPendientes, ahoraMs: number): boolean {
  if (!Number.isFinite(ahoraMs) || !Number.isFinite(estado.ultimoPendienteMs)) {
    throw new Error("Los tiempos para revisar pendientes deben ser números válidos");
  }
  return (
    !estado.completo &&
    estado.pedidos < MAX_PEDIDOS_DE_LOTE &&
    ahoraMs - estado.ultimoPendienteMs >= MS_SIN_PENDIENTES_PARA_PEDIR
  );
}

export function instalarEntregaPendientes(socket: WASocket, registro: Logger): () => void {
  const estado: EstadoPendientes = { completo: false, ultimoPendienteMs: Date.now(), pedidos: 0 };
  let revision: ReturnType<typeof setInterval> | null = null;

  const detenerRevision = (): void => {
    if (revision !== null) {
      clearInterval(revision);
      revision = null;
    }
  };

  const anotarPendiente = (nodo: BinaryNode): void => {
    if (nodo.attrs?.["offline"] !== undefined) {
      estado.ultimoPendienteMs = Date.now();
    }
  };

  const pedirLote = async (): Promise<void> => {
    estado.pedidos += 1;
    estado.ultimoPendienteMs = Date.now();
    registro.info({ pedido: estado.pedidos }, "pidiendo a WhatsApp el siguiente lote de mensajes pendientes");
    await socket.sendNode({
      tag: "ib",
      attrs: {},
      content: [{ tag: "offline_batch", attrs: { count: TAMANO_LOTE_PENDIENTES } }],
    });
  };

  socket.ws.on("CB:message", anotarPendiente);
  socket.ws.on("CB:notification", anotarPendiente);
  socket.ws.on("CB:receipt", anotarPendiente);

  socket.ws.on("CB:status", (nodo: BinaryNode) => {
    void socket.sendMessageAck(nodo).catch((error: unknown) => {
      registro.warn({ error: String(error) }, "no se pudo confirmar un aviso de estado");
    });
  });

  socket.ws.on("CB:ib,,offline", () => {
    estado.completo = true;
    detenerRevision();
    registro.info({ pedidos: estado.pedidos }, "WhatsApp terminó de entregar los mensajes pendientes");
  });

  socket.ws.on("CB:ib,,offline_preview", () => {
    estado.ultimoPendienteMs = Date.now();
    detenerRevision();
    revision = setInterval(() => {
      if (estado.completo || estado.pedidos >= MAX_PEDIDOS_DE_LOTE) {
        detenerRevision();
        return;
      }
      if (debePedirOtroLote(estado, Date.now())) {
        void pedirLote().catch((error: unknown) => {
          registro.warn({ error: String(error) }, "no se pudo pedir el lote de pendientes");
        });
      }
    }, MS_ENTRE_REVISIONES);
  });

  return detenerRevision;
}
