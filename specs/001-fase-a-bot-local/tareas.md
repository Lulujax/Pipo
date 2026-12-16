# 001 — Tareas de la Fase A

## T1. Base del proyecto
- Cubre: RF-19, RF-21
- Hecho cuando: existen `package.json` (ESM, scripts `dev`, `start`, `test`, `typecheck`), `tsconfig.json` estricto, `vitest`, `.env.example`, `.gitignore` incluye `auth/`, `data/` y `.env`, `src/config/entorno.ts` valida el `.env` con zod y `src/logs/logger.ts` respeta `LOG_LEVEL`. `npm run typecheck` y `npm test` pasan.
- [ ] Hecha y probada

## T2. Enmascarar datos en logs
- Cubre: RF-20
- Hecho cuando: `enmascarar.ts` enmascara teléfonos (deja 5 primeros y 2 últimos dígitos) y JIDs de WhatsApp, y describe un texto solo por su largo. Pruebas: caso feliz, número corto/vacío, dato inválido.
- [ ] Hecha y probada

## T3. Dominio: inmueble y filtros
- Cubre: RF-4, RF-10
- Hecho cuando: `inmueble.ts` y `filtros.ts` definen esquemas zod y funciones de creación que lanzan error con datos inválidos (metraje negativo, precio negativo, cantidad fuera de 1..5 se recorta a 5). Pruebas de los tres casos.
- [ ] Hecha y probada

## T4. Base de datos y repositorio
- Cubre: RF-5, RF-6, RF-12
- Hecho cuando: `baseDatos.ts` crea la tabla `inmuebles` (con índice único por id de mensaje) y `repositorioInmuebles.ts` guarda sin duplicar y busca candidatos filtrando por tipo/operación con `LIMIT 200`. Pruebas con SQLite en memoria.
- [ ] Hecha y probada

## T5. IA: cliente y extracción de JSON
- Cubre: RF-7
- Hecho cuando: `clienteIa.ts` expone una interfaz `ClienteIa` con `completar(sistema, usuario)` y una implementación con `openai`; `extraerJson.ts` quita `<think>…</think>`, bloques de código y texto alrededor, y devuelve el primer objeto JSON o lanza error. Pruebas sin red.
- [ ] Hecha y probada

## T6. Extractor de inmuebles
- Cubre: RF-4, RF-7
- Hecho cuando: `extractorInmuebles.ts` recibe el texto de un mensaje y un `ClienteIa`, y devuelve un inmueble validado o `null` si no es inmueble; si la IA falla o responde mal, registra el error y devuelve `null`. Pruebas con un cliente falso.
- [ ] Hecha y probada

## T7. Intérprete de consultas
- Cubre: RF-10, RF-11
- Hecho cuando: `interpreteConsultas.ts` convierte la consulta en filtros validados o en "muy vaga" (sin tipo, zona ni metraje); reconoce "más" sin llamar a la IA. Pruebas con cliente falso.
- [ ] Hecha y probada

## T8. Puntuación y buscador con límite duro
- Cubre: RF-12, RF-13, RF-18
- Hecho cuando: `puntuacion.ts` (pura) y `buscador.ts` ordenan candidatos, devuelven como máximo 5 por página aunque se pidan 20, informan el total y registran advertencia si hay más de 50. `sesionesPaginas.ts` entrega el siguiente bloque con "más". Pruebas.
- [ ] Hecha y probada

## T9. Formateador de respuestas
- Cubre: RF-13, RF-14, RF-15, RF-22
- Hecho cuando: `formateador.ts` arma el texto de un inmueble (tipo, operación, zona, m², precio, habitaciones, contacto, grupo, fecha), el aviso de "encontré N, escribe más", el de sin resultados y la pregunta de aclaración firmada por Pipo. Pruebas.
- [ ] Hecha y probada

## T10. Cola de envío con límite de velocidad
- Cubre: RF-16
- Hecho cuando: `colaEnvio.ts` envía en orden respetando la espera entre mensajes y el máximo por minuto, registra cada envío y sigue si un envío falla. Pruebas con timers falsos.
- [ ] Hecha y probada

