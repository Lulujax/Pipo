export const UMBRAL_SILENCIO_MS = 3 * 60 * 60 * 1000;

export interface EstadoActividad {
  conectado: boolean;
  ultimoMensajeMs: number | null;
  conectadoDesdeMs: number | null;
}

export interface RastreadorActividad {
  registrarConexion(abierta: boolean, ahoraMs: number): void;
  registrarMensaje(ahoraMs: number): void;
  estado(): EstadoActividad;
  haySilencio(ahoraMs: number, umbralMs?: number): boolean;
}

function validarMomento(ahoraMs: number): void {
  if (!Number.isFinite(ahoraMs) || ahoraMs < 0) {
    throw new Error("El momento debe ser un número válido");
  }
}

export function crearRastreadorActividad(): RastreadorActividad {
  const estadoActual: EstadoActividad = { conectado: false, ultimoMensajeMs: null, conectadoDesdeMs: null };

  return {
    registrarConexion(abierta, ahoraMs) {
      validarMomento(ahoraMs);
      estadoActual.conectado = abierta;
      estadoActual.conectadoDesdeMs = abierta ? ahoraMs : null;
    },
    registrarMensaje(ahoraMs) {
      validarMomento(ahoraMs);
      estadoActual.ultimoMensajeMs = ahoraMs;
    },
    estado: () => ({ ...estadoActual }),
    haySilencio(ahoraMs, umbralMs = UMBRAL_SILENCIO_MS) {
      validarMomento(ahoraMs);
      if (!Number.isFinite(umbralMs) || umbralMs <= 0) {
        throw new Error("El umbral de silencio debe ser un número positivo");
      }
      if (!estadoActual.conectado || estadoActual.conectadoDesdeMs === null) {
        return false;
      }
      const referencia = Math.max(estadoActual.conectadoDesdeMs, estadoActual.ultimoMensajeMs ?? 0);
      return ahoraMs - referencia > umbralMs;
    },
  };
}
