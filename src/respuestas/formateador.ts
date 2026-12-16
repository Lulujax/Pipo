import type { PublicacionInmueble } from "../datos/repositorioInmuebles.js";
import type { FiltrosBusqueda } from "../dominio/filtros.js";
import type { TipoInmueble } from "../dominio/inmueble.js";
import type { ContactoAsesor } from "./fichaContacto.js";

const ETIQUETAS_TIPO: Record<TipoInmueble, string> = {
  galpon: "Galpón",
  local: "Local",
  oficina: "Oficina",
  apartamento: "Apartamento",
  casa: "Casa",
  terreno: "Terreno",
  otro: "Inmueble",
};

const FORMATEADOR_NUMEROS = new Intl.NumberFormat("es-VE", {
  useGrouping: "always",
  maximumFractionDigits: 2,
});

function formatearNumero(valor: number): string {
  return FORMATEADOR_NUMEROS.format(valor);
}

function formatearFecha(fechaIso: string): string {
  const marcaTiempo = Date.parse(fechaIso);
  if (Number.isNaN(marcaTiempo)) {
    throw new Error("La fecha de publicación del inmueble es inválida");
  }
  const fecha = new Date(marcaTiempo);
  const dia = String(fecha.getUTCDate()).padStart(2, "0");
  const mes = String(fecha.getUTCMonth() + 1).padStart(2, "0");
  const anio = String(fecha.getUTCFullYear());
  return `${dia}/${mes}/${anio}`;
}

function formatearEncabezado(inmueble: PublicacionInmueble, posicion: number): string {
  const tipoTexto = ETIQUETAS_TIPO[inmueble.tipo];
  const operacionTexto =
    inmueble.operacion === "desconocida" ? "" : ` en ${inmueble.operacion}`;
  const zonaLimpia = inmueble.zona.trim();
  const zonaTexto = zonaLimpia.length > 0 ? ` — ${zonaLimpia}` : "";
  return `🏢 ${posicion}. ${tipoTexto}${operacionTexto}${zonaTexto}`;
}

function formatearLineaHabitacionesBanos(inmueble: PublicacionInmueble): string | null {
  const partes: string[] = [];
  if (inmueble.habitaciones !== null) {
    partes.push(`Habitaciones: ${inmueble.habitaciones}`);
  }
  if (inmueble.banos !== null) {
    partes.push(`Baños: ${inmueble.banos}`);
  }
  return partes.length > 0 ? partes.join(" | ") : null;
}

function formatearLineaContacto(inmueble: PublicacionInmueble): string {
  const contacto = inmueble.telefonoContacto ?? inmueble.contactoRemitente;
  const contactoLimpio = contacto.trim();
  if (
    contactoLimpio.length === 0 ||
    contactoLimpio.toLowerCase() === "no disponible"
  ) {
    return "Contacto: no disponible";
  }
  return `Contacto: ${contactoLimpio}`;
}

export function formatearInmueble(
  inmueble: PublicacionInmueble,
  posicion: number,
): string {
  if (!inmueble || typeof inmueble !== "object") {
    throw new Error("El inmueble es obligatorio para formatear");
  }
  if (!Number.isInteger(posicion) || posicion < 1) {
    throw new Error("La posición del inmueble debe ser un entero mayor o igual a uno");
  }

  const lineas: string[] = [
    formatearEncabezado(inmueble, posicion),
    inmueble.metrajeM2 !== null
      ? `Metraje: ${formatearNumero(inmueble.metrajeM2)} m²`
      : "Metraje: no especificado",
    inmueble.precio !== null
      ? `Precio: ${formatearNumero(inmueble.precio)}${
          inmueble.moneda === "desconocida" ? "" : ` ${inmueble.moneda}`
        }`
      : "Precio: no especificado",
  ];

  const lineaHabitaciones = formatearLineaHabitacionesBanos(inmueble);
  if (lineaHabitaciones !== null) {
    lineas.push(lineaHabitaciones);
  }

  lineas.push(formatearLineaContacto(inmueble));
  lineas.push(`Publicado en: ${inmueble.nombreGrupo}, ${formatearFecha(inmueble.publicadoEn)}`);

  return lineas.join("\n");
}