## T11. Conexión a WhatsApp
- Cubre: RF-1, RF-2, RF-3, RF-17
- Hecho cuando: `conexion.ts` muestra el QR, guarda la sesión en `auth/`, reconecta salvo sesión cerrada (avisa), y al conectar lista los grupos (id y nombre). `contactos.ts` resuelve el teléfono del remitente o "no disponible" (con pruebas).
- [ ] Hecha y probada

## T12. Manejador de grupos
- Cubre: RF-3, RF-4, RF-5, RF-8
- Hecho cuando: `manejadorGrupos.ts` ignora grupos no permitidos y mensajes propios, toma texto o pie de foto, llama al extractor, descarga la foto a `data/fotos/` y guarda. Pruebas con dependencias falsas.
- [ ] Hecha y probada

## T13. Manejador de consultas y arranque
- Cubre: RF-9, RF-10, RF-11, RF-12, RF-13, RF-14, RF-15, RF-16
- Hecho cuando: `manejadorConsultas.ts` solo atiende a `NUMERO_AGENTE` en privado y envía todo por la cola; `index.ts` arma todo. `npm run dev` arranca y muestra el QR. Pruebas del manejador con dependencias falsas.
- [ ] Hecha y probada

## T14. Elegir grupos desde el chat
- Cubre: RF-3, RF-23
- Hecho cuando: los grupos activados se guardan en la base y los comandos "grupos", "revisar", "quitar" y "ayuda" funcionan sin tocar archivos. Pruebas.
- [ ] Hecha y probada

## T15. Chat contigo mismo
- Cubre: RF-9, RF-24
- Hecho cuando: el bot responde en el chat de la dueña consigo misma, ignora sus propias respuestas y los mensajes a terceros. Pruebas.
- [ ] Hecha y probada

## T16. Leer el historial de los grupos
- Cubre: RF-25, RF-26
- Hecho cuando: los mensajes se guardan al llegar sin analizarlos y solo se leen cuando la agente pide algo, los más nuevos primero. Pruebas.
- [ ] Hecha y probada

## T17. Reenviar la publicación original y entender solicitudes
- Cubre: RF-13, RF-14, RF-27
- Hecho cuando: cada resultado llega como publicación original, fotos y contacto, separados entre sí, y una solicitud pegada completa se interpreta bien. Pruebas.
- [ ] Hecha y probada

## T18. Revisar todas las publicaciones nuevas en cada búsqueda
- Cubre: RF-26, RF-29
- Hecho cuando: una búsqueda lee todo lo nuevo del tipo pedido, y si la IA llega a su límite avisa cuántas faltaron sin perderlas. Pruebas.
- [ ] Hecha y probada

## T19. Guardar solo los grupos activados
- Cubre: RF-25
- Hecho cuando: los mensajes de un grupo no activado no se guardan, y pasan a guardarse desde que se activa. Pruebas.
- [ ] Hecha y probada

## T20. Marcar con 🤖 las respuestas de Pipo
- Cubre: RF-30
- Hecho cuando: cada respuesta de texto empieza con 🤖, sin duplicarlo y sin marcar el separador ni los reenvíos. Pruebas.
- [ ] Hecha y probada

## T21. Saludo cordial y temas fuera de lugar
- Cubre: RF-31, RF-32
- Hecho cuando: un saludo o un gracias recibe respuesta cordial sin usar la IA, una búsqueda con saludo se saluda primero, y un tema ajeno recibe el aviso amable de que Pipo vino a trabajar. Pruebas.
- [ ] Hecha y probada

## T22. Enviar cada inmueble de una vez
- Cubre: RF-14, RF-16
- Hecho cuando: la publicación, sus fotos y el contacto de un inmueble salen seguidos, y entre un inmueble y el siguiente hay separador y 3 segundos de espera. Pruebas.
- [ ] Hecha y probada

## T23. Solo los grupos que la agente elige
- Cubre: RF-25
- Hecho cuando: al arrancar y al cambiar la selección se borran los mensajes de grupos no activados, y las búsquedas solo devuelven inmuebles de grupos activados. Pruebas.
- [ ] Hecha y probada

