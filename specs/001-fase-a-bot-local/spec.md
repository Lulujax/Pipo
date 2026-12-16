# 001 — Fase A: bot local de prueba

## Qué y por qué

Pipo es un asistente por WhatsApp para una agente inmobiliaria que revende inmuebles publicados por otros agentes en grupos de WhatsApp. Pipo lee los grupos, guarda cada inmueble publicado con sus datos y foto, y cuando la agente le pide algo ("necesito un galpón de 3000 m² en Valencia"), le responde con las mejores opciones, sus fotos y el contacto de quien lo publicó.

La Fase A es una prueba local: corre en la computadora de Luis, con un número de prueba y uno o pocos grupos de prueba. Sirve para validar que la lectura de grupos, la extracción con IA y las respuestas limitadas funcionan antes de tocar el número real o pagar un servidor.

## Requisitos

### Conexión

- **RF-1** EL SISTEMA se conectará a WhatsApp con un número mediante código QR mostrado en la consola, y guardará la sesión para no pedir el QR en cada arranque.
- **RF-28** SI una descarga o una conexión de red se corta, ENTONCES EL SISTEMA lo registrará y seguirá encendido.
- **RF-2** SI la conexión se cae, ENTONCES EL SISTEMA intentará reconectarse solo, y SI la sesión fue cerrada desde el teléfono, ENTONCES EL SISTEMA avisará en consola que hay que volver a escanear el QR.

### Lectura de grupos

- **RF-3** EL SISTEMA leerá solo los grupos que la agente haya activado desde su chat. Al empezar no hay ninguno activado. Los activados se recuerdan al reiniciar. Los mensajes que la propia dueña del número publique en un grupo activado también cuentan.
- **RF-25** CUANDO se vincule el teléfono, EL SISTEMA guardará en la computadora los mensajes antiguos que WhatsApp entregue, y también los que lleguen después, pero solo de los grupos que la agente haya activado; de los demás grupos y de los chats personales no guardará nada. La agente no tiene que reenviar nada. EL SISTEMA borrará lo ya guardado de grupos que no estén activados (al arrancar y cada vez que la agente cambie su selección) y las búsquedas solo mostrarán inmuebles de grupos activados.
- **RF-26** EL SISTEMA no analizará mensajes por adelantado. CUANDO la agente pida algo, EL SISTEMA leerá en ese momento los mensajes aún sin leer de los grupos activados que hablen de lo pedido, empezando por los más nuevos. Los leerá todos (con un freno de 2.000 por consulta), avisará cuántos está revisando y después responderá.
- **RF-29** SI la IA avisa que se llegó a su límite de consultas, ENTONCES EL SISTEMA dejará de leer, responderá con lo que ya tiene, dirá cuántas publicaciones quedaron sin revisar y las leerá en una próxima consulta.
- **RF-4** CUANDO llegue un mensaje de texto o una foto con texto a un grupo permitido, EL SISTEMA usará IA para decidir si es la publicación de un inmueble y, si lo es, extraerá: tipo de inmueble, operación (venta o alquiler), zona/ciudad, metraje en m², precio y moneda, habitaciones y baños si aplica, teléfono de contacto y una descripción corta.
- **RF-5** CUANDO un mensaje sea un inmueble, EL SISTEMA lo guardará con el grupo de origen, la fecha, el id del mensaje y el contacto de quien lo publicó. Si trae foto, guardará la foto en una carpeta local.
- **RF-6** SI el mismo mensaje llega dos veces, ENTONCES EL SISTEMA no lo guardará duplicado.
- **RF-7** SI la IA falla o responde algo que no se puede leer, ENTONCES EL SISTEMA registrará el error en consola, no guardará nada de ese mensaje y seguirá funcionando.
- **RF-8** CUANDO el texto del inmueble no traiga teléfono, EL SISTEMA usará el número de quien lo publicó en el grupo; si WhatsApp no lo entrega, guardará el contacto como "no disponible".

### Consultas de la agente

