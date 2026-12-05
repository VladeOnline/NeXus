export const sources = [
  { id: 'ftc', title: 'FTC · Reconocer y evitar el phishing (inglés)', url: 'https://consumer.ftc.gov/articles/how-recognize-avoid-phishing-scams' },
  { id: 'fbi', title: 'FBI · Hábitos de seguridad digital (inglés)', url: 'https://www.fbi.gov/how-we-can-help-you/online-safety/stay-safe-online-simple-tips-for-adults' },
  { id: 'occ', title: 'OCC · Prevención del phishing (inglés)', url: 'https://www.occ.gov/topics/consumers-and-communities/consumer-protection/fraud-resources/phishing-attack-prevention.html' },
];

export const lessons = [
  { id: 'pausa', title: 'Haz una pausa antes de responder', category: 'Mensajes', source: 'ftc',
    why: 'La presión y los premios inesperados buscan que actúes sin comprobar la historia.',
    example: '“Tu cuenta se bloqueará hoy. Entra aquí para verificarla.”',
    steps: ['No respondas ni uses el enlace del aviso.', 'Abre por tu cuenta la aplicación oficial y comprueba si existe la alerta.', 'Si tienes dudas, contacta al servicio por un canal que ya conozcas.'],
    habit: 'Antes de actuar, verifica por otro canal.' },
  { id: 'enlaces', title: 'Comprueba a dónde te quieren llevar', category: 'Enlaces', source: 'occ',
    why: 'Un nombre conocido o un candado no demuestran que el remitente sea legítimo.',
    example: 'Un logotipo bancario puede copiarse en un mensaje falso.',
    steps: ['Desconfía de solicitudes inesperadas de información financiera.', 'Escribe la dirección oficial que ya conoces o usa tu marcador guardado.', 'No inicies sesión desde un enlace que no hayas verificado.'],
    habit: 'Entra desde tu aplicación o marcador habitual.' },
  { id: 'cuentas', title: 'Pon una segunda barrera a tus cuentas', category: 'Cuentas', source: 'fbi',
    why: 'Reutilizar una contraseña permite que una filtración afecte varias cuentas.',
    example: 'La contraseña del correo también abre tus redes sociales.',
    steps: ['Usa una contraseña larga y diferente en cada servicio; un gestor puede ayudarte.', 'Activa la verificación en dos pasos; usa una clave de acceso o passkey cuando esté disponible.', 'No entregues códigos a otras personas ni apruebes accesos que no iniciaste.'],
    habit: 'Protege primero tu correo: suele permitir recuperar otras cuentas.' },
  { id: 'archivos', title: 'Cuida lo que descargas y actualiza', category: 'Dispositivo', source: 'fbi',
    why: 'Los archivos y las aplicaciones de origen dudoso pueden instalar software dañino.',
    example: 'Un supuesto recibo te pide instalar una aplicación para verlo.',
    steps: ['Instala aplicaciones y descarga archivos desde fuentes de confianza.', 'Mantén el sistema y las aplicaciones actualizados.', 'No abras adjuntos inesperados; confirma con quien supuestamente los envió por otro canal.'],
    habit: 'Revisa hoy si tienes actualizaciones pendientes.' },
];

export const quiz = [
  { id: 'urgencia', lessonId: 'pausa', question: 'Un SMS amenaza con bloquear tu cuenta en diez minutos. ¿Cuál es el mejor primer paso?',
    options: ['Entrar al enlace antes de que termine el plazo.', 'Abrir la aplicación oficial y revisar el aviso.', 'Responder al SMS con tu código.'], correct: 1,
    explanation: 'Comprobar el aviso de forma independiente evita seguir las instrucciones de quien envió el SMS.' },
  { id: 'candado', lessonId: 'enlaces', question: 'Una página tiene candado y el logotipo de tu banco. ¿Eso basta para confiar?',
    options: ['Sí, el candado verifica al banco.', 'Sí, un logotipo no se puede copiar.', 'No; debo comprobar que llegué por un canal oficial.'], correct: 2,
    explanation: 'La apariencia no acredita a la entidad. Inicia el contacto desde una dirección que ya conozcas.' },
  { id: 'codigo', lessonId: 'cuentas', question: 'Alguien dice ser soporte y te pide el código que acabas de recibir. ¿Qué haces?',
    options: ['No lo comparto y verifico la solicitud por el soporte oficial.', 'Lo envío si conoce mi nombre.', 'Lo envío porque caduca pronto.'], correct: 0,
    explanation: 'Un código puede autorizar el acceso a tu cuenta. Que alguien conozca tu nombre no prueba su identidad.' },
  { id: 'adjunto', lessonId: 'archivos', question: 'Un recibo inesperado te pide instalar una aplicación. ¿Cómo reduces el riesgo?',
    options: ['La instalo para ver si el recibo es mío.', 'Confirmo el mensaje por otro canal y evito instalarla.', 'Desactivo la protección para abrirlo.'], correct: 1,
    explanation: 'Verificar antes de instalar evita ejecutar un archivo de origen desconocido.' },
];

export function educationFor(result) {
  const text = result.signals.join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const ids = new Set();
  if (result.type === 'enlace' || /enlace|dominio|http/.test(text)) ids.add('enlaces');
  if (/credencial|contrasena|codigo|datos sensibles/.test(text)) ids.add('cuentas');
  if (/ejecutable|instalador|archivo/.test(text)) ids.add('archivos');
  if (result.type === 'mensaje') ids.add('pausa');
  if (!ids.size) ids.add('pausa');
  return { lessonIds: [...ids].slice(0, 3), message: 'Aprende a reducir el riesgo antes de que vuelva a ocurrir.' };
}
