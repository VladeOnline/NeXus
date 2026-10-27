# NeXus

Prototipo educativo sobre prevenci?n de fraudes digitales, basado en el dise?o de Canva.

## Abrir el sitio

Abre `index.html` en tu navegador. No requiere instalaci?n ni compilaci?n.
Las fuentes y los iconos Lucide se cargan desde Internet. Los estilos y las interacciones se cargan desde `nexus.css` y `nexus.js`.

## Funciones

- Navegaci?n entre inicio, an?lisis, casos, reporte y acerca de NeXus.
- Modo claro y oscuro, y men? adaptable a pantallas peque?as.
- Filtros de casos y formulario de reporte con validaci?n.

El análisis presenta un resultado de ejemplo. Los reportes son simulados: no se envían ni se almacenan.

## Asistente de consultas

Pulsa **Asistente NeXus** en la esquina inferior derecha. Puedes escribir o elegir una pregunta rápida. Enter envía la consulta; Mayús + Enter añade una línea. Escape cierra el panel y **Reiniciar** limpia la conversación.

El asistente muestra respuestas locales preparadas sobre correos falsos, enlaces, contraseñas, códigos de verificación y archivos descargados. No está conectado a una IA, no visita enlaces y no envía ni almacena las consultas. La conversación permanece solo en memoria y desaparece al recargar la página.

Para integrar IA real, se debe sustituir la respuesta de demostración en `nexus.js` por una llamada a un backend. Las credenciales del proveedor deben permanecer en el servidor.

`scripts/check-performance.mjs` también comprueba el chat y genera capturas en ambos temas y en móvil. Es opcional y no es necesario para abrir la página.