- **RF-9** EL SISTEMA responderá consultas escritas en el chat de la dueña del número conectado consigo misma y, si se configuró un número de agente, también las que lleguen en privado desde ese número. Cualquier otro chat se ignora, incluidos los mensajes que la dueña envíe a otras personas.
- **RF-23** CUANDO la agente escriba "grupos", EL SISTEMA le enviará la lista numerada de sus grupos marcando los activados. CUANDO escriba "revisar 1, 3" o "revisar todos" los activará, y con "quitar 2" o "quitar todos" los desactivará. CUANDO escriba "ayuda" explicará estos comandos.
- **RF-24** EL SISTEMA nunca tratará sus propias respuestas como consultas ni como publicaciones, tampoco cuando WhatsApp se las vuelva a entregar después de reiniciar (se reconocen por el 🤖, la línea separadora, el contacto del asesor y los mensajes reenviados).
- **RF-10** CUANDO la agente escriba una consulta, EL SISTEMA usará IA para convertirla en filtros (tipo, operación, zona, metraje, precio máximo, cantidad pedida).
- **RF-11** SI la consulta es tan vaga que no trae ni tipo de inmueble ni zona ni metraje, ENTONCES EL SISTEMA no buscará y le preguntará qué tipo de inmueble, en qué zona y de qué tamaño o precio.
- **RF-12** EL SISTEMA ordenará los inmuebles encontrados por qué tan bien calzan con lo pedido y enviará por defecto los 5 mejores, o menos si no hay tantos. Si la agente pide otra cantidad, enviará esa cantidad con un máximo de 5, sin excepción.
- **RF-13** CUANDO haya resultados, EL SISTEMA dirá primero "He encontrado N resultados"; si hay más de los que envía, pedirá escribir "más" para ver el siguiente bloque, con el mismo límite. Cuando la agente pida más (primer bloque ya enviado), el aviso inicial no repetirá «He encontrado N»: dirá «Te envío el resultado X de N» o «Te envío del X al Y de N». Al terminar de enviar cada bloque, EL SISTEMA avisará: «Listo, te envié todos los resultados» si ya no queda nada, o «Te envié X de N. Escribe *más* para ver los siguientes» si quedan. Entre un inmueble y el siguiente esperará 7 segundos contados desde que terminó de enviar el anterior (publicación, fotos y contacto incluidos). Dentro de un mismo inmueble (publicación, fotos y contacto) no habrá espera, porque equivale a reenviar varios mensajes seleccionados de una sola vez.
- **RF-14** Por cada resultado EL SISTEMA reenviará, en este orden: la publicación original tal cual, sus fotos o videos (máximo 30) y el contacto del asesor que la publicó (nombre, teléfono, grupo y fecha). Cada resultado saldrá de una sola vez, como un reenvío humano de varios mensajes seleccionados; al terminar de enviar cada resultado (excepto el último) enviará la línea separadora y, justo después de ella, esperará 7 segundos antes de enviar el siguiente.
- **RF-27** CUANDO la agente pegue una solicitud completa (como las que se envían entre colegas), EL SISTEMA tomará de ella el tipo, la operación, las zonas (pueden ser varias) y el metraje mínimo o aproximado, e ignorará la fecha, la firma, los teléfonos, la empresa y la dirección de oficina de quien la escribe.
- **RF-15** CUANDO no haya resultados, EL SISTEMA lo dirá en un solo mensaje.
- **RF-30** EL SISTEMA pondrá 🤖 al inicio de cada mensaje de texto que escriba, para distinguirlo de lo que escribe la agente. No lo pondrá en la línea separadora ni en las publicaciones y fotos reenviadas.
- **RF-31** CUANDO la agente solo salude o dé las gracias, EL SISTEMA responderá de forma cordial y breve, sin usar la IA, explicando cómo pedir un inmueble. CUANDO la búsqueda venga acompañada de un saludo, EL SISTEMA saludará primero y luego buscará.
- **RF-33** CUANDO la agente pida repetir su búsqueda (por ejemplo «busca de nuevo»), EL SISTEMA repetirá la última búsqueda que hizo en ese chat. SI todavía no ha hecho ninguna, ENTONCES EL SISTEMA le pedirá que diga qué inmueble necesita.
- **RF-34** SI WhatsApp avisa que otra copia de Pipo está usando la misma sesión, ENTONCES EL SISTEMA no intentará reconectarse: avisará claramente en pantalla y se apagará con un código de salida distinto, para no pelear con la otra copia y no poner en riesgo el número.
- **RF-35** SI ocurre un error inesperado que no sea de red (incluidas promesas rechazadas sin atender), ENTONCES EL SISTEMA lo registrará con detalle y se apagará con un código de salida distinto de cero, para que un reinicio automático del servidor lo vuelva a encender. Los errores de red no lo apagan.
- **RF-36** CUANDO la agente escriba *estado*, EL SISTEMA responderá si está conectado, hace cuánto recibió el último mensaje, cuántos grupos tiene activados, cuántas publicaciones están sin leer y qué modelo de IA usa.
- **RF-37** SI pasan 3 horas conectado sin recibir ningún mensaje, ENTONCES EL SISTEMA avisará en pantalla que puede estar desconectado en silencio.
- **RF-38** SI la IA falla por algo temporal (límite de consultas, error del servidor de la IA o corte de red), ENTONCES EL SISTEMA no contará ese intento contra la publicación: la dejará pendiente, dejará de leer en ese momento y la volverá a intentar en la próxima búsqueda.
- **RF-39** EL SISTEMA guardará en la base de datos la última búsqueda de cada chat (qué se pidió, los resultados y hasta dónde se mostró), para que «más» y «busca de nuevo» sigan funcionando aunque Pipo se reinicie.
- **RF-40** EL SISTEMA guardará los últimos 10 mensajes de la conversación de cada chat (lo que escribe la agente y un resumen corto de lo que responde Pipo) y se los enviará a la IA junto con reglas claras del negocio y un resumen de la última búsqueda, para que entienda de qué se está hablando. Con eso la IA decidirá qué hacer: buscar, mostrar más (con la cantidad que pida, por ejemplo «envíame solo 1 más»), repetir la búsqueda, o responder ella misma con una frase corta y cordial cuando la agente haga un comentario, reclamo o pregunta sobre el trabajo de Pipo. Lo que no tenga que ver con el trabajo inmobiliario ni con Pipo seguirá recibiendo el rechazo amable (RF-32).
- **RF-41** CUANDO el mismo inmueble aparezca publicado varias veces (en el mismo grupo o en grupos distintos), EL SISTEMA lo mostrará una sola vez, con la publicación más reciente y el contacto de quien la compartió, e indicará en cuántos grupos más está. Son el mismo inmueble cuando coinciden tipo, operación y zona, coincide al menos el metraje o el precio, y ningún dato conocido se contradice. Si es el mismo asesor, se acepta un cambio de precio de hasta 15 %. Ante la duda se muestran los dos.
- **RF-42** CUANDO una publicación guardada sea borrada para todos en WhatsApp, EL SISTEMA la borrará de sus datos y la quitará también de la búsqueda en curso. SI Pipo estaba apagado cuando se borró, ENTONCES lo detectará cuando WhatsApp se lo entregue; lo que WhatsApp no entregue no se puede saber.
- **RF-43** CUANDO una publicación guardada sea editada, EL SISTEMA guardará el texto nuevo y volverá a leer sus datos en la próxima búsqueda.
- **RF-44** CUANDO un mensaje de un grupo activo diga que un inmueble guardado ya se vendió o alquiló, EL SISTEMA dejará de mostrarlo, junto con sus repetidos anteriores a ese aviso, sin pedir confirmación. Vale si responde a la publicación o a una de sus fotos, si la propia publicación se edita para decirlo, o si lo nombra suelto y sus datos señalan un solo inmueble. Las preguntas («¿ya se vendió?») y las negaciones («aún no se vende») no cuentan. Si nadie lo dice, se asume disponible. Una publicación nueva posterior al aviso vuelve a contar como disponible.

