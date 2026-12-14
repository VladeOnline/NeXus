# NeXus

Sitio educativo sobre prevención de fraudes digitales, basado en el diseño de Canva. Preguntas frecuentes públicas con respuestas preparadas y chat privado del propietario con Gemini.

## Abrir el sitio

El logo fue creado por Gaudy Jhoelly López Rizo (Gaudi), integrante del equipo. Se utiliza la versión del escudo con huella dactilar en tonos turquesa, con el nombre en Outfit. `assets/nexus-logo.svg` es la versión estática para el encabezado y la pestaña del navegador; la portada utiliza la misma geometría con trazado inicial, escaneo y flotado suave, con colores adaptados al tema. El movimiento se pausa fuera de pantalla y respeta la preferencia de movimiento reducido.

Necesitas Node.js 24.14 o superior. No hay dependencias que instalar ni compilación. La base de datos SQLite se crea automáticamente al iniciar.

El fondo usa Motion Mini 14.11.1, cargado desde jsDelivr al habilitar movimiento. Anima transformaciones de luces, una aurora y un aro decorativo en ambos temas, sin animar filtros ni gradientes. Si el CDN falla, usa Web Animations del navegador. Las secciones se deslizan hacia la derecha con una sola animación de 220 a 280 ms; el fondo se pausa durante ese cambio para evitar movimientos superpuestos. Las tarjetas inferiores aparecen al desplazarse y el escudo conserva órbitas animadas y profundidad bajo el cursor. Las transiciones se cancelan al navegar otra vez. En móviles se reduce el número de capas; los efectos se pausan al ocultar la pestaña y se detienen con la preferencia de movimiento reducido. No requiere instalar plugins ni ejecutar una compilación.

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

El analizador evalúa el contenido enviado mediante reglas locales y consulta la base de señales activas, sin consumir Gemini. Identifica presión, solicitudes de datos sensibles, premios, pagos y características de enlaces; también busca coincidencias con aportes revisados de la comunidad. No visita las direcciones ni verifica su reputación: un resultado sin señales no garantiza seguridad. El resultado se guarda sin conservar el texto original del análisis.

Los reportes se guardan en la base de datos y reciben una referencia. Son reportes internos de NeXus; no se envían a autoridades ni bancos. No incluyas contraseñas, códigos ni datos bancarios en la descripción.

## Base de datos y panel privado

