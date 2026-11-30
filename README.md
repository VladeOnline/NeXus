# NeXus

Sitio educativo sobre prevención de fraudes digitales, basado en el diseño de Canva. Preguntas frecuentes públicas con respuestas preparadas y chat privado del propietario con Gemini.

## Abrir el sitio

Necesitas Node.js 22.9 o superior. No hay dependencias que instalar ni compilación.

Desde la terminal, en la carpeta del proyecto:

```powershell
npm.cmd start
```

Abre **http://127.0.0.1:3000**. Para detener el servidor, presiona Ctrl + C. Para reiniciar automáticamente al cambiar el código, usa `npm.cmd run dev`.

Abrir `index.html` con doble clic permite ver el diseño, pero el chat necesita el servidor. Las fuentes y algunos iconos se cargan desde Internet.

## Activar Gemini

Las preguntas frecuentes son públicas y no llaman a ningún proveedor. La escritura libre requiere la contraseña del propietario, incluso al usar Gemini.

1. Si no tienes `.env`, copia `.env.example` con `Copy-Item .env.example .env`. No sobrescribas tu archivo privado si ya existe.
2. Crea una clave de Gemini en [Google AI Studio](https://aistudio.google.com/api-keys).
3. En `.env`, configura:

   ```dotenv
   CHAT_MODE=gemini
   GEMINI_API_KEY=tu-clave-de-google
   GEMINI_MODEL=gemini-3.5-flash-lite
   OWNER_PASSWORD=tu-contraseña-privada-de-al-menos-16-caracteres
   ```

4. Reinicia el servidor con `npm.cmd start`, abre la página e inicia sesión desde **Acceso del propietario**. El aviso indicará Gemini como proveedor de las consultas privadas.

La integración usa [generateContent](https://ai.google.dev/api/generate-content) con el contexto reciente e instrucciones de seguridad. No habilita herramientas de búsqueda ni visita enlaces. [Gemini 3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) está listado con nivel gratuito en la [tabla de precios](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite); la disponibilidad y las cuotas dependen de tu proyecto. Usar una clave de un proyecto con facturación puede generar cargos según las condiciones de Google: el código no puede determinar ni garantizar tu nivel gratuito. En el nivel gratuito, Google indica que el contenido puede utilizarse para mejorar sus productos; usa consultas de ejemplo sin datos privados.

La clave solo se envía desde el backend, en una cabecera, y no se expone al navegador. Si falta la clave o se agota la cuota, se muestra el error correspondiente. Puedes seleccionar `demo` para no usar ninguna API.

El servidor escucha en `127.0.0.1` por defecto, para uso local. `HOST` y `PORT` se pueden configurar en `.env`. Si el puerto 3000 está ocupado, cambia `PORT` y abre esa nueva dirección.

## Funciones

- Navegación entre inicio, análisis, casos, reporte y acerca de NeXus.
- Modo claro y oscuro, y menú adaptable a pantallas pequeñas.
- Filtros de casos y formulario de reporte con validación.
- Seis preguntas frecuentes públicas con respuestas fijas, sin consumir la API.
- Chat privado del propietario con contexto reciente, cancelación al reiniciar y mensajes de error.

El análisis presenta un resultado de ejemplo. Los reportes son simulados: no se envían ni se almacenan.

## Asistente de consultas

Pulsa **Asistente NeXus** en la esquina inferior derecha y elige una pregunta frecuente. El navegador muestra su respuesta preparada desde el catálogo `/api/faqs`, sin enviarla a Gemini. Las FAQ no se incorporan al historial privado que se transmite al proveedor. Una pregunta idéntica escrita por el propietario también se responde desde el catálogo; el backend comprueba este caso antes de llamar a la IA.

La escritura libre aparece al iniciar sesión como propietario. Enter envía la consulta; Mayús + Enter añade una línea. Escape cierra el panel y **Reiniciar** limpia la conversación. **Cerrar sesión** revoca la sesión y borra la conversación mostrada.

En modo **demo**, el backend devuelve respuestas preparadas sobre correos falsos, enlaces, contraseñas, códigos y archivos. No consulta una IA y no tiene memoria semántica de preguntas anteriores.

En modo **gemini**, el navegador envía la pregunta y hasta cuatro intercambios recientes al backend. El servidor consulta Gemini con instrucciones de seguridad.

El proyecto no escribe conversaciones en archivos ni en una base de datos. El historial vive en la memoria del navegador y se elimina al recargar o pulsar Reiniciar. En modo IA, las consultas se transmiten al proveedor seleccionado. En Gemini se aplican las condiciones de datos del proyecto y del nivel de uso. El asistente no visita enlaces ni accede a tus cuentas.

## Backend

| Ruta | Método | Función |
| --- | --- | --- |
| `/api/health` | GET | Estado del servidor, modo del chat y disponibilidad de configuración. No consulta Gemini. |
| `/api/faqs` | GET | Catálogo público con preguntas y respuestas preparadas. No llama a Gemini. |
| `/api/auth/login` | POST | Recibe `{ "password": "…" }` y crea la sesión privada del propietario. |
| `/api/auth/logout` | POST | Revoca la sesión y elimina la cookie. |
| `/api/chat` | POST | Exige sesión para preguntas nuevas. Devuelve `reply` y modo `demo` o `gemini`; las FAQ reconocidas devuelven modo `faq` sin IA. |

Ejemplo de cuerpo para `/api/chat`:

```json
{ "messages": [{ "role": "user", "content": "Abrí un enlace sospechoso, ¿qué hago?" }] }
```

La conversación debe alternar mensajes `user` y `assistant`, empezar y terminar con `user`, incluir como máximo 11 mensajes y sumar hasta 16.000 caracteres. Cada consulta admite 1.200 caracteres. Se limita el cuerpo a 32 KiB y el envío a 20 solicitudes por minuto por dirección local. La llamada al proveedor tiene un tiempo máximo de 30 segundos. Los errores devuelven `{ "error": { "code": "…", "message": "…" } }` con un estado HTTP adecuado.

Solo se sirven el HTML, CSS y JavaScript públicos. El código del backend, las pruebas, Git y `.env` no son archivos públicos. `chat.js` contiene la interfaz del asistente; la autorización y la clave permanecen en el backend.

Las sesiones usan cookies HttpOnly y SameSite=Strict, duran dos horas y se guardan solo en memoria del servidor. Reiniciar el proceso invalida las sesiones. Al publicar con HTTPS se usa una cookie Secure con prefijo `__Host-`. Hay un máximo de cinco sesiones activas y límites de intentos de inicio de sesión. Aunque alguien llame directamente a `/api/chat`, las consultas nuevas se rechazan con 401 si no está autenticado.

## Publicar el producto

El sitio puede ser público; los visitantes usarán las FAQ sin acceso a tu cuota de IA. Este cambio prepara esa separación de acceso, pero no despliega el sitio por sí solo.

En el alojamiento de Node, configura las variables como secretos del servicio, sin subir `.env`:

```dotenv
NODE_ENV=production
HOST=0.0.0.0
PUBLIC_ORIGIN=https://tu-dominio.example
OWNER_PASSWORD=tu-contraseña-privada-de-al-menos-16-caracteres
CHAT_MODE=gemini
GEMINI_API_KEY=tu-clave-de-google
GEMINI_MODEL=gemini-3.5-flash-lite
```

Usa el puerto que asigne el alojamiento, configura HTTPS y conserva el encabezado Host público al pasar por el proxy. `PUBLIC_ORIGIN` debe ser el origen HTTPS exacto, sin rutas; se usa para verificar el origen de las solicitudes y activar la cookie segura. En modo producción el servidor exige esa configuración. Al ser sesiones en memoria, esta versión está preparada para una sola instancia del backend.

## Pruebas

```powershell
npm.cmd test
```

Las pruebas usan servidores locales temporales y respuestas simuladas de Gemini; no requieren claves ni consumen las API. Cubren las FAQ sin IA, bloqueo de visitantes, inicio y cierre de sesión, caducidad, cookies seguras, validación, contexto, errores, límites y archivos privados. También verifican que los fragmentos de razonamiento no se muestren como respuesta y que se manejen los bloqueos de seguridad y las respuestas incompletas.

Con el servidor iniciado en modo demo, también puedes probar la interfaz en Chrome:

```powershell
node scripts/check-performance.mjs performance/results.json
```

El script comprueba las FAQ públicas, los temas, la navegación y el diseño móvil. Genera capturas y mediciones; es opcional. Si usas otro puerto, configura `NEXUS_URL` antes de ejecutarlo. Para probar también la sesión privada, establece `NEXUS_TEST_OWNER_PASSWORD` con la contraseña de un servidor local de prueba en modo demo. El script rechaza esa prueba privada si el servidor está en modo IA, para evitar consumo. La integración real debe verificarse después de configurar una clave válida del proveedor elegido.