- **RF-45** CUANDO Pipo muestre resultados, EL SISTEMA dirá en el resumen con qué coinciden (por ejemplo: «He encontrado 7 resultados que coinciden con: galpón, venta, Valencia, desde 2.000 m²»), sin decir cuántos descartó. El metraje aproximado solo ordena, así que se dirá aparte («Primero van los más cercanos a 3.000 m²»).
- **RF-46** CUANDO la agente pida una zona, EL SISTEMA solo mostrará inmuebles cuya zona contenga las palabras pedidas; es preferible mostrar menos resultados que mostrar uno de otra zona.
- **RF-47** EL SISTEMA ignorará las publicaciones con más días de antigüedad que el máximo configurado (por defecto 90, propuesto por Claude; se cambia con `DIAS_MAXIMOS_PUBLICACION`).

- **RF-32** SI la agente escribe sobre un tema que no es buscar inmuebles, ENTONCES EL SISTEMA no lo atenderá y le pedirá, con amabilidad pero con seriedad, que no malgaste el uso de la IA porque está para trabajar.
- **RF-22** EL SISTEMA se presentará como "Pipo" en sus respuestas (por ejemplo, el saludo y la pregunta de aclaración), con tono cordial y breve.

### Protección contra bloqueos

- **RF-16** EL SISTEMA pondrá todos los mensajes de salida en una cola con límite de velocidad configurable (por defecto: máximo 1 envío cada 7 segundos y máximo 20 por minuto). Un envío puede llevar varios mensajes seguidos, como cuando una persona selecciona varios y los reenvía de una vez; así sale cada inmueble (publicación, fotos y contacto). Ningún módulo puede enviar mensajes saltándose esa cola.
- **RF-17** EL SISTEMA nunca escribirá en los grupos; solo lee de ellos.
- **RF-18** SI una búsqueda encuentra más de 50 coincidencias, ENTONCES EL SISTEMA lo registrará como advertencia en consola (sin enviarlo a la agente).