La aplicación usa SQLite a través de [node:sqlite](https://nodejs.org/docs/latest-v24.x/api/sqlite.html), incluido en Node. No necesita MySQL ni una cuenta en MongoDB. Esta implementación no cumple un requisito específico de usar MongoDB Atlas si la rúbrica lo exige.

`DATABASE_PATH` configura la ubicación; por defecto es `data/nexus.sqlite`, relativa a la carpeta desde la que inicias el programa. La carpeta se crea automáticamente y está excluida de Git. Nunca se sirve por HTTP. Las migraciones en `backend/database.js` llegan a `PRAGMA user_version=2` y conservan los registros de la versión anterior.

| Tabla | Datos que conserva |
| --- | --- |
| `reports` | Referencia UUID, identificador de envío único, tipo, medio, descripción, contenido aportado voluntariamente para revisión privada, estados de atención/revisión y fechas. |
| `analyses` | Referencia UUID, tipo, clasificación, puntuación de reglas, señales, versión del evaluador y fecha. No guarda el texto ni el enlace originales. |
| `knowledge` | Huellas SHA-256 de mensajes/enlaces y combinaciones de características, con origen, peso y activación. No contiene el texto original reportado. |
| `report_indicators` | Relación entre cada reporte y las señales extraídas. Evita duplicar señales idénticas. |

Las consultas usan parámetros SQL y restricciones de valores. Reenviar un reporte con el mismo identificador y contenido devuelve su referencia anterior, sin duplicarlo. Los listados privados tienen paginación y filtros. Las sesiones y las conversaciones del chat siguen en memoria; la base de datos no guarda claves, contraseñas ni conversaciones.

Abre directamente `http://localhost:3000/#propietario` e introduce tu `OWNER_PASSWORD`. El acceso no aparece en el pie de página. Puedes consultar estadísticas, reportes e historial de análisis, filtrar reportes y cambiar su estado entre **Pendiente**, **En revisión** y **Cerrado**. El panel y el chat comparten sesión. Ocultar el acceso es un cambio visual: la autenticación del servidor sigue protegiendo los registros, aunque alguien conozca la dirección o llame directamente a la API.

## Cómo crece la base de señales

1. Cada evaluación consulta las señales activas y devuelve las coincidencias junto con el resultado. La base empieza con tres combinaciones preventivas; no incluye listas inventadas de sitios fraudulentos.
2. Desde el resultado, **Reportar este contenido** copia el mensaje o enlace al formulario. También se puede completar ese campo directamente. Es opcional y tiene un límite de 4.000 caracteres. Su aviso informa que se guardará de forma privada para revisión; no incluyas contraseñas, datos personales ni enlaces de acceso.
3. El servidor extrae huellas de enlaces y mensajes. En mensajes, propone además una combinación de tres palabras de un vocabulario preventivo limitado. Si no se aporta contenido, solo busca enlaces en la descripción; no inventa características a partir del relato.
4. El aporte queda **pendiente** y no influye en los análisis. En el panel, revisa **Ver contenido reportado**, la descripción y las características propuestas. Usa **Aprobar señales** cuando haya evidencia suficiente o **Descartar aporte** en caso contrario. Cerrar un reporte no equivale a aprobar sus señales.
5. Las nuevas evaluaciones pueden reconocer el enlace concreto, el mismo mensaje normalizado o una combinación de palabras revisada en un mensaje diferente. La coincidencia se presenta como un aporte revisado, nunca como prueba definitiva de fraude.
6. En **Base de señales**, el propietario puede desactivar una señal equivocada o activarla manualmente. La desactivación manual se mantiene al revisar otros reportes. Descartar el último aporte que sustenta una señal la retira, salvo que el propietario la active después de forma explícita.

Los enlaces se comparan completos mediante huella, conservando ruta y consulta y omitiendo el fragmento `#…`. No se bloquea un dominio entero por un solo enlace. Los mensajes se normalizan en mayúsculas/minúsculas, acentos y separación de palabras. Las huellas son identificadores para comparar, no un mecanismo de cifrado para guardar secretos. Repetir reportes no multiplica el peso de una señal; la contribución de la base está acotada. No hay entrenamiento automático de Gemini ni uso de la API para este recorrido.

La revisión es humana: NeXus no verifica por sí solo que un reporte sea verdadero. Los aportes de visitantes nunca se aprueban por volumen de votos. Los análisis históricos conservan su resultado; aprobar o retirar señales afecta las evaluaciones nuevas.

Para respaldar los datos: detén NeXus con Ctrl + C y copia la carpeta `data` a una ubicación privada. Para restaurarla, con el servidor detenido, recupera esa copia en la misma ruta. No subas estos archivos a Git. En un alojamiento usa un disco persistente y configura `DATABASE_PATH` hacia ese disco: si el alojamiento elimina archivos al reiniciar, perderás los datos sin ese almacenamiento.

## Educación y prevención

**Aprender** ofrece cuatro lecciones públicas con ejemplos, motivos y pasos concretos: mensajes engañosos, enlaces, protección de cuentas y descargas. Cada una propone un hábito y enlaza una fuente oficial de [FTC](https://consumer.ftc.gov/articles/how-recognize-avoid-phishing-scams), [FBI](https://www.fbi.gov/how-we-can-help-you/online-safety/stay-safe-online-simple-tips-for-adults) u [OCC](https://www.occ.gov/topics/consumers-and-communities/consumer-protection/fraud-resources/phishing-attack-prevention.html). Los contenidos y cuatro ejercicios están definidos en `backend/education.js` y disponibles sin autenticación en `GET /api/education`.

La práctica explica por qué una respuesta reduce el riesgo y muestra una alternativa cuando hay un error. El resultado es orientativo, sin certificados ni garantías de protección. Puedes repetirla. Las lecciones repasadas y el indicador de práctica completada se guardan mediante `localStorage` solo en ese navegador; se pueden borrar desde **Borrar mi progreso**. No se envían respuestas o puntuaciones al backend ni se convierten en reportes.

Cada análisis recomienda hasta tres lecciones relacionadas con las señales encontradas. **Ver pasos de prevención** abre directamente la lección correspondiente. El contenido educativo funciona sin IA. El asistente privado también tiene instrucciones para explicar el motivo de sus consejos y proponer hábitos preventivos sin culpabilizar a la persona.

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
| `/api/analyses` | POST | Recibe `{ "type": "mensaje", "content": "…" }`. Evalúa y guarda únicamente el resultado. |
| `/api/reports` | POST | Recibe `{ "type": "mensaje", "medium": "correo", "description": "…", "requestId": "UUID" }`. Guarda el reporte y devuelve su referencia. |
| `/api/admin/stats` | GET | Estadísticas; requiere sesión del propietario. |
| `/api/admin/reports` | GET | Reportes privados; acepta `limit` (1–100), `offset` y `status`. |
| `/api/admin/analyses` | GET | Historial de resultados privado; acepta `limit` y `offset`. |
| `/api/admin/reports/:id/status` | POST | Actualiza `{ "status": "pendiente" }`; admite también `en_revision` o `cerrado`. Requiere sesión. |
| `/api/admin/reports/:id/review` | POST | Recibe `{ "decision": "aprobado" }` o `rechazado`. Solo el propietario puede incorporar o descartar señales. |
| `/api/admin/knowledge` | GET | Catálogo privado de señales con paginación. |
| `/api/admin/knowledge/:id/active` | POST | Recibe `{ "active": false }` o `true`. Permite retirar o activar una señal desde el panel. |

Ejemplo de cuerpo para `/api/chat`:

```json
{ "messages": [{ "role": "user", "content": "Abrí un enlace sospechoso, ¿qué hago?" }] }
```

La conversación debe alternar mensajes `user` y `assistant`, empezar y terminar con `user`, incluir como máximo 11 mensajes y sumar hasta 16.000 caracteres. Cada consulta admite 1.200 caracteres. Se limita el cuerpo a 32 KiB y el envío a 20 solicitudes por minuto por dirección local. La llamada al proveedor tiene un tiempo máximo de 30 segundos. Los errores devuelven `{ "error": { "code": "…", "message": "…" } }` con un estado HTTP adecuado.

Los reportes admiten descripciones de 10 a 500 caracteres y hasta 5 envíos por minuto por dirección de conexión; los análisis admiten de 5 a 4.000 caracteres y 20 por minuto. Hay límites globales adicionales. El límite por dirección usa la conexión al servidor y puede agrupar usuarios detrás de un proxy.

Solo se sirven el HTML, CSS y JavaScript públicos. El código del backend, la base de datos, las pruebas, Git y `.env` no son archivos públicos. `chat.js` contiene la interfaz del asistente y `admin.js` el panel; la autorización y la clave permanecen en el backend.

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
DATABASE_PATH=/ruta-del-disco-persistente/nexus.sqlite
```

Usa el puerto que asigne el alojamiento, configura HTTPS y conserva el encabezado Host público al pasar por el proxy. `PUBLIC_ORIGIN` debe ser el origen HTTPS exacto, sin rutas; se usa para verificar el origen de las solicitudes y activar la cookie segura. En modo producción el servidor exige esa configuración. Al ser sesiones en memoria, esta versión está preparada para una sola instancia del backend.

## Pruebas

```powershell
npm.cmd test
```

Las pruebas usan bases de datos temporales y respuestas simuladas de Gemini; no requieren claves ni consumen las API. Cubren persistencia al reabrir SQLite, reportes sin duplicados, consultas SQL parametrizadas, reglas de análisis, paginación, cambios de estado, permisos, FAQ sin IA, autenticación, cookies, validación, errores y límites. No escriben datos de prueba en la base de datos de uso normal.

Con el servidor iniciado en modo demo, también puedes probar la interfaz en Chrome:

```powershell
node scripts/check-performance.mjs performance/results.json
```

El script comprueba las FAQ públicas, los temas, la navegación y el diseño móvil. Genera capturas y mediciones; es opcional. Si usas otro puerto, configura `NEXUS_URL` antes de ejecutarlo. Para probar también la sesión privada, establece `NEXUS_TEST_OWNER_PASSWORD` con la contraseña de un servidor local de prueba en modo demo. El script rechaza esa prueba privada si el servidor está en modo IA, para evitar consumo. La integración real debe verificarse después de configurar una clave válida del proveedor elegido.

El recorrido del navegador crea análisis y un reporte de prueba; úsalo en una instancia separada con `DATABASE_PATH=:memory:` para no llenar la base real. Si habilitas las pruebas privadas, también comprueba aprobación de aportes, reconocimiento posterior, listados, cambios de estado, salida segura de texto y cierre de sesión del panel.

## Recorrido para la presentación

Para probar enlaces con y sin coincidencias, consulta `examples/test-links.json`. Se precargan tres simulaciones `.invalid` con `npm.cmd run seed:demo`: crea reportes identificados como `[PRUEBA FICTICIA NEXUS]`, aprueba sus señales y los deja cerrados. El comando puede repetirse sin duplicarlos y no visita enlaces ni consume IA. Los otros siete ejemplos no se incorporan. Los controles legítimos no se guardan como señales de riesgo; el caso `LIMITE-1` muestra que «sin señales» no significa seguro. Los resultados esperados corresponden a la base inicial con esos tres aportes activos y pueden cambiar si posteriormente se reportan o desactivan ejemplos.

1. Ejecuta `npm.cmd start` y abre `http://127.0.0.1:3000`.
2. En **Analizar**, elige Mensaje y prueba: `Urgente: tu cuenta será bloqueada. Envíanos tu contraseña.` Revisa las señales detectadas. Un enlace como `https://ejemplo.com` dará un resultado diferente, sin garantizar seguridad.
3. En **Reportar**, completa tipo, medio y descripción sin datos privados. Guarda la referencia recibida.
4. Abre `http://127.0.0.1:3000/#propietario`, inicia sesión y localiza ese reporte. Cámbialo a **En revisión** o **Cerrado**; revisa el historial de análisis.
5. Detén y reinicia el servidor para comprobar que los registros siguen allí. Las sesiones caducan al reiniciar, por lo que tendrás que volver a entrar.
6. Abre el asistente y elige una FAQ: no usa IA. Las consultas libres del propietario usan Gemini si está configurado y tiene cuota disponible.
