import { createHash } from 'node:crypto';

export const normalizeText = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const digest = value => createHash('sha256').update(value).digest('hex');
const vocabulary = ['urgente', 'premio', 'ganaste', 'verificar', 'cuenta', 'contrasena', 'codigo', 'bloqueada', 'suspendida', 'transferencia', 'deposito', 'pago', 'recompensa'];
export const patternKey = words => JSON.stringify([...words].sort());
export const initialKnowledge = [
  { kind: 'pattern', signature: patternKey(['urgente', 'contrasena']), label: 'Urgencia junto con una referencia a contraseñas.', weight: 2 },
  { kind: 'pattern', signature: patternKey(['cuenta', 'bloqueada']), label: 'Referencia a una cuenta bloqueada.', weight: 2 },
  { kind: 'pattern', signature: patternKey(['premio', 'pago']), label: 'Premio asociado a un pago.', weight: 2 },
];

function urlIndicator(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) return null;
    url.hash = '';
    return { kind: 'url', signature: digest(url.href), label: 'Enlace específico reportado en ' + url.hostname, weight: 3 };
  } catch { return null; }
}

export function extractIndicators(type, content, { descriptionOnly = false } = {}) {
  const indicators = [];
  const urls = type === 'enlace' && !descriptionOnly ? [content.trim()] : content.match(/https?:\/\/[^\s<>]+/gi)?.slice(0, 5).map(url => url.replace(/[),.;!?]+$/, '')) || [];
  for (const value of urls) {
    const indicator = urlIndicator(value);
    if (indicator && !indicators.some(item => item.kind === indicator.kind && item.signature === indicator.signature)) indicators.push(indicator);
  }
  if (!descriptionOnly && type === 'mensaje' && content.trim().length >= 20) {
    const normalized = normalizeText(content);
    indicators.push({ kind: 'message', signature: digest(normalized), label: 'Huella de un mensaje reportado (texto normalizado).', weight: 3 });
    const words = new Set(normalized.split(' '));
    const tokens = vocabulary.filter(word => words.has(word)).slice(0, 3);
    if (tokens.length === 3) indicators.push({ kind: 'pattern', signature: patternKey(tokens), label: 'Combinación de características: ' + tokens.join(' + '), weight: 1 });
  }
  return indicators;
}

export const evidenceDigest = content => content ? digest(content.trim()) : '';

export function evaluateKnowledge(body, database) {
  const candidates = extractIndicators(body.type, body.content);
  const exact = database.findIndicators(candidates.filter(item => item.kind !== 'pattern'));
  const words = new Set(normalizeText(body.content).split(' '));
  const patterns = body.type === 'mensaje' ? database.activePatterns().filter(item => JSON.parse(item.signature).every(word => words.has(word))) : [];
  const matches = [...exact, ...patterns].slice(0, 8);
  return {
    consulted: true,
    matches: matches.map(item => ({ id: item.id, kind: item.kind, label: item.label, source: item.seed ? 'initial' : 'community' })),
    score: Math.min(4, matches.reduce((sum, item) => sum + item.weight, 0)),
  };
}
