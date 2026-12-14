import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { AppError } from './ai-common.js';
import { askGemini } from './gemini.js';
import { demoReply } from './demo.js';
import { faqs, findFaq } from './faqs.js';
import { createOwnerAuth } from './auth.js';
import { openDatabase } from './database.js';
import { analyzeContent, validateReport, applyKnowledge } from './analysis.js';
import { evaluateKnowledge } from './knowledge.js';
import { lessons, quiz, sources, educationFor } from './education.js';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/nexus.css', ['nexus.css', 'text/css; charset=utf-8']],
  ['/nexus.js', ['nexus.js', 'text/javascript; charset=utf-8']],
  ['/chat.js', ['chat.js', 'text/javascript; charset=utf-8']],
  ['/admin.js', ['admin.js', 'text/javascript; charset=utf-8']],
  ['/learning.js', ['learning.js', 'text/javascript; charset=utf-8']],
  ['/assets/nexus-logo.svg', ['assets/nexus-logo.svg', 'image/svg+xml']],
]);
const BODY_LIMIT = 32768;

export function validateMessages(body) {
  if (!body || !Array.isArray(body.messages) || !body.messages.length || body.messages.length > 11) {
    throw new AppError(400, 'INVALID_MESSAGES', 'Envía entre 1 y 11 mensajes.');
  }
  let total = 0;
  const messages = body.messages.map((message, index) => {
    const expectedRole = index % 2 === 0 ? 'user' : 'assistant';
    if (!message || message.role !== expectedRole || typeof message.content !== 'string') {
      throw new AppError(400, 'INVALID_MESSAGES', 'La conversación debe alternar consultas y respuestas.');
    }
    const content = message.content.trim();
    if (!content || content.length > (expectedRole === 'user' ? 1200 : 8000)) {
      throw new AppError(400, 'INVALID_MESSAGES', 'Uno de los mensajes está vacío o es demasiado largo.');
    }
    total += content.length;
    return { role: expectedRole, content };
  });
  if (messages.at(-1).role !== 'user' || total > 16000) {
    throw new AppError(400, 'INVALID_MESSAGES', 'La conversación es demasiado larga o falta la última consulta.');
  }
  return messages;
}

async function readJson(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new AppError(415, 'JSON_REQUIRED', 'Envía la consulta como JSON.');
  }
  const declaredSize = Number(req.headers['content-length'] || 0);
  if (declaredSize > BODY_LIMIT) throw new AppError(413, 'BODY_TOO_LARGE', 'La consulta es demasiado grande.');
  // Limit the buffered body before decoding it, including chunked requests.
  const buffer = await new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        if (!tooLarge) reject(new AppError(413, 'BODY_TOO_LARGE', 'La consulta es demasiado grande.'));
        tooLarge = true;
        chunks.length = 0;
      } else if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => { if (!tooLarge) resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
  try { return JSON.parse(buffer.toString('utf8')); }
  catch { throw new AppError(400, 'INVALID_JSON', 'El formato de la consulta no es válido.'); }
}

function json(res, status, body) {
  if (!res.destroyed) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  }
}

