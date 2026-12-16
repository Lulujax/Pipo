import { normalizeMessageContent, proto, type WAMessage } from "baileys";
import type Database from "better-sqlite3";
import { pareceInmueble } from "../busqueda/pareceInmueble.js";
import { SUFIJO_JID_GRUPO } from "../whatsapp/contactos.js";
import { calcularFechaPublicacion, extraerTextoMensaje } from "../whatsapp/manejadorGrupos.js";

export const MAX_INTENTOS_LECTURA = 3;

export const VENTANA_FOTOS_MS = 5 * 60 * 1000;

export interface MensajesCercanos {
  fotos: WAMessage[];
  textos: WAMessage[];
}

export interface RepositorioMensajes {
  buscarOriginal(idMensaje: string): WAMessage | null;
  buscarCercanos(original: WAMessage): MensajesCercanos;
  guardar(mensajes: readonly WAMessage[]): number;
  listarPendientes(): WAMessage[];
  contarPendientes(): number;
  marcarLeido(idMensaje: string): void;
  registrarFallo(idMensaje: string): void;
  borrarDeGruposNoActivados(): number;
  buscarPublicacionDe(idMensaje: string): string;
  listarRemitentesOcultos(): string[];
  borrar(idMensaje: string): boolean;
  editarTexto(idMensaje: string, textoNuevo: string): boolean;
  marcarBaja(idMensaje: string, fecha: string): void;
}

const CONDICION_PENDIENTE = `
  leido = 0 AND intentos < ${MAX_INTENTOS_LECTURA}
  AND idGrupo IN (SELECT idGrupo FROM grupos_activos)
  AND publicadoEn >= ?
`;

interface FilaMensaje {
  idMensaje: string;
  clave: string;
  contenido: Buffer;
}

function restaurarMensaje(fila: FilaMensaje): WAMessage {
  const mensaje = proto.WebMessageInfo.decode(fila.contenido) as unknown as WAMessage;
  mensaje.key = JSON.parse(fila.clave) as WAMessage["key"];
  return mensaje;
}

function remitenteDe(mensaje: WAMessage): string {
  return mensaje.key.participant ?? mensaje.participant ?? (mensaje.key.fromMe ? "yo" : "");
}

function tieneMultimedia(mensaje: WAMessage): boolean {
  const contenido = normalizeMessageContent(mensaje.message);
  return Boolean(contenido?.imageMessage ?? contenido?.videoMessage);
}

