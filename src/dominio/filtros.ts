import { z } from "zod";
import { OPERACIONES_INMUEBLE, TIPOS_INMUEBLE } from "./inmueble.js";

export const MAX_RESULTADOS = 5;
export const RESULTADOS_POR_DEFECTO = 5;

export const esquemaFiltrosBusqueda = z.object({
  tipo: z
    .enum(TIPOS_INMUEBLE, {
      errorMap: () => ({
        message: `tipo debe ser uno de: ${TIPOS_INMUEBLE.join(", ")}`,
      }),
    })
    .optional(),
  operacion: z
    .enum(OPERACIONES_INMUEBLE, {
      errorMap: () => ({
        message: `operacion debe ser una de: ${OPERACIONES_INMUEBLE.join(", ")}`,
      }),
    })
    .optional(),
  zona: z
    .string({ message: "zona debe ser texto" })
    .trim()
    .min(1, "zona no puede estar vacía")
    .optional(),
  metrajeM2: z
    .number({ message: "metrajeM2 debe ser un número positivo" })
    .finite("metrajeM2 debe ser finito")
    .positive("metrajeM2 debe ser mayor que cero")
    .optional(),
  metrajeMinimo: z
    .number({ message: "metrajeMinimo debe ser un número positivo" })
    .finite("metrajeMinimo debe ser finito")
    .positive("metrajeMinimo debe ser mayor que cero")
    .optional(),
  precioMaximo: z
    .number({ message: "precioMaximo debe ser un número positivo" })
    .finite("precioMaximo debe ser finito")
    .positive("precioMaximo debe ser mayor que cero")
    .optional(),
  cantidad: z
    .number({ message: "cantidad debe ser un entero positivo" })
    .int("cantidad debe ser un número entero")
    .min(1, "cantidad debe ser al menos 1")
    .default(RESULTADOS_POR_DEFECTO)
    .transform((valor) => Math.min(valor, MAX_RESULTADOS)),
});

export type FiltrosBusqueda = z.infer<typeof esquemaFiltrosBusqueda>;

export function crearFiltrosBusqueda(datos: unknown): FiltrosBusqueda {
  if (datos !== undefined && (typeof datos !== "object" || datos === null)) {
    throw new Error("Los filtros de búsqueda deben ser un objeto válido");
  }

  const resultado = esquemaFiltrosBusqueda.safeParse(datos ?? {});
  if (!resultado.success) {
    const detalles = resultado.error.issues
      .map((incidencia) => `${incidencia.path.join(".") || "filtros"}: ${incidencia.message}`)
      .join("; ");
    throw new Error(`Filtros de búsqueda inválidos: ${detalles}`);
  }

  if (resultado.data.cantidad < 1 || resultado.data.cantidad > MAX_RESULTADOS) {
    throw new Error("La cantidad de resultados quedó fuera del rango permitido");
  }

  return resultado.data;
}
