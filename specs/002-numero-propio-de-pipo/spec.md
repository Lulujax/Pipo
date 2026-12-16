# 002 — Pipo con su propio número

## Qué y por qué

Hoy Pipo vive dentro del WhatsApp de Sandra: le habla en su chat consigo misma y reenvía desde su cuenta. Eso pone en riesgo su número principal y no le suena el celular cuando Pipo termina.

Este cambio separa dos conexiones:

- **Conexión Pipo:** un número propio de Pipo. Sandra le escribe ahí como a cualquier contacto y Pipo le responde y le envía los resultados desde ese número.
- **Conexión Sandra:** Pipo vinculado al WhatsApp de Sandra solo para leer los grupos que ella activó. Desde esa conexión Pipo nunca envía nada.

Como los mensajes originales pertenecen a la cuenta de Sandra, Pipo ya no puede reenviarlos: copia la descripción tal cual, descarga las fotos y las vuelve a enviar, y agrega la ficha de contacto del asesor dueño del inmueble.

## Requisitos

### Dos conexiones

- **RF-1** EL SISTEMA mantendrá dos conexiones a WhatsApp, cada una con su propio código QR la primera vez y su propia sesión guardada: la de Pipo y la de Sandra.
- **RF-2** EL SISTEMA enviará mensajes solo por la conexión de Pipo. La conexión de Sandra tendrá bloqueada la función de enviar, y no aparecerá «en línea», para que a Sandra le sigan sonando sus notificaciones.
- **RF-3** EL SISTEMA tendrá un modo de acceso configurable: `abierto` (responde a cualquier persona que le escriba en privado, solo para pruebas) y `solo-agente` (responde únicamente al número de Sandra; es el modo por defecto y el definitivo). En `solo-agente`, cualquier otro número será ignorado sin respuesta. Al arrancar en `abierto` lo advertirá en consola.
- **RF-4** SI una de las dos conexiones se cae, ENTONCES EL SISTEMA intentará reconectarla sin afectar a la otra. SI la de Sandra no está disponible, ENTONCES EL SISTEMA responderá con lo que ya tiene guardado y avisará que está sin conexión a los grupos. SI la de Pipo no está disponible, ENTONCES EL SISTEMA no podrá responder y lo registrará en consola.
- **RF-5** SI la sesión de Sandra es reemplazada o cerrada desde el teléfono, ENTONCES EL SISTEMA seguirá encendido con lo guardado y avisará que hay que volver a vincularla. SI es la de Pipo, ENTONCES se apagará con un código de salida propio, porque ya no puede responder. SI las dos conexiones usan el mismo número, ENTONCES EL SISTEMA se apagará sin enviar nada.
- **RF-6** El comando `estado` mostrará el estado de las dos conexiones y la hora del último mensaje recibido por cada una.

### Qué recibe Sandra de cada inmueble

- **RF-7** CUANDO Pipo envíe un inmueble, EL SISTEMA enviará, en este orden y de una vez: la descripción de la publicación tal cual, sus fotos o videos (hasta 30), un texto con quién lo compartió (nombre, número, grupo y fecha) y la ficha de contacto de esa persona. Después enviará el separador y esperará 7 segundos antes del siguiente inmueble.
- **RF-8** EL SISTEMA descargará las fotos de la conexión de Sandra y las enviará de nuevo por la conexión de Pipo. SI una foto no se puede descargar, ENTONCES EL SISTEMA enviará las demás, lo registrará y avisará en el mensaje que faltó una foto.
- **RF-9** La ficha será siempre la de la persona que compartió el inmueble en el grupo, como tarjeta de contacto de WhatsApp, para que Sandra le escriba directo. El número irá además escrito en el texto, para que nunca falte.
- **RF-10** EL SISTEMA elegirá el nombre del asesor en este orden, y usará el primero que exista: (1) el nombre con que Sandra lo tiene guardado en su teléfono, (2) el nombre que aparece en la publicación, (3) el nombre del perfil de WhatsApp del asesor. SI no existe ningún nombre, ENTONCES la ficha dirá «Asesor» junto con el número.
- **RF-11** SI la publicación trae un teléfono distinto al de quien la compartió, ENTONCES EL SISTEMA enviará también una segunda ficha con ese teléfono, y el nombre escrito en la publicación será el de esa segunda ficha.
- **RF-12** SI WhatsApp no entrega el número de quien la compartió pero la publicación trae un teléfono, ENTONCES la ficha usará ese teléfono y el texto lo aclarará. SI no hay ningún número, ENTONCES EL SISTEMA no enviará ese inmueble, lo registrará en consola con su id interno y no lo contará entre los resultados.

### Lo que sigue igual

- **RF-13** Siguen vigentes, sin cambios, los requisitos de la spec 001 sobre grupos activados, lectura al pedir, resultados paginados de 5 en 5, «más», «busca de nuevo», historial del chat, resumen y mensaje de cierre. El ritmo de 7 segundos entre inmuebles y el límite por minuto se aplican a la conexión de Pipo.
- **RF-14** CUANDO termine una búsqueda, EL SISTEMA responderá por la conexión de Pipo y a Sandra le sonará el celular como con cualquier mensaje.
- **RF-15** SI algo falla al enviar (foto, ficha o inmueble completo), ENTONCES EL SISTEMA seguirá con lo demás y le dirá a Sandra, en una frase sencilla, qué faltó. SI la conexión de Pipo se corta a mitad de un envío, ENTONCES esperará hasta 60 segundos a que vuelva antes de darlo por fallido.

## Cómo sé que está listo

- Con dos números distintos, escribo a Pipo desde mi número autorizado y recibo la respuesta de Pipo en ese mismo chat; no aparece nada nuevo en el chat de Sandra consigo misma.
- Una búsqueda me llega con descripción, fotos y ficha de contacto de cada inmueble, y la ficha tiene botón para escribirle al asesor.
- Un inmueble cuyo asesor no se puede identificar no se envía y queda en el registro.
- Si apago una conexión, la otra sigue y `estado` dice cuál cayó.
- Un número no autorizado que le escribe a Pipo no recibe respuesta.
- Pasan las pruebas automáticas.

## Fuera de alcance

- Usar la API oficial de WhatsApp Business para el número de Pipo.
- Que varias agentes usen el mismo Pipo.
- Detectar publicaciones borradas, editadas, repetidas o vendidas (siguen en la spec 001: RF-41 a RF-46).
- Hosting en servidor.

## Decisiones de Luis (15/12/2026)

- Acceso abierto durante las pruebas; al entregar será solo para Sandra.
- El número de Pipo está por conseguirse. Sin él, esta versión no se puede probar en WhatsApp.
- Si la agenda de Sandra no llega, se usan el nombre de la publicación y el del perfil. El número de quien compartió el inmueble va siempre.
