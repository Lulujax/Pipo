import type Database from "better-sqlite3";
import type { Logger } from "pino";
import { z } from "zod";
import { crearFiltrosBusqueda, type FiltrosBusqueda } from "../dominio/filtros.js";
import { esquemaInmueble } from "../dominio/inmueble.js";
import { logger as loggerPorDefecto } from "../logs/logger.js";

export const LIMITE_CANDIDATOS = 2000;

export const esquemaPublicacionInmueble = esquemaInmueble.extend({
  idMensaje: z
    .string({ required_error: "idMensaje es obligatorio" })
    .trim()
    .min(1, "idMensaje no puede estar vacío"),
  idGrupo: z
    .string({ required_error: "idGrupo es obligatorio" })
    .trim()
    .min(1, "idGrupo no puede estar vacío"),
  nombreGrupo: z
    .string({ required_error: "nombreGrupo es obligatorio" })
    .trim()
    .min(1, "nombreGrupo no puede estar vacío"),
  contactoRemitente: z
    .string({ required_error: "contactoRemitente es obligatorio" })
    .trim()
    .min(1, "contactoRemitente no puede estar vacío"),
  rutaFoto: z
    .string({ message: "rutaFoto debe ser texto o null" })
    .trim()
    .transform((valor) => (valor.length === 0 ? null : valor))
    .nullable(),
  publicadoEn: z
    .string({ required_error: "publicadoEn es obligatorio" })
    .trim()
    .min(1, "publicadoEn no puede estar vacío")
    .refine(
      (valor) => !Number.isNaN(Date.parse(valor)),
      "publicadoEn debe ser una fecha ISO válida",
    ),
});

export const esquemaInmuebleGuardado = esquemaPublicacionInmueble.extend({
  id: z.number().int().positive(),
  bajaEn: z.string().nullish(),
  otrosGrupos: z.number().int().min(0).optional(),
});

export type PublicacionInmueble = z.infer<typeof esquemaPublicacionInmueble>;
export type InmuebleGuardado = z.infer<typeof esquemaInmuebleGuardado>;

export interface ResultadoGuardado {
  guardado: boolean;
  id: number;
}

export interface RepositorioInmuebles {
  guardarInmueble(publicacion: PublicacionInmueble): ResultadoGuardado;
  buscarCandidatos(filtros: Partial<FiltrosBusqueda>): InmuebleGuardado[];
}

const SQL_INSERTAR_INMUEBLE = `
  INSERT OR IGNORE INTO inmuebles (
    tipo,
    operacion,
    zona,
    metrajeM2,
    precio,
    moneda,
    habitaciones,
    banos,
    telefonoContacto,
    nombreContacto,
    descripcion,
    idMensaje,
    idGrupo,
    nombreGrupo,
    contactoRemitente,
    rutaFoto,
    publicadoEn
  ) VALUES (
    @tipo,
    @operacion,
    @zona,
    @metrajeM2,
    @precio,
    @moneda,
    @habitaciones,
    @banos,
    @telefonoContacto,
    @nombreContacto,
    @descripcion,
    @idMensaje,
    @idGrupo,
    @nombreGrupo,
    @contactoRemitente,
    @rutaFoto,
    @publicadoEn
  )
`;

const SQL_BUSCAR_ID_POR_MENSAJE = `
  SELECT id FROM inmuebles WHERE idMensaje = ?
`;

const esquemaFilaId = z.object({
  id: z.number().int().positive(),
});

function validarPublicacion(datos: unknown): PublicacionInmueble {
  const resultado = esquemaPublicacionInmueble.safeParse(datos);
  if (!resultado.success) {
    const detalles = resultado.error.issues
      .map((incidencia) => `${incidencia.path.join(".") || "publicacion"}: ${incidencia.message}`)
      .join("; ");
    throw new Error(`Publicación de inmueble inválida: ${detalles}`);
  }
  return resultado.data;
}

function validarFilaInmueble(fila: unknown): InmuebleGuardado {
  const resultado = esquemaInmuebleGuardado.safeParse(fila);
  if (!resultado.success) {
    const detalles = resultado.error.issues
      .map((incidencia) => `${incidencia.path.join(".") || "fila"}: ${incidencia.message}`)
      .join("; ");
    throw new Error(`Fila de inmueble corrupta en base de datos: ${detalles}`);
  }
  return resultado.data;
}