## T24. Repetir la última búsqueda
- Cubre: RF-33
- Hecho cuando: «busca de nuevo» repite la última búsqueda del chat; sin búsqueda previa pide que diga qué inmueble necesita. Pruebas.
- [ ] Hecha y probada

## T25. Espera real entre inmuebles y aviso de cierre
- Cubre: RF-13, RF-16
- Hecho cuando: los 3 segundos se cuentan desde que termina el inmueble anterior, y al final de cada bloque llega «Listo, te envié todos» o «Te envié X de N. Escribe *más*». Pruebas.
- [ ] Hecha y probada

## T26. Ritmo humano al enviar
- Cubre: RF-16
- Hecho cuando: hay 7 segundos entre un inmueble y el siguiente y 1 segundo entre los mensajes de un mismo inmueble, ambos configurables. Pruebas.
- [ ] Hecha y probada

## T27. No pelear con otra copia de Pipo
- Cubre: RF-34
- Hecho cuando: con el aviso de sesión reemplazada (440) Pipo no reconecta, avisa y se apaga con código 2. Pruebas.
- [ ] Hecha y probada

## T28. Errores inesperados apagan con código de salida
- Cubre: RF-35
- Hecho cuando: un error no de red (también promesas rechazadas) se registra y apaga a Pipo con código 1; los de red no. Pruebas.
- [ ] Hecha y probada

## T29. Comando estado y aviso de silencio
- Cubre: RF-36, RF-37
- Hecho cuando: *estado* responde con conexión, último mensaje, grupos activos, publicaciones sin leer y modelo; tras 3 horas sin mensajes se avisa en pantalla. Pruebas.
- [ ] Hecha y probada

## T30. Fallos temporales de la IA no descartan publicaciones
- Cubre: RF-38
- Hecho cuando: 429, errores 5xx y cortes de red dejan la publicación pendiente sin gastar intentos y detienen la lectura de ese momento. Pruebas.
- [ ] Hecha y probada

## T31. Sin espera dentro del inmueble y sesión de búsqueda guardada
- Cubre: RF-16, RF-39
- Hecho cuando: la publicación, las fotos y el contacto de un inmueble salen sin espera entre sí y solo hay 7 segundos antes del siguiente inmueble; «más» y «busca de nuevo» funcionan después de reiniciar Pipo. Pruebas.
- [ ] Hecha y probada

## T32. Entender mensajes que continúan la búsqueda
- Cubre: RF-40
- Hecho cuando: la IA recibe reglas del negocio, el resumen de la última búsqueda y los últimos 10 mensajes del chat; «envíame solo 1 más» muestra 1 resultado más; un reclamo como «me dijiste 3 y enviaste 2» recibe una respuesta corta y cordial de la IA; el historial sobrevive a un reinicio. Pruebas.
- [ ] Hecha y probada

## T33. Inmueble repetido en varios grupos
- Cubre: RF-41
- Hecho cuando: un mismo inmueble publicado varias veces aparece una vez en los resultados, con la publicación más reciente y cuántos grupos más lo tienen. Pruebas.
- [ ] Hecha y probada

## T34. Publicaciones borradas y editadas
- Cubre: RF-42, RF-43
- Hecho cuando: una publicación borrada para todos deja de aparecer y una editada actualiza sus datos. Pruebas.
- [ ] Hecha y probada

## T35. Publicaciones vendidas
- Cubre: RF-44
- Hecho cuando: un mensaje que diga que un inmueble guardado ya se vendió o alquiló lo marca no disponible sin confirmar. Pruebas.
- [ ] Hecha y probada

## T36. Explicar la selección y exigir la zona
- Cubre: RF-45, RF-46
- Hecho cuando: el resumen dice con qué criterios coinciden los resultados; con zona pedida, nunca sale un inmueble de otra zona. Pruebas.
- [ ] Hecha y probada

## T37. Ignorar publicaciones viejas
- Cubre: RF-47
- Hecho cuando: las publicaciones con más días que el máximo no se leen ni se muestran. Pruebas.
- [ ] Hecha y probada