### Logs y seguridad

- **RF-19** EL SISTEMA dejará logs en consola de cada paso (mensaje recibido, es o no inmueble, guardado con id, consulta recibida, filtros, cantidad de resultados, mensaje enviado, errores), con nivel configurable.
- **RF-20** Los logs nunca mostrarán teléfonos completos, textos completos de mensajes ni claves. Los teléfonos se muestran enmascarados (ej.: `58412****67`).
- **RF-21** Las claves de la IA y los números configurados vivirán en `.env`, que no se sube a Git. La sesión de WhatsApp, la base de datos y las fotos tampoco se suben a Git.

## Cómo sé que está listo

1. Arranco el bot, escaneo el QR con el número de prueba y en consola veo la lista de mis grupos.
2. Le escribo "grupos" y activo un grupo de prueba con "revisar", sin tocar archivos. Publico o reenvío ahí 5 inmuebles inventados (uno con foto) y 2 mensajes que no son inmuebles. En consola veo que guardó los 5 y descartó los 2.
3. Desde mi chat conmigo mismo escribo "necesito un galpón de 3000 metros" y recibo como máximo 3 inmuebles, cada uno en un solo mensaje, con foto si tenía y contacto.
4. Escribo "mándame 20" y recibo como máximo 5. Escribo "más" y recibo el siguiente bloque.
5. Escribo "busco algo" y el bot me pregunta tipo, zona y tamaño en vez de buscar.
6. Desde otro número le escribo al bot y no responde.
7. Las pruebas automáticas pasan (`npm test`).
8. En los logs no aparece ningún teléfono completo ni la clave de la IA.

## Fuera de alcance

- Servidor VPS y funcionamiento 24/7.
- Los 200 grupos reales y el número real de la clienta.
- Panel web, varios usuarios, estadísticas.
- Correr el modelo de IA en máquina propia (se usa por API).
- Reconocer un inmueble repetido cuando sus publicaciones no traen ni metraje ni precio.
- Responder audios o leer fotos sin texto.