export function formatearResumen(
  total: number,
  mostrados: number,
  desde: number,
  filtros?: FiltrosBusqueda,
): string {
  if (!Number.isInteger(total) || total < 1) {
    throw new Error("El total de resultados debe ser un entero mayor o igual a uno");
  }
  if (!Number.isInteger(mostrados) || mostrados < 1) {
    throw new Error("La cantidad mostrada debe ser un entero mayor o igual a uno");
  }
  if (!Number.isInteger(desde) || desde < 0) {
    throw new Error("El índice inicial debe ser un entero mayor o igual a cero");
  }
  if (desde + mostrados > total) {
    throw new Error("El rango mostrado no puede superar el total de resultados");
  }

  const inicio = desde + 1;
  const fin = desde + mostrados;
  if (desde > 0) {
    return mostrados === 1
      ? `Te envío el resultado ${inicio} de ${total}.`
      : `Te envío del ${inicio} al ${fin} de ${total}.`;
  }
  const criterios = filtros === undefined ? "" : formatearCriterios(filtros);
  const coincidencia = criterios.length === 0 ? "" : ` que ${total === 1 ? "coincide" : "coinciden"} con: ${criterios}`;
  const orden =
    filtros?.metrajeM2 === undefined || total === 1
      ? ""
      : ` Primero van los más cercanos a ${formatearNumero(filtros.metrajeM2)} m².`;
  const base = `He encontrado ${total} ${total === 1 ? "resultado" : "resultados"}${coincidencia}.${orden}`;
  if (mostrados === total) {
    return base;
  }
  const rango = `${base} Te envío del ${inicio} al ${fin}.`;
  return fin < total ? `${rango} Escribe *más* para ver otros.` : rango;
}

export const SEPARADOR_RESULTADOS = "----------";
export const PREFIJO_PIPO = "🤖 ";

export function marcarComoPipo(texto: string): string {
  if (typeof texto !== "string") {
    throw new Error("El texto a marcar debe ser una cadena de texto");
  }
  if (texto === SEPARADOR_RESULTADOS || texto.startsWith(PREFIJO_PIPO)) {
    return texto;
  }
  return `${PREFIJO_PIPO}${texto}`;
}

export interface DatosContacto {
  contacto: ContactoAsesor;
  nombreGrupo: string;
  publicadoEn: string;
  otrosGrupos: number;
}

export function formatearContacto(datos: DatosContacto): string {
  const { principal, secundaria, remitenteConocido } = datos.contacto;
  const lineas = remitenteConocido
    ? ["*Lo compartió en el grupo:*", principal.nombre, `WhatsApp: +${principal.telefono}`]
    : [
        "*Contacto escrito en la publicación:*",
        principal.nombre,
        `Teléfono: +${principal.telefono}`,
        "WhatsApp no me mostró el número de quien lo compartió.",
      ];
  if (secundaria !== null) {
    lineas.push(`En la publicación aparece además: ${secundaria.nombre}, +${secundaria.telefono}`);
  }
  lineas.push(`Grupo: ${datos.nombreGrupo}, ${formatearFecha(datos.publicadoEn)}`);
  if (datos.otrosGrupos > 0) {
    lineas.push(`También está en ${datos.otrosGrupos} ${datos.otrosGrupos === 1 ? "grupo más" : "grupos más"}.`);
  }
  return lineas.join("\n");
}

export function formatearFotosFaltantes(faltantes: number): string {
  return faltantes === 1
    ? "Una foto de este inmueble ya no está disponible en WhatsApp. Puedes pedírsela al asesor."
    : `${faltantes} fotos de este inmueble ya no están disponibles en WhatsApp. Puedes pedírselas al asesor.`;
}

export function formatearEnvioIncompleto(incompletos: number): string {
  return incompletos === 1
    ? "Uno de los inmuebles no te llegó completo por un problema momentáneo. Escribe *busca de nuevo* y te lo reenvío."
    : `${incompletos} inmuebles no te llegaron completos por un problema momentáneo. Escribe *busca de nuevo* y te los reenvío.`;
}

export function formatearSinConexionGrupos(): string {
  return "Ahora mismo no tengo conexión con tus grupos. Te respondo con lo último que tenía guardado.";
}

export function formatearGruposNoDisponibles(): string {
  return "Ahora mismo no tengo conexión con tus grupos, así que no puedo mostrarte la lista. Inténtalo en unos minutos.";
}

export function formatearCriterios(filtros: FiltrosBusqueda): string {
  return [
    filtros.tipo === undefined || filtros.tipo === "otro" ? null : ETIQUETAS_TIPO[filtros.tipo].toLowerCase(),
    filtros.operacion ?? null,
    filtros.zona ?? null,
    filtros.metrajeMinimo === undefined ? null : `desde ${formatearNumero(filtros.metrajeMinimo)} m²`,
    filtros.precioMaximo === undefined ? null : `hasta ${formatearNumero(filtros.precioMaximo)}`,
  ]
    .filter((criterio) => criterio !== null)
    .join(", ");
}

export function formatearRevisando(porLeer: number): string {
  return porLeer > 30
    ? `Dame un momento, estoy revisando ${porLeer} publicaciones nuevas de tus grupos...`
    : "Dame un momento, estoy revisando tus grupos...";
}

