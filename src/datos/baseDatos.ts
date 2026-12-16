import { mkdirSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const SQL_CREAR_TABLA_INMUEBLES = `
  CREATE TABLE IF NOT EXISTS inmuebles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tipo TEXT NOT NULL,
    operacion TEXT NOT NULL,
    zona TEXT NOT NULL,
    metrajeM2 REAL,
    precio REAL,
    moneda TEXT NOT NULL,
    habitaciones INTEGER,
    banos INTEGER,
    telefonoContacto TEXT,
    descripcion TEXT NOT NULL,
    idMensaje TEXT NOT NULL UNIQUE,
    idGrupo TEXT NOT NULL,
    nombreGrupo TEXT NOT NULL,
    contactoRemitente TEXT NOT NULL,
    rutaFoto TEXT,
    publicadoEn TEXT NOT NULL
  )
`;

const SQL_CREAR_TABLA_GRUPOS_ACTIVOS = `
  CREATE TABLE IF NOT EXISTS grupos_activos (
    idGrupo TEXT PRIMARY KEY
  )
`;

const SQL_CREAR_TABLA_MENSAJES_GRUPO = `
  CREATE TABLE IF NOT EXISTS mensajes_grupo (
    idMensaje TEXT PRIMARY KEY,
    idGrupo TEXT NOT NULL,
    clave TEXT NOT NULL,
    contenido BLOB NOT NULL,
    publicadoEn TEXT NOT NULL,
    leido INTEGER NOT NULL DEFAULT 0,
    intentos INTEGER NOT NULL DEFAULT 0
  )
`;

const SQL_CREAR_TABLA_FOTOS_GRUPO = `
  CREATE TABLE IF NOT EXISTS fotos_grupo (
    idMensaje TEXT PRIMARY KEY,
    idGrupo TEXT NOT NULL,
    clave TEXT NOT NULL,
    contenido BLOB NOT NULL,
    publicadoEn TEXT NOT NULL
  )
`;

const SQL_CREAR_TABLA_SESIONES_BUSQUEDA = `
  CREATE TABLE IF NOT EXISTS sesiones_busqueda (
    chat TEXT PRIMARY KEY,
    filtros TEXT,
    resultados TEXT NOT NULL,
    posicion INTEGER NOT NULL,
    cantidad INTEGER NOT NULL
  )
`;

const SQL_CREAR_TABLA_HISTORIAL_CHAT = `
  CREATE TABLE IF NOT EXISTS historial_chat (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat TEXT NOT NULL,
    rol TEXT NOT NULL,
    texto TEXT NOT NULL
  )
`;

const SQL_CREAR_TABLA_BAJAS = `
  CREATE TABLE IF NOT EXISTS bajas (
    idMensaje TEXT PRIMARY KEY,
    fecha TEXT NOT NULL
  )
`;

const SQL_CREAR_TABLA_CONTACTOS = `
  CREATE TABLE IF NOT EXISTS contactos (
    jid TEXT PRIMARY KEY,
    lid TEXT,
    telefono TEXT,
    nombreGuardado TEXT,
    nombrePerfil TEXT
  )
`;

const SQL_CREAR_INDICE_CANDIDATOS = `
  CREATE INDEX IF NOT EXISTS idx_inmuebles_tipo_operacion_fecha
  ON inmuebles (tipo, operacion, publicadoEn DESC)
`;

function agregarColumnaSiFalta(baseDatos: Database.Database, tabla: string, columna: string, tipo: string): void {
  const columnas = baseDatos.pragma(`table_info(${tabla})`) as { name: string }[];
  if (!columnas.some((existente) => existente.name === columna)) {
    baseDatos.exec(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${tipo}`);
  }
}

export function abrirBaseDatos(ruta: string): Database.Database {
  if (typeof ruta !== "string" || ruta.trim().length === 0) {
    throw new Error("La ruta de la base de datos no puede estar vacía");
  }

  const rutaLimpia = ruta.trim();
  if (rutaLimpia !== ":memory:") {
    const carpeta = path.dirname(rutaLimpia);
    mkdirSync(carpeta, { recursive: true });
  }

  const baseDatos = new Database(rutaLimpia);
  if (rutaLimpia !== ":memory:") {
    baseDatos.pragma("journal_mode = WAL");
  }

  baseDatos.exec(SQL_CREAR_TABLA_INMUEBLES);
  baseDatos.exec(SQL_CREAR_INDICE_CANDIDATOS);
  baseDatos.exec(SQL_CREAR_TABLA_GRUPOS_ACTIVOS);
  baseDatos.exec(SQL_CREAR_TABLA_MENSAJES_GRUPO);
  baseDatos.exec(SQL_CREAR_TABLA_FOTOS_GRUPO);
  baseDatos.exec(SQL_CREAR_TABLA_SESIONES_BUSQUEDA);
  baseDatos.exec(SQL_CREAR_TABLA_HISTORIAL_CHAT);

  baseDatos.exec(SQL_CREAR_TABLA_BAJAS);
  baseDatos.exec(SQL_CREAR_TABLA_CONTACTOS);
  baseDatos.exec("CREATE INDEX IF NOT EXISTS idx_contactos_telefono ON contactos (telefono)");
  baseDatos.exec("CREATE INDEX IF NOT EXISTS idx_contactos_lid ON contactos (lid)");
  agregarColumnaSiFalta(baseDatos, "inmuebles", "nombreContacto", "TEXT");

  return baseDatos;
}