export function guardarInmueble(
  baseDatos: Database.Database,
  publicacion: PublicacionInmueble,
  loggerInstancia: Logger = loggerPorDefecto,
): ResultadoGuardado {
  const datos = validarPublicacion(publicacion);
  const resultadoInsert = baseDatos.prepare(SQL_INSERTAR_INMUEBLE).run({ ...datos, nombreContacto: datos.nombreContacto ?? null });

  if (resultadoInsert.changes > 0) {
    const idInsertado = Number(resultadoInsert.lastInsertRowid);
    if (!Number.isInteger(idInsertado) || idInsertado <= 0) {
      throw new Error("La base de datos devolvió un id inválido tras insertar el inmueble");
    }

    loggerInstancia.info(
      { idInmueble: idInsertado, grupo: datos.nombreGrupo },
      "inmueble guardado",
    );
    return { guardado: true, id: idInsertado };
  }

  const filaExistente = baseDatos
    .prepare(SQL_BUSCAR_ID_POR_MENSAJE)
    .get(datos.idMensaje);
  const validada = esquemaFilaId.safeParse(filaExistente);
  if (!validada.success) {
    throw new Error("No se encontró el inmueble existente para el idMensaje duplicado");
  }

  loggerInstancia.info(
    { idInmueble: validada.data.id, grupo: datos.nombreGrupo },
    "inmueble duplicado omitido",
  );
  return { guardado: false, id: validada.data.id };
}

export function buscarCandidatos(
  baseDatos: Database.Database,
  filtros: Partial<FiltrosBusqueda>,
  publicadoDesde: string | null = null,
): InmuebleGuardado[] {
  const filtrosValidados = crearFiltrosBusqueda(filtros);
  const condiciones: string[] = ["idGrupo IN (SELECT idGrupo FROM grupos_activos)"];
  const parametros: string[] = [];

  if (publicadoDesde !== null) {
    condiciones.push("publicadoEn >= ?");
    parametros.push(publicadoDesde);
  }

  if (filtrosValidados.tipo !== undefined) {
    condiciones.push("tipo = ?");
    parametros.push(filtrosValidados.tipo);
  }

  if (filtrosValidados.operacion !== undefined) {
    condiciones.push("operacion = ?");
    parametros.push(filtrosValidados.operacion);
  }

  const clausulaWhere =
    condiciones.length > 0 ? `WHERE ${condiciones.join(" AND ")}` : "";

  const consultaSql = `
    SELECT
      id,
      tipo,
      operacion,
      zona,
      metrajeM2,
      precio,
      moneda,
      habitaciones,
      banos,
      telefonoContacto,
      nombreContacto,
      descripcion,
      idMensaje,
      idGrupo,
      nombreGrupo,
      contactoRemitente,
      rutaFoto,
      publicadoEn,
      (SELECT fecha FROM bajas WHERE bajas.idMensaje = inmuebles.idMensaje) AS bajaEn
    FROM inmuebles
    ${clausulaWhere}
    ORDER BY publicadoEn DESC
    LIMIT ${LIMITE_CANDIDATOS}
  `;

  const filas = baseDatos.prepare(consultaSql).all(...parametros);
  const candidatos = filas.map((fila) => validarFilaInmueble(fila));

  if (candidatos.length > LIMITE_CANDIDATOS) {
    throw new Error("La cantidad de candidatos superó el límite máximo permitido");
  }

  return candidatos;
}

export function crearRepositorioInmuebles(
  baseDatos: Database.Database,
  loggerInstancia: Logger = loggerPorDefecto,
  obtenerFechaMinima: () => string | null = () => null,
): RepositorioInmuebles {
  return {
    guardarInmueble: (publicacion: PublicacionInmueble): ResultadoGuardado =>
      guardarInmueble(baseDatos, publicacion, loggerInstancia),
    buscarCandidatos: (filtros: Partial<FiltrosBusqueda>): InmuebleGuardado[] =>
      buscarCandidatos(baseDatos, filtros, obtenerFechaMinima()),
  };
}