export function crearRepositorioMensajes(
  baseDatos: Database.Database,
  obtenerFechaMinima: () => string | null = () => null,
): RepositorioMensajes {
  const fechaMinima = (): string => obtenerFechaMinima() ?? "";

  const insertar = baseDatos.prepare(
    "INSERT OR IGNORE INTO mensajes_grupo (idMensaje, idGrupo, clave, contenido, publicadoEn) VALUES (?, ?, ?, ?, ?)",
  );

  const insertarFoto = baseDatos.prepare(
    "INSERT OR IGNORE INTO fotos_grupo (idMensaje, idGrupo, clave, contenido, publicadoEn) VALUES (?, ?, ?, ?, ?)",
  );

  const estaActivo = baseDatos.prepare("SELECT 1 FROM grupos_activos WHERE idGrupo = ?");

  const guardarUno = (mensaje: WAMessage): number => {
    const idMensaje = mensaje?.key?.id;
    const idGrupo = mensaje?.key?.remoteJid;
    const conTexto = extraerTextoMensaje(mensaje) !== null;
    const conFoto = tieneMultimedia(mensaje);
    if (!idMensaje || !idGrupo?.endsWith(SUFIJO_JID_GRUPO) || (!conTexto && !conFoto)) {
      return 0;
    }
    if (estaActivo.get(idGrupo) === undefined) {
      return 0;
    }
    const clave = { ...mensaje.key, participant: mensaje.key.participant ?? mensaje.participant };
    const contenido = Buffer.from(proto.WebMessageInfo.encode(mensaje).finish());
    const publicadoEn = calcularFechaPublicacion(mensaje, new Date());
    const valores = [idMensaje, idGrupo, JSON.stringify(clave), contenido, publicadoEn] as const;
    if (conFoto) {
      insertarFoto.run(...valores);
    }
    return conTexto ? insertar.run(...valores).changes : 0;
  };

  const buscarEnRango = (tabla: "mensajes_grupo" | "fotos_grupo", original: WAMessage): WAMessage[] => {
    const centro = Date.parse(calcularFechaPublicacion(original, new Date()));
    const filas = baseDatos
      .prepare(
        `SELECT idMensaje, clave, contenido FROM ${tabla} WHERE idGrupo = ? AND publicadoEn BETWEEN ? AND ?`,
      )
      .all(
        original.key.remoteJid,
        new Date(centro - VENTANA_FOTOS_MS).toISOString(),
        new Date(centro + VENTANA_FOTOS_MS).toISOString(),
      ) as FilaMensaje[];
    return filas
      .map(restaurarMensaje)
      .filter((mensaje) => mensaje.key.id !== original.key.id && remitenteDe(mensaje) === remitenteDe(original));
  };

  const borrarDeGruposNoActivados = (): number =>
    baseDatos.transaction(() => {
      const condicion = "idGrupo NOT IN (SELECT idGrupo FROM grupos_activos)";
      const mensajes = baseDatos.prepare(`DELETE FROM mensajes_grupo WHERE ${condicion}`).run().changes;
      const fotos = baseDatos.prepare(`DELETE FROM fotos_grupo WHERE ${condicion}`).run().changes;
      return mensajes + fotos;
    })();

  const buscarEn = (tabla: "mensajes_grupo" | "fotos_grupo", idMensaje: string): WAMessage | null => {
    const fila = baseDatos.prepare(`SELECT idMensaje, clave, contenido FROM ${tabla} WHERE idMensaje = ?`).get(idMensaje) as
      | FilaMensaje
      | undefined;
    return fila === undefined ? null : restaurarMensaje(fila);
  };

  const buscarPublicacionDe = (idMensaje: string): string => {
    if (buscarEn("mensajes_grupo", idMensaje) !== null) {
      return idMensaje;
    }
    const foto = buscarEn("fotos_grupo", idMensaje);
    if (foto === null) {
      return idMensaje;
    }
    const distancia = (mensaje: WAMessage): number => Math.abs(Number(mensaje.messageTimestamp) - Number(foto.messageTimestamp));
    const masCercana = buscarEnRango("mensajes_grupo", foto)
      .filter((mensaje) => pareceInmueble(extraerTextoMensaje(mensaje) ?? ""))
      .sort((primero, segundo) => distancia(primero) - distancia(segundo))[0];
    return masCercana?.key.id ?? idMensaje;
  };

  const borrar = (idMensaje: string): boolean =>
    baseDatos.transaction(() =>
      ["mensajes_grupo", "fotos_grupo", "inmuebles"].reduce(
        (total, tabla) => total + baseDatos.prepare(`DELETE FROM ${tabla} WHERE idMensaje = ?`).run(idMensaje).changes,
        0,
      ),
    )() > 0;

  const editarTexto = (idMensaje: string, textoNuevo: string): boolean => {
    if (typeof textoNuevo !== "string" || textoNuevo.trim().length === 0) {
      throw new Error("El texto nuevo de la publicación no puede estar vacío");
    }
    const mensaje = buscarEn("mensajes_grupo", idMensaje);
    if (mensaje === null) {
      return false;
    }
    const imagen = normalizeMessageContent(mensaje.message)?.imageMessage;
    mensaje.message = imagen ? { imageMessage: { ...imagen, caption: textoNuevo } } : { conversation: textoNuevo };
    const contenido = Buffer.from(proto.WebMessageInfo.encode(mensaje).finish());
    baseDatos.transaction(() => {
      baseDatos
        .prepare("UPDATE mensajes_grupo SET contenido = ?, leido = 0, intentos = 0 WHERE idMensaje = ?")
        .run(contenido, idMensaje);
      baseDatos.prepare("DELETE FROM inmuebles WHERE idMensaje = ?").run(idMensaje);
    })();
    return true;
  };

  const listarRemitentesOcultos = (): string[] =>
    (
      baseDatos
        .prepare(
          `SELECT DISTINCT json_extract(clave, '$.participant') AS remitente FROM mensajes_grupo
           WHERE remitente LIKE '%@lid' AND NOT EXISTS (
             SELECT 1 FROM contactos WHERE contactos.lid = remitente AND contactos.telefono IS NOT NULL
           )`,
        )
        .all() as { remitente: string }[]
    ).map((fila) => fila.remitente);

  return {
    listarRemitentesOcultos,
    buscarPublicacionDe,
    borrar,
    editarTexto,
    marcarBaja: (idMensaje, fecha) => {
      if (idMensaje.trim().length === 0 || Number.isNaN(Date.parse(fecha))) {
        throw new Error("La baja necesita un id de mensaje y una fecha válida");
      }
      baseDatos
        .prepare(
          "INSERT INTO bajas (idMensaje, fecha) VALUES (?, ?) ON CONFLICT (idMensaje) DO UPDATE SET fecha = max(fecha, excluded.fecha)",
        )
        .run(idMensaje, fecha);
    },
    borrarDeGruposNoActivados,
    buscarOriginal: (idMensaje) => buscarEn("mensajes_grupo", idMensaje),
    buscarCercanos: (original) => ({
      fotos: buscarEnRango("fotos_grupo", original),
      textos: buscarEnRango("mensajes_grupo", original),
    }),
    guardar: (mensajes) => {
      if (!Array.isArray(mensajes)) {
        throw new Error("Los mensajes a guardar deben ser una lista");
      }
      return baseDatos.transaction(() => mensajes.reduce((total, mensaje) => total + guardarUno(mensaje), 0))();
    },
    listarPendientes: () =>
      (
        baseDatos
          .prepare(
            `SELECT idMensaje, clave, contenido FROM mensajes_grupo WHERE ${CONDICION_PENDIENTE} ORDER BY publicadoEn DESC`,
          )
          .all(fechaMinima()) as FilaMensaje[]
      ).map(restaurarMensaje),
    contarPendientes: () =>
      (baseDatos.prepare(`SELECT COUNT(*) AS total FROM mensajes_grupo WHERE ${CONDICION_PENDIENTE}`).get(fechaMinima()) as { total: number }).total,
    marcarLeido: (idMensaje) => {
      baseDatos.prepare("UPDATE mensajes_grupo SET leido = 1 WHERE idMensaje = ?").run(idMensaje);
    },
    registrarFallo: (idMensaje) => {
      baseDatos.prepare("UPDATE mensajes_grupo SET intentos = intentos + 1 WHERE idMensaje = ?").run(idMensaje);
    },
  };
}
