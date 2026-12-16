import { z } from "zod";

export const TIPOS_INMUEBLE = [
  "galpon",
  "local",
  "oficina",
  "apartamento",
  "casa",
  "terreno",
  "otro",
] as const;

export const OPERACIONES_INMUEBLE = ["venta", "alquiler", "desconocida"] as const;

export const MONEDAS_INMUEBLE = ["USD", "VES", "desconocida"] as const;

export const MAX_LARGO_DESCRIPCION = 300;

export type TipoInmueble = (typeof TIPOS_INMUEBLE)[number];
export type OperacionInmueble = (typeof OPERACIONES_INMUEBLE)[number];
export type MonedaInmueble = (typeof MONEDAS_INMUEBLE)[number];

export const esquemaInmueble = z.object({
  tipo: z.enum(TIPOS_INMUEBLE, {
    errorMap: () => ({
      message: `tipo debe ser uno de: ${TIPOS_INMUEBLE.join(", ")}`,
    }),
  }),
  operacion: z.enum(OPERACIONES_INMUEBLE, {
    errorMap: () => ({
      message: `operacion debe ser una de: ${OPERACIONES_INMUEBLE.join(", ")}`,
    }),
  }),
  zona: z
    .string({ required_error: "zona es obligatoria" })
    .trim(),
  metrajeM2: z
    .number({ message: "metrajeM2 debe ser un número positivo o null" })
    .finite("metrajeM2 debe ser finito")
    .positive("metrajeM2 debe ser mayor que cero")
    .nullable(),
  precio: z
    .number({ message: "precio debe ser un número positivo o null" })
    .finite("precio debe ser finito")
    .positive("precio debe ser mayor que cero")
    .nullable(),
  moneda: z.enum(MONEDAS_INMUEBLE, {
    errorMap: () => ({
      message: `moneda debe ser una de: ${MONEDAS_INMUEBLE.join(", ")}`,
    }),
  }),
  habitaciones: z
    .number({ message: "habitaciones debe ser un entero mayor o igual a cero o null" })
    .int("habitaciones debe ser un número entero")
    .min(0, "habitaciones no puede ser negativo")
    .nullable(),
  banos: z
    .number({ message: "banos debe ser un entero mayor o igual a cero o null" })
    .int("banos debe ser un número entero")
    .min(0, "banos no puede ser negativo")
    .nullable(),
  telefonoContacto: z
    .string({ message: "telefonoContacto debe ser texto o null" })
    .trim()
    .transform((valor) => (valor.length === 0 ? null : valor))
    .nullable(),
  nombreContacto: z.string({ message: "nombreContacto debe ser texto o null" }).trim().nullish(),
  descripcion: z
    .string({ required_error: "descripcion es obligatoria" })
    .trim()
    .transform((texto) => texto.slice(0, MAX_LARGO_DESCRIPCION)),
});

export type Inmueble = z.infer<typeof esquemaInmueble>;

export function crearInmueble(datos: unknown): Inmueble {
  const resultado = esquemaInmueble.safeParse(datos);
  if (!resultado.success) {
    const detalles = resultado.error.issues
      .map((incidencia) => `${incidencia.path.join(".") || "inmueble"}: ${incidencia.message}`)
      .join("; ");
    throw new Error(`Datos de inmueble inválidos: ${detalles}`);
  }

  if (resultado.data.descripcion.length > MAX_LARGO_DESCRIPCION) {
    throw new Error("La descripción del inmueble excede el máximo permitido");
  }

  return resultado.data;
}
