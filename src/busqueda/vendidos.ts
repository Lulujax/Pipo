import type { InmuebleGuardado } from "../datos/repositorioInmuebles.js";
import type { Inmueble } from "../dominio/inmueble.js";
import { normalizarTexto } from "../dominio/texto.js";
import { agruparRepetidos, compararMetraje, compararPrecio, esMismoAsesor } from "./repetidos.js";
import { zonaContiene } from "./zonas.js";

export const MAX_CARACTERES_RESPUESTA_VENTA = 120;

const PARTICIPIO = "(?:vendid|alquilad|rentad|arrendad)[oa]s?";
const PRETERITO = "(?:vendio|vendieron|vendi|alquilo|alquilaron|alquile|rento|arrendo)";
const NEGACION = new RegExp(`\\b(?:no|sin|tampoco)\\s+(?:se\\s+)?(?:ha\\s+|han\\s+|esta\\s+|fue\\s+|ha sido\\s+)?(?:${PARTICIPIO}|${PRETERITO}|vende|alquila)\\b`);
const AVISO_CORTO = new RegExp(`\\b(?:${PARTICIPIO}|(?:se|lo|la|ya)\\s+${PRETERITO}|no(?:\\s+esta)?\\s+disponible)\\b`);
const AVISO_AL_INICIO = new RegExp(`^(?:ya\\s+)?(?:(?:esta|fue)\\s+)?(?:${PARTICIPIO}|no(?:\\s+esta)?\\s+disponible)\\b`);
const AVISO_CON_YA = new RegExp(`\\bya\\s+(?:(?:se|lo|la)\\s+${PRETERITO}|(?:esta|fue)\\s+${PARTICIPIO}|no\\s+esta\\s+disponible)\\b`);

function esPreguntaONegacion(texto: string): boolean {
  return /[?¿]/.test(texto) || NEGACION.test(texto);
}

export function respuestaAvisaVenta(texto: string): boolean {
  const limpio = normalizarTexto(texto);
  return limpio.length <= MAX_CARACTERES_RESPUESTA_VENTA && AVISO_CORTO.test(limpio) && !esPreguntaONegacion(limpio);
}

export function mensajeAvisaVenta(texto: string): boolean {
  const limpio = normalizarTexto(texto);
  return (AVISO_AL_INICIO.test(limpio) || AVISO_CON_YA.test(limpio)) && !esPreguntaONegacion(limpio);
}

export interface AvisoVenta {
  inmueble: Inmueble;
  contactoRemitente: string;
  publicadoEn: string;
}

export function encontrarVendidos(aviso: AvisoVenta, candidatos: readonly InmuebleGuardado[]): InmuebleGuardado[] {
  const fechaAvisoMs = Date.parse(aviso.publicadoEn);
  if (Number.isNaN(fechaAvisoMs)) {
    throw new Error("La fecha del aviso de venta es inválida");
  }
  const { inmueble } = aviso;
  const señalados = candidatos.filter((candidato) => {
    if (candidato.tipo !== inmueble.tipo || Date.parse(candidato.publicadoEn) > fechaAvisoMs) {
      return false;
    }
    const operacionesConocidas = inmueble.operacion !== "desconocida" && candidato.operacion !== "desconocida";
    if (operacionesConocidas && inmueble.operacion !== candidato.operacion) {
      return false;
    }
    const zona =
      inmueble.zona.trim().length === 0 || candidato.zona.trim().length === 0
        ? "desconocido"
        : zonaContiene(candidato.zona, inmueble.zona) || zonaContiene(inmueble.zona, candidato.zona)
          ? "igual"
          : "distinto";
    const datos = [zona, compararMetraje(inmueble.metrajeM2, candidato.metrajeM2), compararPrecio(inmueble, candidato)];
    const minimoIguales = esMismoAsesor(aviso.contactoRemitente, candidato.contactoRemitente) ? 1 : 2;
    return !datos.includes("distinto") && datos.filter((dato) => dato === "igual").length >= minimoIguales;
  });
  return agruparRepetidos(señalados).length === 1 ? señalados : [];
}
