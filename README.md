# Pipo

Pipo es un asistente local por WhatsApp para agentes inmobiliarios. Escucha publicaciones en grupos de WhatsApp autorizados, extrae con IA los datos de cada inmueble (tipo, operación, zona, metraje, precio, habitaciones, baños y contacto) junto con su foto, y los guarda en una base SQLite local. Cuando la agente le escribe por chat privado, interpreta la consulta, puntúa las mejores opciones y responde con un límite estricto de resultados y una cola con control de velocidad.

> [!WARNING]
> **Usa únicamente un número de prueba.**
> Pipo se conecta a WhatsApp mediante `baileys` (automatización no oficial de WhatsApp Web). Existe riesgo de bloqueo temporal o permanente de la cuenta si WhatsApp detecta actividad automatizada. **No uses tu número personal ni el número comercial real de producción durante las pruebas.**

## Requisitos

- **Node.js 22** o superior (usa `process.loadEnvFile()` nativo y módulos ESM).
- **npm** (incluido con Node.js).
- Una clave de API compatible con OpenAI (por ejemplo, [OpenRouter](https://openrouter.ai/) o NVIDIA NIM) para consultar el modelo `nvidia/nemotron-3.5-lightning-30b-a3b` u otro modelo compatible.

## Instalación

```bash
npm install
```

## Configuración (`.env`)

1. Copia la plantilla de ejemplo:

   ```bash
   cp .env.example .env
   ```

   En PowerShell (Windows):

   ```powershell
   Copy-Item .env.example .env
   ```

2. Edita `.env` y completa las variables:

| Variable | Obligatoria | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `LOG_LEVEL` | No | `info` | Nivel de logs (`fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`). |
| `IA_BASE_URL` | No | `https://integrate.api.nvidia.com/v1` | URL base de la API compatible con OpenAI. |
| `IA_API_KEY` | Sí | — | Clave secreta de tu proveedor de IA. |
| `IA_MODELO` | No | `nvidia/nemotron-3.5-lightning-30b-a3b` | Identificador del modelo de IA. |
| `NUMERO_AGENTE` | No | *(vacío)* | Otro número autorizado a consultar en privado. El chat contigo mismo siempre funciona. |
| `ENVIO_MS_ENTRE_MENSAJES` | No | `3000` | Espera mínima en milisegundos entre mensajes salientes. |
| `ENVIO_MAX_POR_MINUTO` | No | `20` | Máximo de mensajes salientes permitidos en una ventana de 60 segundos. |

Los grupos se eligen escribiéndole a Pipo en el chat contigo mismo: `ayuda`, `grupos`, `revisar 1, 3`, `quitar 2`.

## Cómo correr Pipo

- **Modo desarrollo (recarga automática):**

  ```bash
  npm run dev
  ```

- **Modo normal:**

  ```bash
  npm start
  ```

Al arrancar por primera vez:
1. Aparecerá un código QR en la consola.
2. Escanéalo desde WhatsApp en tu **teléfono con el número de prueba** (*Dispositivos vinculados*).
3. La sesión se guarda en `auth/` para no pedir QR en los siguientes arranques.
4. La base de datos se crea en `data/pipo.db` y las fotos descargadas en `data/fotos/`.
5. Para detener el bot ordenadamente, presiona `Ctrl + C`.

Si cierras la sesión desde el teléfono, Pipo lo registrará en consola; borra la carpeta `auth/` y vuelve a arrancar para escanear el QR de nuevo.

## Cómo probar

Todas las pruebas usan dobles falsos para la IA y WhatsApp (no consumen red ni API real):

- **Verificación de tipos estricto:**

  ```bash
  npm run typecheck
  ```

- **Suite de pruebas (Vitest):**

  ```bash
  npm test
  ```
