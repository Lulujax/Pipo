# 001 — Plan técnico de la Fase A

## Stack

| Pieza | Elección | Opciones descartadas y por qué |
| --- | --- | --- |
| Lenguaje | TypeScript sobre Node.js 22, módulos ESM, ejecutado con `tsx` | JavaScript puro: sin tipos y la regla de cero comentarios impide documentar tipos con JSDoc. |
| WhatsApp | `baileys` (v7, ESM) | `whatsapp-web.js`: abre un Chrome completo (Puppeteer), más pesado en RAM, peor para un VPS pequeño después. API oficial de Meta: no puede leer grupos. |
| QR | `qrcode-terminal` escuchando el evento `connection.update` | `printQRInTerminal` de Baileys: ya no existe en v7. |
| Base de datos | SQLite con `better-sqlite3`, archivo `data/pipo.db` | PostgreSQL: necesita servidor; se evalúa al pasar al VPS. `node:sqlite`: aún experimental en Node 22. |
| IA | Nemotron 3.5 Lightning por API compatible con OpenAI, usando el paquete `openai` con `baseURL`, clave y modelo en `.env` | Atarse a un proveedor fijo: la capa gratis puede cambiar; con `.env` se cambia de OpenRouter a NVIDIA o a un modelo pagado sin tocar código. |
| Validación | `zod` para `.env`, respuestas de la IA y objetos de dominio | Validación a mano: más código y más fácil de olvidar un campo. |
| Logs | `pino` + `pino-pretty`, nivel con `LOG_LEVEL` | `console.log` suelto: no se puede apagar ni subir de nivel por configuración. |
| Pruebas | `vitest` | Jest: necesita configuración extra para ESM + TypeScript. |

## Estructura

```
src/
  config/entorno.ts         lee y valida .env (zod)
  logs/logger.ts            pino con nivel configurable
  logs/enmascarar.ts        enmascara teléfonos y recorta textos
  dominio/inmueble.ts       tipos y validación de un inmueble
  dominio/filtros.ts        tipos y validación de filtros de búsqueda
  ia/clienteIa.ts           cliente OpenAI-compatible (inyectable para pruebas)
  ia/extraerJson.ts         saca el primer objeto JSON de la respuesta (quita bloques <think>)
  ia/extractorInmuebles.ts  mensaje de grupo -> inmueble o "no es inmueble"
  ia/interpreteConsultas.ts consulta de la agente -> filtros o "muy vaga"
  datos/baseDatos.ts        abre SQLite y crea tablas
  datos/repositorioInmuebles.ts  guardar (sin duplicar) y buscar candidatos
  busqueda/puntuacion.ts    función pura que puntúa un inmueble contra filtros
  busqueda/buscador.ts      candidatos -> ordenados -> página con límite duro
  busqueda/sesionesPaginas.ts  recuerda la última búsqueda para "más"
  respuestas/formateador.ts textos de respuesta (detalle, sin resultados, aclaración)
  envio/colaEnvio.ts        cola con límite de velocidad; único camino de salida
  whatsapp/conexion.ts      socket Baileys, QR, reconexión, sesión en auth/
  whatsapp/manejadorGrupos.ts    mensajes de grupo -> extractor -> repositorio + foto
  whatsapp/manejadorConsultas.ts chat privado de la agente -> buscador -> cola
  whatsapp/contactos.ts     resuelve teléfono del remitente (pn/alt, o "no disponible")
  index.ts                  arma todo y arranca
tests/                      un archivo .test.ts por módulo con lógica
data/                       pipo.db y fotos/ (ignorado por Git)
auth/                       sesión de WhatsApp (ignorado por Git)
```

## Decisiones clave

- **Límite duro en dos capas.** `buscador.ts` nunca devuelve más de `MAX_RESULTADOS` (5) aunque la IA o la agente pidan más, y la consulta SQL de candidatos lleva `LIMIT` (200) para no cargar la base entera. Además, `colaEnvio.ts` limita la velocidad de salida aunque alguien encole de más.
- **Puntuación.** Coincidencia de tipo y operación son obligatorias si vienen en los filtros. Luego suman puntos: zona que contiene el texto pedido, metraje cercano (más puntos mientras más cerca, dentro de ±30 %), precio dentro del máximo, y publicación más reciente como desempate.
- **IA inyectable.** Extractor e intérprete reciben el cliente de IA por parámetro, así las pruebas usan un falso sin red ni costo.
- **Respuesta de la IA robusta.** Nemotron es un modelo con razonamiento: puede devolver `<think>…</think>` o texto alrededor del JSON. `extraerJson.ts` limpia eso y `zod` valida; si falla, se registra y se descarta (RF-7).
- **Contacto del remitente.** En Baileys v7 el remitente de un grupo puede venir como LID (id interno, no teléfono). Se intenta `participantAlt`/`participantPn`; si no hay teléfono, contacto "no disponible" (RF-8).
- **Identificar a la agente.** Se compara el número configurado contra `remoteJid` y `remoteJidAlt` del chat privado.
- **"más".** `sesionesPaginas.ts` guarda en memoria los resultados ordenados de la última búsqueda (se pierden al reiniciar; aceptable en Fase A).
- **Logs sin datos sensibles.** Todo teléfono pasa por `enmascarar.ts`; de los mensajes solo se registra largo y tipo, nunca el texto.

## Configuración (`.env`)

```
LOG_LEVEL=info
IA_BASE_URL=https://openrouter.ai/api/v1
IA_API_KEY=
IA_MODELO=nvidia/nemotron-3.5-lightning:free
NUMERO_AGENTE=
GRUPOS_PERMITIDOS=
ENVIO_MS_ENTRE_MENSAJES=3000
ENVIO_MAX_POR_MINUTO=20
```

[NECESITA ACLARACIÓN: ¿usamos OpenRouter o la API de NVIDIA (build.nvidia.com) para Nemotron? El código sirve para ambos; solo cambia el `.env`. Hace falta que Luis cree la clave en el que elija.]
