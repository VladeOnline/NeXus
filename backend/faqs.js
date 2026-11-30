import { demoReply } from './demo.js';

export const faqs = [
  ['opened-link', 'Abrí un enlace sospechoso, ¿qué hago?'],
  ['fake-email', '¿Cómo reconozco un correo falso?'],
  ['verification-code', 'Me pidieron un código de verificación, ¿lo comparto?'],
  ['shared-password', 'Compartí mi contraseña en una página sospechosa, ¿qué hago?'],
  ['downloaded-file', 'Descargué un archivo sospechoso, ¿qué hago?'],
  ['safe-link', '¿Cómo reviso un enlace sospechoso?'],
].map(([id, question]) => ({
  id, question,
  answer: demoReply(question)
    .replace('Esta es una respuesta de ejemplo; no puedo revisar tu cuenta.', 'NeXus no puede revisar tu cuenta.')
    .replace('Esta demostración no visita enlaces', 'NeXus no visita enlaces'),
}));

const normalize = value => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export function findFaq(question) {
  return faqs.find(faq => normalize(faq.question) === normalize(question));
}