export function createApp({ config = loadConfig(), fetchImpl = fetch, rootDir = projectRoot } = {}) {
  const database = openDatabase(config.databasePath);
  const clients = new Map();
  const auth = createOwnerAuth(config);
  const allowedHosts = new Set(['localhost', '127.0.0.1', '[::1]', config.host, ...(config.publicOrigin ? [new URL(config.publicOrigin).hostname] : [])]);
  function limit(key, max, windowMs, res) {
    const now = Date.now();
    for (const [id, value] of clients) if (value.until <= now) clients.delete(id);
    let quota = clients.get(key);
    if (!quota) {
      if (clients.size >= 1024) throw new AppError(503, 'SERVER_BUSY', 'El asistente está ocupado. Intenta más tarde.');
      quota = { count: 0, until: now + windowMs };
      clients.set(key, quota);
    }
    if (++quota.count > max) {
      res.setHeader('Retry-After', Math.max(1, Math.ceil((quota.until - now) / 1000)));
      throw new AppError(429, 'RATE_LIMIT', 'Demasiados intentos. Espera un momento antes de volver a intentar.');
    }
  }
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    try {
      const base = new URL(`http://${req.headers.host}`);
      if (!allowedHosts.has(base.hostname)) throw new AppError(403, 'INVALID_HOST', 'Host no permitido.');
      const url = new URL(req.url, base);
      if (url.origin !== base.origin) throw new AppError(400, 'INVALID_URL', 'Ruta no válida.');
      const expectedOrigin = config.publicOrigin || base.origin;
      if (req.method === 'POST' && ((req.headers.origin && req.headers.origin !== expectedOrigin) || req.headers['sec-fetch-site'] === 'cross-site')) {
        throw new AppError(403, 'ORIGIN_NOT_ALLOWED', 'Abre el asistente desde la misma página de NeXus.');
      }
      if (url.pathname === '/api/health') {
        if (req.method !== 'GET') throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Usa GET para esta ruta.');
        const ready = config.mode === 'demo' || Boolean(config.geminiApiKey);
        return json(res, 200, { status: 'ok', chat: { mode: config.mode, ready }, owner: { authenticated: auth.authenticated(req), loginAvailable: Boolean(config.ownerPassword) } });
      }
      if (url.pathname === '/api/faqs') {
        if (req.method !== 'GET') throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Usa GET para consultar preguntas frecuentes.');
        return json(res, 200, { faqs });
      }
      if (url.pathname === '/api/education') {
        if (req.method !== 'GET') throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Usa GET para consultar los recursos educativos.');
        return json(res, 200, { lessons, quiz, sources });
      }
      if (url.pathname === '/api/analyses' || url.pathname === '/api/reports') {
        if (req.method !== 'POST') throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Usa POST para esta ruta.');
        const report = url.pathname === '/api/reports';
        limit((report ? 'report:' : 'analysis:') + req.socket.remoteAddress, report ? 5 : 20, 60000, res);
        limit(report ? 'reports-global' : 'analyses-global', report ? 100 : 300, 60000, res);
        const body = await readJson(req);
        if (report) return json(res, 201, { report: database.createReport(validateReport(body)) });
        const analysis = applyKnowledge(analyzeContent(body), evaluateKnowledge(body, database));
        return json(res, 201, { analysis: { ...database.saveAnalysis(analysis), education: educationFor(analysis) } });
      }
      if (url.pathname.startsWith('/api/admin/')) {
        auth.require(req);
        if (req.method === 'GET') {
          if (url.pathname === '/api/admin/stats') return json(res, 200, database.stats());
          const limitValue = url.searchParams.get('limit') ?? '20';
          const offsetValue = url.searchParams.get('offset') ?? '0';
          if (!/^\d+$/.test(limitValue) || !/^\d+$/.test(offsetValue) || Number(limitValue) < 1 || Number(limitValue) > 100 || Number(offsetValue) > 1000000) throw new AppError(400, 'INVALID_PAGE', 'La paginación no es válida.');
          const page = { limit: Number(limitValue), offset: Number(offsetValue), status: url.searchParams.get('status') || '' };
          if (page.status && !['pendiente', 'en_revision', 'cerrado'].includes(page.status)) throw new AppError(400, 'INVALID_STATUS', 'El estado no es válido.');
          if (url.pathname === '/api/admin/reports') return json(res, 200, database.listReports(page));
          if (url.pathname === '/api/admin/analyses') return json(res, 200, database.listAnalyses(page));
          if (url.pathname === '/api/admin/knowledge') return json(res, 200, database.listKnowledge(page));
        }
        const reportMatch = url.pathname.match(/^\/api\/admin\/reports\/([0-9a-f-]{36})\/status$/i);
        if (req.method === 'POST' && reportMatch) {
          const body = await readJson(req);
          if (!['pendiente', 'en_revision', 'cerrado'].includes(body?.status)) throw new AppError(400, 'INVALID_STATUS', 'Selecciona un estado válido.');
          return json(res, 200, { report: database.updateReport(reportMatch[1], body.status) });
        }
        const reviewMatch = url.pathname.match(/^\/api\/admin\/reports\/([0-9a-f-]{36})\/review$/i);
        if (req.method === 'POST' && reviewMatch) {
          const body = await readJson(req);
          if (!['aprobado', 'rechazado'].includes(body?.decision)) throw new AppError(400, 'INVALID_REVIEW', 'Selecciona aprobar o descartar el aporte.');
          return json(res, 200, { review: database.reviewReport(reviewMatch[1], body.decision) });
        }
        const indicatorMatch = url.pathname.match(/^\/api\/admin\/knowledge\/([0-9a-f-]{36})\/active$/i);
        if (req.method === 'POST' && indicatorMatch) {
          const body = await readJson(req);
          if (typeof body?.active !== 'boolean') throw new AppError(400, 'INVALID_INDICATOR', 'Indica si la señal debe estar activa.');
          return json(res, 200, { indicator: database.setIndicatorActive(indicatorMatch[1], body.active) });
        }
        throw new AppError(404, 'NOT_FOUND', 'No se encontró esta ruta de administración.');
      }
      if (['/api/auth/login', '/api/auth/logout'].includes(url.pathname)) {
        if (req.method !== 'POST') throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Método no permitido.');
        if (url.pathname.endsWith('/login')) {
          limit('login:' + req.socket.remoteAddress, 5, 60000, res);
          limit('login-global', 30, 600000, res);
          const body = await readJson(req);
          await auth.login(body?.password, res);
        } else {
          auth.logout(req, res);
        }
        return json(res, 200, { authenticated: url.pathname.endsWith('/login') });
      }
      if (url.pathname === '/api/chat') {
        if (req.method !== 'POST') throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Usa POST para enviar una consulta.');
        limit('chat:' + req.socket.remoteAddress, config.rateLimit, config.rateWindowMs, res);
        const messages = validateMessages(await readJson(req));
        const faq = findFaq(messages.at(-1).content);
        if (faq) return json(res, 200, { reply: faq.answer, mode: 'faq' });
        auth.require(req);
        const controller = new AbortController();
        const onClose = () => { if (!res.writableEnded) controller.abort(); };
        res.once('close', onClose);
        try {
          const reply = config.mode === 'demo'
            ? demoReply(messages.at(-1).content)
            : await askGemini(messages, config, { fetchImpl, signal: controller.signal });
          return json(res, 200, { reply, mode: config.mode });
        } finally { res.off('close', onClose); }
      }
      const asset = publicFiles.get(url.pathname);
      if (!asset) throw new AppError(404, 'NOT_FOUND', 'No se encontró esta ruta.');
      if (!['GET', 'HEAD'].includes(req.method)) throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Método no permitido.');
      const content = await readFile(resolve(rootDir, asset[0]));
      res.writeHead(200, { 'Content-Type': asset[1], 'Content-Length': content.length, 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : content);
    } catch (error) {
      // Never expose upstream responses, keys, request bodies, or stack traces.
      const safe = error instanceof AppError ? error : new AppError(500, 'INTERNAL_ERROR', 'Ocurrió un error en el servidor.');
      req.resume();
      json(res, safe.status, { error: { code: safe.code, message: safe.message } });
    }
  });
  server.once('close', () => database.close());
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const config = loadConfig();
    const server = createApp({ config });
    server.headersTimeout = 10000;
    server.requestTimeout = 15000;
    server.on('error', error => {
      console.error(error.code === 'EADDRINUSE' ? 'El puerto está ocupado. Cambia PORT en .env.' : 'No se pudo iniciar el servidor.');
      process.exitCode = 1;
    });
    server.listen(config.port, config.host, () => {
      console.log(`NeXus: http://${config.host}:${config.port} · chat: ${config.mode}`);
      if (config.mode === 'gemini' && !config.geminiApiKey) console.log('Configura GEMINI_API_KEY en .env para activar Gemini.');
    });
    for (const event of ['SIGINT', 'SIGTERM']) process.once(event, () => {
      server.close();
      server.closeAllConnections();
    });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
