import { isIP } from 'node:net';
import { AppError } from './ai-common.js';
import { evidenceDigest, extractIndicators } from './knowledge.js';

export function analyzeContent(body) {
  if (!body || !['mensaje', 'enlace'].includes(body.type) || typeof body.content !== 'string') {
    throw new AppError(400, 'INVALID_ANALYSIS', 'Selecciona mensaje o enlace e introduce el contenido.');
  }
  const content = body.content.trim();
  if (content.length < 5 || content.length > 4000) throw new AppError(400, 'INVALID_ANALYSIS', 'Introduce entre 5 y 4.000 caracteres.');
  const normalized = content.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const signals = [];
  let score = 0;
  const add = (label, weight) => { if (!signals.includes(label)) { signals.push(label); score += weight; } };
  if (body.type === 'mensaje') {
    if (/urgente|inmediata?mente|ultima oportunidad|en \d+ horas|hoy mismo|cuenta.{0,25}(bloquead|suspendid)/.test(normalized)) add('Presión para actuar o amenaza de bloqueo.', 2);
    if (/contrasena|clave|codigo de (verificacion|seguridad)|\botp\b|numero de tarjeta|datos bancarios/.test(normalized)) add('Menciona credenciales o datos sensibles: verifica quién los solicita.', 2);
    if (/ganaste|ganador|premio|sorteo|recompensa|dinero gratis/.test(normalized)) add('Promesa de premio o recompensa.', 1);
    if (/transfiere|transferencia|deposit[ao]|paga|pago|criptomoneda/.test(normalized)) add('Menciona pagos o transferencias.', 1);
  }
  let urls;
  if (body.type === 'enlace') {
    if (/\s/.test(content)) throw new AppError(400, 'INVALID_URL', 'Introduce un único enlace HTTP o HTTPS, sin espacios.');
    urls = [content];
  } else urls = content.match(/https?:\/\/[^\s<>]+/gi)?.slice(0, 5) || [];
  for (const value of urls) {
    let url;
    try { url = new URL(value); } catch {
      if (body.type === 'enlace') throw new AppError(400, 'INVALID_URL', 'Introduce una dirección completa, por ejemplo https://ejemplo.com.');
      continue;
    }
    if (!['https:', 'http:'].includes(url.protocol) || !url.hostname) throw new AppError(400, 'INVALID_URL', 'Solo se admiten enlaces HTTP o HTTPS.');
    if (url.protocol === 'http:') add('El enlace usa HTTP sin cifrado.', 1);
    if (url.username || url.password) add('El enlace incluye credenciales antes del dominio real.', 3);
    if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) add('El enlace usa una dirección IP en lugar de un dominio.', 2);
    if (url.hostname.includes('xn--')) add('El dominio contiene una representación internacional que conviene revisar.', 1);
    if (['bit.ly', 'tinyurl.com', 't.co', 'cutt.ly', 'shorturl.at', 'rb.gy'].includes(url.hostname.toLowerCase())) add('El enlace está acortado y oculta su destino final.', 2);
    if (url.hostname.split('.').length > 4) add('La dirección contiene numerosos subdominios.', 1);
    if (/\.(exe|msi|scr|bat|cmd|apk|ps1)$/i.test(url.pathname)) add('El enlace apunta a un archivo ejecutable o instalador.', 3);
  }
  const risk = score >= 4 ? 'alto' : score >= 1 ? 'medio' : 'sin_senales';
  return {
    type: body.type, risk, score, signals,
    summary: risk === 'alto' ? 'Se acumulan señales que requieren especial precaución.' : risk === 'medio' ? 'Hay señales que conviene verificar antes de actuar.' : 'No se encontraron señales en las reglas aplicadas. Esto no demuestra que el contenido sea seguro.',
    recommendations: ['Verifica al remitente desde la aplicación o web oficial.', 'No compartas contraseñas, códigos ni datos bancarios.', 'Evita abrir enlaces o ejecutar archivos que no hayas verificado.'],
    method: 'reglas-v1',
    limitation: 'Evaluación automática por reglas, sin IA ni consulta de reputación. No visita enlaces ni analiza archivos; puede omitir fraudes o marcar contenido legítimo.',
  };
}

export function validateReport(body) {
  if (!body || !['mensaje', 'enlace', 'otro'].includes(body.type) || !['correo', 'sms', 'mensajeria', 'redes', 'otro'].includes(body.medium) || typeof body.description !== 'string') {
    throw new AppError(400, 'INVALID_REPORT', 'Selecciona el tipo, el medio y una descripción del reporte.');
  }
  const description = body.description.trim();
  if (description.length < 10 || description.length > 500) throw new AppError(400, 'INVALID_REPORT', 'La descripción debe tener entre 10 y 500 caracteres.');
  if (typeof body.requestId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.requestId)) throw new AppError(400, 'INVALID_REPORT', 'Falta el identificador del envío. Actualiza la página y vuelve a intentar.');
  if (body.content !== undefined && typeof body.content !== 'string') throw new AppError(400, 'INVALID_REPORT', 'El contenido reportado debe ser texto.');
  const content = body.content?.trim() || '';
  if (content.length > 4000) throw new AppError(400, 'INVALID_REPORT', 'El contenido puede tener hasta 4.000 caracteres.');
  if (content && body.type !== 'otro') analyzeContent({ type: body.type, content });
  if (content && body.type === 'otro') throw new AppError(400, 'INVALID_REPORT', 'Elige mensaje o enlace para aportar contenido a la base de señales.');
  return { type: body.type, medium: body.medium, description, requestId: body.requestId,
    content, evidenceDigest: evidenceDigest(content), indicators: extractIndicators(body.type, content || description, { descriptionOnly: !content }) };
}

export function applyKnowledge(result, knowledge) {
  const signals = [...result.signals, ...knowledge.matches.map(match => match.source === 'community'
    ? 'Coincidencia con un aporte revisado de la comunidad: ' + match.label
    : 'Coincidencia en la base preventiva: ' + match.label)];
  // Corroboration is bounded; repeated reports never multiply the score.
  const score = Math.max(result.score, knowledge.score);
  const risk = score >= 4 ? 'alto' : score >= 1 ? 'medio' : 'sin_senales';
  return { ...result, signals, score, risk, knowledge, method: 'reglas-bd-v2',
    summary: knowledge.matches.some(match => match.source === 'community')
      ? 'Se encontraron características de reportes revisados en NeXus. Verifica antes de actuar; la coincidencia no demuestra fraude.'
      : result.summary,
    limitation: 'Evaluación por reglas y coincidencias en la base de señales de NeXus. Solo usa aportes aprobados; no visita enlaces ni verifica reputación externa. Puede omitir fraudes o señalar contenido legítimo.',
  };
}