export function formatearFaltantes(sinLeer: number): string {
  return `Me faltaron ${sinLeer} publicaciones por revisar. Repite la búsqueda en un rato para completarlas.`;
}

export function formatearSaludo(): string {
  return "¡Hola! Soy Pipo, tu asistente para buscar inmuebles en tus grupos. Dime qué necesitas, por ejemplo: «busco 2 galpones en la zona industrial».";
}

export function formatearSaludoBreve(): string {
  return "¡Hola! Con mucho gusto te ayudo.";
}

export function formatearGracias(): string {
  return "¡Con mucho gusto! Aquí estaré cuando necesites buscar otro inmueble.";
}

export function formatearFueraDeTema(): string {
  return "Con mucho gusto te atendería, pero vine a trabajar buscando inmuebles. Te pido por favor que no malgastemos el uso de la IA en otros temas. Cuéntame qué inmueble necesitas y me pongo manos a la obra.";
}

export function formatearSinResultados(): string {
  return "Soy Pipo. No encontré inmuebles que coincidan con tu búsqueda. Prueba con otra zona, metraje o precio.";
}

export function formatearAclaracion(): string {
  return "Soy Pipo 🙂 Para buscarte bien necesito un poco más: ¿qué tipo de inmueble, en qué zona y de qué tamaño o precio?";
}

export function formatearError(): string {
  return "Soy Pipo. Tuve un problema momentáneo procesando tu consulta. Por favor, inténtalo de nuevo en un momento.";
}

export function formatearSinBusquedaPrevia(): string {
  return "Aún no me has pedido ninguna búsqueda. Cuéntame qué inmueble necesitas.";
}

export function formatearCierre(total: number, enviadosHasta: number): string {
  if (!Number.isInteger(total) || total < 1) {
    throw new Error("El total de resultados debe ser un entero mayor o igual a uno");
  }
  if (!Number.isInteger(enviadosHasta) || enviadosHasta < 1 || enviadosHasta > total) {
    throw new Error("La cantidad enviada debe estar entre uno y el total de resultados");
  }
  if (enviadosHasta === total) {
    return "Listo, te envié todos los resultados.";
  }
  return `Te envié ${enviadosHasta} de ${total}. Escribe *más* para ver los siguientes.`;
}

export interface DatosConexion {
  conectado: boolean;
  ultimoMensajeMs: number | null;
}

export interface DatosEstado {
  pipo: DatosConexion;
  grupos: DatosConexion;
  ahoraMs: number;
  gruposActivos: number;
  pendientes: number;
  modeloIa: string;
}

function describirHace(ultimoMensajeMs: number | null, ahoraMs: number): string {
  if (ultimoMensajeMs === null) {
    return "ninguno desde que me encendieron";
  }
  const minutos = Math.max(0, Math.floor((ahoraMs - ultimoMensajeMs) / 60_000));
  if (minutos < 1) {
    return "hace menos de un minuto";
  }
  if (minutos < 60) {
    return `hace ${minutos} min`;
  }
  return `hace ${Math.floor(minutos / 60)} h ${minutos % 60} min`;
}

function describirConexion(nombre: string, conexion: DatosConexion, ahoraMs: number): string {
  const situacion = conexion.conectado ? "conectado" : "sin conexión";
  return `${nombre}: ${situacion}. Último mensaje: ${describirHace(conexion.ultimoMensajeMs, ahoraMs)}.`;
}

export function formatearEstado(datos: DatosEstado): string {
  if (!datos || !Number.isFinite(datos.ahoraMs)) {
    throw new Error("Los datos del estado son obligatorios");
  }
  return [
    describirConexion("Mi número", datos.pipo, datos.ahoraMs),
    describirConexion("WhatsApp de los grupos", datos.grupos, datos.ahoraMs),
    `Grupos que leo: ${datos.gruposActivos}.`,
    `Publicaciones sin leer: ${datos.pendientes}.`,
    `IA: ${datos.modeloIa}.`,
  ].join("\n");
}

export function formatearAvanceBusqueda(mostrados: number, total: number): string {
  if (!Number.isInteger(total) || total < 0 || !Number.isInteger(mostrados) || mostrados < 0 || mostrados > total) {
    throw new Error("Los conteos de la búsqueda no son válidos");
  }
  if (mostrados === total) {
    return `En tu última búsqueda encontré ${total} y ya te los envié todos. Pídeme otra búsqueda cuando quieras.`;
  }
  return `En tu última búsqueda encontré ${total} y te he enviado ${mostrados}. Escribe *más* para ver los siguientes o dime cuántos quieres, por ejemplo: _envíame 2 más_.`;
}

export function formatearSinMas(): string {
  return "No hay más resultados para mostrar de tu búsqueda anterior.";
}
