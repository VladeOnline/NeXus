export function demoReply(question) {
    const q = question.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (/comparti|ingrese|introduje|escribi|di mi|puse/.test(q) && /contrasena|clave|codigo|datos/.test(q)) {
      return 'Si compartiste una contraseña, cámbiala desde la aplicación o web oficial, usando un dispositivo de confianza. Si la reutilizaste, cambia también las otras cuentas. Revisa las sesiones abiertas y cierra las que no reconozcas.\n\nSi compartiste un código, contacta al servicio por un canal oficial y revisa la actividad de la cuenta. Si diste datos bancarios, comunícate con tu banco de inmediato.\n\nEsta es una respuesta de ejemplo; no puedo revisar tu cuenta.';
    }
    if (/codigo|verificacion|otp|doble factor|2fa/.test(q)) {
      return 'No compartas un código de verificación con otra persona, aunque diga ser del soporte o de tu banco. Podría usarlo para entrar a tu cuenta.\n\nSi no solicitaste el código, revisa la actividad desde la aplicación oficial. Si ya lo compartiste, contacta al servicio por un canal oficial cuanto antes.';
    }
    if (/descarg|instal|archivo|adjunto/.test(q)) {
      return 'Si solo descargaste un archivo sospechoso, evita abrirlo y analízalo con la protección de seguridad de tu dispositivo.\n\nSi lo ejecutaste o instalaste y sospechas una infección, desconecta el dispositivo de la red y pide ayuda a soporte técnico. Usa otro dispositivo de confianza para proteger tus cuentas. No vuelvas a ejecutar el archivo.';
    }
    if (/abri|entre|hice clic|hice click|pulse|toque/.test(q) && /enlace|link|pagina|sitio/.test(q)) {
      return 'Cierra la página y no introduzcas datos, descargues archivos ni aceptes permisos. Abrir un enlace por sí solo no confirma que tu dispositivo esté comprometido.\n\nSi escribiste una contraseña, cámbiala desde el sitio oficial. Si descargaste o ejecutaste algo, revisa el dispositivo con su protección de seguridad.\n\n¿Llegaste a introducir datos o descargar algún archivo? Puedes contarlo sin incluir información privada.';
    }
    if (/correo|email|remitente|phishing/.test(q)) {
      return 'Para revisar un correo, fíjate en la dirección completa del remitente y en el dominio de los enlaces. Un nombre o logotipo conocido no garantiza que sea auténtico.\n\nDesconfía de la urgencia, amenazas, premios inesperados y solicitudes de contraseñas o códigos. Para verificar el aviso, abre por tu cuenta la aplicación oficial o escribe la dirección conocida en el navegador. Evita responder al correo sospechoso.';
    }
    if (/contrasena|clave|cuenta/.test(q)) {
      return 'Usa una contraseña larga y diferente para cada cuenta. Un gestor de contraseñas puede ayudarte a crearlas y guardarlas. Activa la verificación en dos pasos cuando esté disponible.\n\nSi sospechas que alguien accedió, cambia la contraseña desde el servicio oficial, revisa las sesiones y comprueba que tus métodos de recuperación sigan siendo tuyos.';
    }
    if (/enlace|link|dominio|url/.test(q)) {
      return 'Revisa el dominio completo: puede contener letras cambiadas o palabras que imitan a una entidad. El candado y HTTPS indican una conexión cifrada, pero no demuestran que el sitio sea legítimo.\n\nPara entrar a tu cuenta, usa la aplicación oficial o una dirección que ya conozcas. Esta demostración no visita enlaces ni puede certificar que sean seguros.';
    }
    return 'Esta demostración tiene respuestas preparadas sobre correos falsos, enlaces sospechosos, contraseñas, códigos de verificación y archivos descargados. Todavía no interpreta consultas con IA.\n\nPrueba una pregunta rápida o describe uno de esos casos, sin incluir datos privados. Para un caso distinto, verifica con el soporte oficial del servicio involucrado.';
  }
