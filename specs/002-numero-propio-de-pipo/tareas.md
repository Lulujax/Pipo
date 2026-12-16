# Tareas — 002 Pipo con su propio número

## T1. Prueba de agenda: ¿llegan los nombres guardados?
- Cubre: RF-10
- Hecho cuando: con la conexión de Luis se registra en consola, sin mostrar teléfonos completos, cuántos contactos llegan con nombre guardado y se confirma si sirve para RF-10. Decide qué opciones de nombre usamos.
- [ ] Hecha y probada

## T2. Separar conexiones y sesiones
- Cubre: RF-1, RF-2, RF-5
- Hecho cuando: existen dos sesiones guardadas por separado, la de Sandra no tiene función de enviar, y pruebas lo verifican.
- [ ] Hecha y probada

## T3. Reconexión independiente y estado
- Cubre: RF-4, RF-6
- Hecho cuando: caer una conexión no apaga la otra y `estado` muestra las dos. Pruebas.
- [ ] Hecha y probada

## T4. Chat privado con Pipo y números autorizados
- Cubre: RF-3, RF-14
- Hecho cuando: en `abierto` Pipo responde a cualquiera por su chat privado y en `solo-agente` solo al número de Sandra. Pruebas.
- [ ] Hecha y probada

## T5. Descargar y reenviar fotos
- Cubre: RF-7, RF-8
- Hecho cuando: las fotos del inmueble se descargan de la conexión de Sandra y se envían por la de Pipo, y una foto que falla no detiene las demás. Pruebas.
- [ ] Hecha y probada

## T6. Ficha de contacto
- Cubre: RF-9, RF-10, RF-11, RF-12
- Hecho cuando: cada inmueble sale con su tarjeta de contacto con el mejor nombre disponible, una segunda tarjeta si hay otro teléfono, y sin número no se envía. Pruebas.
- [ ] Hecha y probada

## T7. Armar el inmueble completo y ajustar el ritmo
- Cubre: RF-7, RF-13
- Hecho cuando: descripción, fotos y ficha salen en orden, seguidas de separador y 7 segundos de espera, por la conexión de Pipo. Pruebas.
- [ ] Hecha y probada

## T8. Fallos explicados a Sandra
- Cubre: RF-15
- Hecho cuando: una foto o un inmueble que falla no detiene los demás y Sandra recibe una frase que dice qué faltó. Pruebas.
- [ ] Hecha y probada
