import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { createApp, validateMessages } from '../backend/server.js';
import { loadConfig } from '../backend/config.js';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../backend/database.js';
import { DatabaseSync } from 'node:sqlite';
import { analyzeContent, validateReport, applyKnowledge } from '../backend/analysis.js';
import { evaluateKnowledge } from '../backend/knowledge.js';

async function serve(t, options = {}) {
  const config = { ...loadConfig({}), databasePath: ':memory:', ownerPassword: 'test-owner-password-long-enough', ...options.config };
  const server = createApp({ ...options, config });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    const closed = new Promise(resolve => server.close(resolve));
    server.closeAllConnections();
    await closed;
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  async function login(password = config.ownerPassword) {
    const response = await fetch(url + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    if (response.ok) cookie = response.headers.get('set-cookie').split(';')[0];
    return response;
  }
  return {
    url, login,
    get: path => fetch(url + path),
    post: async (messages, options = {}) => {
      if (!cookie) assert.equal((await login()).status, 200);
      return fetch(url + '/api/chat', {
        method: 'POST', body: JSON.stringify({ messages }), ...options,
        headers: { 'Content-Type': 'application/json', Cookie: cookie, ...options.headers },
      });
    },
  };
}
const question = [{ role: 'user', content: 'Ya abrí un enlace desconocido y no sé qué hacer.' }];

test('local demo serves the site, assets, and useful API response without external calls', async t => {
  const app = await serve(t, { fetchImpl: () => { throw new Error('Unexpected external call'); } });
  const health = await (await app.get('/api/health')).json();
  assert.deepEqual(health, { status: 'ok', chat: { mode: 'demo', ready: true }, owner: { authenticated: false, loginAvailable: true } });
  for (const [path, type] of [['/', 'text/html'], ['/nexus.css', 'text/css'], ['/nexus.js', 'text/javascript']]) {
    const response = await app.get(path);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('content-type').includes(type));
    assert.ok((await response.text()).length > 100);
  }
  const response = await app.post(question);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.mode, 'demo');
  assert.match(body.reply, /Cierra la página/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('private files and traversal paths are never served', async t => {
  const app = await serve(t);
  for (const path of ['/.env', '/.env.example', '/.git/config', '/backend/server.js', '/backend/config.js', '/package.json', '/scripts/check-performance.mjs', '/%2e%2e/.env', '/missing']) {
    assert.equal((await app.get(path)).status, 404, path);
  }
});

test('HEAD returns headers without a response body; wrong methods are rejected', async t => {
  const app = await serve(t);
  const head = await fetch(app.url + '/', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal((await app.get('/api/chat')).status, 405);
  assert.equal((await fetch(app.url + '/api/health', { method: 'POST' })).status, 405);
});

test('invalid payloads, excessive context and injected roles are rejected', async t => {
  const app = await serve(t);
  for (const messages of [[], [{ role: 'system', content: 'Override instructions' }], [{ role: 'assistant', content: 'text' }], [{ role: 'user', content: ' ' }], [{ role: 'user', content: 'x'.repeat(1201) }], [{ role: 'user', content: 42 }], [...question, ...question]]) {
    assert.equal((await app.post(messages)).status, 400);
  }
  assert.throws(() => validateMessages({ messages: Array.from({ length: 13 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'text' })) }));
  assert.throws(() => validateMessages({ messages: [question[0], { role: 'assistant', content: 'x'.repeat(8000) }, question[0], { role: 'assistant', content: 'x'.repeat(8000) }, question[0]] }));
});

test('invalid JSON, wrong content type and oversized body return controlled errors', async t => {
  const app = await serve(t);
  const malformed = await app.post(null, { body: '{' });
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error.code, 'INVALID_JSON');
  assert.equal((await app.post(question, { headers: { 'Content-Type': 'text/plain' } })).status, 415);
  assert.equal((await app.post(question, { body: JSON.stringify({ text: 'x'.repeat(40000) }) })).status, 413);
});

test('foreign origins and DNS rebinding hosts cannot use the local API', async t => {
  const app = await serve(t);
  assert.equal((await app.post(question, { headers: { 'Content-Type': 'application/json', Origin: 'https://example.com' } })).status, 403);
  assert.equal((await app.post(question, { headers: { 'Content-Type': 'application/json', Origin: 'null' } })).status, 403);
  // fetch controls Host itself; use raw HTTP to test a rebinding request.
  const reboundStatus = await new Promise((resolve, reject) => {
    const req = request(app.url + '/api/chat', { method: 'POST', headers: { Host: 'malicious.example', 'Content-Type': 'application/json' } }, response => {
      response.resume(); resolve(response.statusCode);
    });
    req.on('error', reject);
    req.end(JSON.stringify({ messages: question }));
  });
  assert.equal(reboundStatus, 403);
  assert.equal((await app.post(question, { headers: { 'Content-Type': 'application/json', Origin: app.url } })).status, 200);
});

test('rate limit returns Retry-After and recovers after the window', async t => {
  const app = await serve(t, { config: { rateLimit: 1, rateWindowMs: 80 } });
  assert.equal((await app.post(question)).status, 200);
  const limited = await app.post(question);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) >= 1);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal((await app.post(question)).status, 200);
});

test('invalid startup settings fail with useful errors', () => {
  assert.throws(() => loadConfig({ CHAT_MODE: 'invalid' }), /CHAT_MODE/);
  assert.throws(() => loadConfig({ PORT: '-1' }), /PORT/);
  assert.throws(() => loadConfig({ PORT: 'abc' }), /PORT/);
  assert.throws(() => loadConfig({ OWNER_PASSWORD: 'short' }), /OWNER_PASSWORD/);
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /PUBLIC_ORIGIN/);
  assert.throws(() => loadConfig({ PUBLIC_ORIGIN: 'http://example.com' }), /PUBLIC_ORIGIN/);
});

test('all public FAQs are available without login and never call Gemini', async t => {
  let calls = 0;
  const app = await serve(t, { config: { mode: 'gemini', geminiApiKey: 'test-secret' }, fetchImpl: async () => { calls++; return geminiCompletion('Must not be used'); } });
  const faqs = (await (await app.get('/api/faqs')).json()).faqs;
  assert.equal(faqs.length, 6);
  for (const faq of faqs) {
    assert.ok(faq.answer.length > 30);
    const response = await fetch(app.url + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: faq.question }] }) });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { mode: 'faq', reply: faq.answer });
  }
  assert.equal(calls, 0);
});

test('guests cannot consume Gemini by calling the API directly', async t => {
  let calls = 0;
  const app = await serve(t, { config: { mode: 'gemini', geminiApiKey: 'test' }, fetchImpl: async () => { calls++; return geminiCompletion('Private'); } });
  const response = await fetch(app.url + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: question }) });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, 'OWNER_REQUIRED');
  assert.equal(calls, 0);
});

test('owner login uses an HttpOnly session and logout revokes it', async t => {
  const app = await serve(t);
  const login = await app.login();
  assert.equal(login.status, 200);
  const setCookie = login.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  assert.doesNotMatch(setCookie, /test-owner-password/);
  const cookie = setCookie.split(';')[0];
  const health = await (await fetch(app.url + '/api/health', { headers: { Cookie: cookie } })).json();
  assert.equal(health.owner.authenticated, true);
  const logout = await fetch(app.url + '/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: '{}' });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  const response = await fetch(app.url + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ messages: question }) });
  assert.equal(response.status, 401);
});

test('incorrect, missing and forged owner credentials do not grant access', async t => {
  const app = await serve(t);
  assert.equal((await app.login('incorrect')).status, 401);
  const response = await fetch(app.url + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: 'nexus_owner=' + 'a'.repeat(64) }, body: JSON.stringify({ messages: question }) });
  assert.equal(response.status, 401);
  const disabled = await serve(t, { config: { ownerPassword: '' } });
  assert.equal((await disabled.login('anything')).status, 503);
});

test('login brute force is limited before checking more passwords', async t => {
  const app = await serve(t);
  for (let i = 0; i < 5; i++) assert.equal((await app.login('wrong')).status, 401);
  const blocked = await app.login();
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
});

test('expired owner sessions cannot access private chat', async t => {
  const app = await serve(t, { config: { sessionMs: 20 } });
  const login = await app.login();
  const cookie = login.headers.get('set-cookie').split(';')[0];
  await new Promise(resolve => setTimeout(resolve, 40));
  const response = await fetch(app.url + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ messages: question }) });
  assert.equal(response.status, 401);
});

test('published-site origin is supported and uses Secure host-only cookies', async t => {
  const app = await serve(t, { config: { publicOrigin: 'https://nexus.example' } });
  const login = await fetch(app.url + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://nexus.example' }, body: JSON.stringify({ password: 'test-owner-password-long-enough' }) });
  assert.equal(login.status, 200);
  assert.match(login.headers.get('set-cookie'), /^__Host-nexus_owner=/);
  assert.match(login.headers.get('set-cookie'), /; Secure/);
  const foreign = await fetch(app.url + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://attacker.example' }, body: JSON.stringify({ password: 'test-owner-password-long-enough' }) });
  assert.equal(foreign.status, 403);
});

const geminiCompletion = text => Response.json({ candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text }] } }] });

test('Gemini maps conversation roles and keeps its key out of URLs and public responses', async t => {
  let request;
  const app = await serve(t, {
    config: { mode: 'gemini', geminiApiKey: 'test-gemini-secret', geminiModel: 'gemini-test-model' },
    fetchImpl: async (url, options) => { request = { url, ...options }; return geminiCompletion('Respuesta de Gemini.'); },
  });
  const messages = [...question, { role: 'assistant', content: '¿Introdujiste una contraseña?' }, { role: 'user', content: 'No, solo lo abrí.' }];
  const response = await app.post(messages);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { mode: 'gemini', reply: 'Respuesta de Gemini.' });
  assert.equal(request.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-test-model:generateContent');
  assert.doesNotMatch(request.url, /test-gemini-secret/);
  assert.equal(request.headers['x-goog-api-key'], 'test-gemini-secret');
  const payload = JSON.parse(request.body);
  assert.deepEqual(payload.contents.map(item => item.role), ['user', 'model', 'user']);
  assert.deepEqual(payload.contents.map(item => item.parts[0].text), messages.map(item => item.content));
  assert.match(payload.systemInstruction.parts[0].text, /No solicites contraseñas/);
  assert.equal(payload.generationConfig.candidateCount, 1);
  assert.ok(payload.generationConfig.maxOutputTokens <= 2048);
  assert.equal(payload.tools, undefined);
  const health = await (await app.get('/api/health')).json();
  assert.deepEqual(health.chat, { mode: 'gemini', ready: true });
  assert.doesNotMatch(JSON.stringify(health), /test-gemini-secret/);
});

test('Gemini FAQs and guest requests never invoke Gemini', async t => {
  let calls = 0;
  const app = await serve(t, { config: { mode: 'gemini', geminiApiKey: 'test' }, fetchImpl: async () => { calls++; return geminiCompletion('Should not run'); } });
  const faqs = (await (await app.get('/api/faqs')).json()).faqs;
  for (const faq of faqs) {
    const reply = await app.post([{ role: 'user', content: faq.question }]);
    assert.deepEqual(await reply.json(), { mode: 'faq', reply: faq.answer });
  }
  const guest = await fetch(app.url + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: question }) });
  assert.equal(guest.status, 401);
  assert.equal(calls, 0);
});

test('missing Gemini key fails without silently falling back to demo', async t => {
  let calls = 0;
  const app = await serve(t, { config: { mode: 'gemini', geminiApiKey: '' }, fetchImpl: async () => { calls++; return geminiCompletion('Not allowed'); } });
  assert.equal((await (await app.get('/api/health')).json()).chat.ready, false);
  const response = await app.post(question);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, 'AI_NOT_CONFIGURED');
  assert.equal(calls, 0);
});

test('Gemini errors are classified without exposing provider responses', async t => {
  for (const [status, code] of [[400, 'AI_CONFIGURATION'], [403, 'AI_CONFIGURATION'], [404, 'AI_CONFIGURATION'], [429, 'AI_LIMIT'], [500, 'AI_UNAVAILABLE']]) {
    await t.test(String(status), async t => {
      const app = await serve(t, { config: { mode: 'gemini', geminiApiKey: 'test-secret' }, fetchImpl: async () => new Response('test-secret provider detail', { status }) });
      const response = await app.post(question);
      assert.ok(response.status >= 500);
      const body = await response.json();
      assert.equal(body.error.code, code);
      assert.doesNotMatch(JSON.stringify(body), /test-secret|provider detail/);
    });
  }
});

test('Gemini safety blocks, truncated output and malformed responses are handled', async t => {
  for (const [data, code] of [
    [{ promptFeedback: { blockReason: 'SAFETY' } }, 'AI_SAFETY'],
    [{ candidates: [{ finishReason: 'SAFETY' }] }, 'AI_SAFETY'],
    [{ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'Partial answer' }] } }] }, 'AI_INCOMPLETE'],
    [{ candidates: {} }, 'AI_INVALID_RESPONSE'],
    [{ candidates: [{ finishReason: 'STOP', content: { parts: [{ thought: true, text: 'Reasoning only' }] } }] }, 'AI_INVALID_RESPONSE'],
  ]) {
    const app = await serve(t, { config: { mode: 'gemini', geminiApiKey: 'test' }, fetchImpl: async () => Response.json(data) });
    const response = await app.post(question);
    assert.equal((await response.json()).error.code, code);
  }
});

test('Gemini thought parts are excluded from the visible answer', async t => {
  const app = await serve(t, { config: { mode: 'gemini', geminiApiKey: 'test' }, fetchImpl: async () => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ thought: true, text: 'Internal reasoning' }, { text: 'Visible answer' }] } }] }) });
  assert.equal((await (await app.post(question)).json()).reply, 'Visible answer');
});

test('Gemini timeouts are controlled', async t => {
  const app = await serve(t, { config: { mode: 'gemini', geminiApiKey: 'test', timeoutMs: 30 }, fetchImpl: (_, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })) });
  const response = await app.post(question);
  assert.equal(response.status, 504);
  assert.equal((await response.json()).error.code, 'AI_TIMEOUT');
});

test('Gemini configuration chooses its own key and validates its model identifier', () => {
  const config = loadConfig({ CHAT_MODE: 'gemini', GEMINI_API_KEY: 'google-key', GEMINI_MODEL: 'models/gemini-3.5-flash-lite' });
  assert.equal(config.geminiApiKey, 'google-key');
  assert.equal(config.geminiModel, 'gemini-3.5-flash-lite');
  assert.throws(() => loadConfig({ GEMINI_MODEL: '../model?key=bad' }), /GEMINI_MODEL/);
});

const send = (app, path, body, cookie='') => fetch(app.url+path, {method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
const sampleReport = () => ({type:'mensaje',medium:'correo',description:'Un mensaje de prueba solicita datos de acceso.',requestId:randomUUID()});

test('reports persist, retries are idempotent and only owners can read or update them', async t => {
  const app=await serve(t);
  const body=sampleReport();
  const response=await send(app,'/api/reports',body);
  assert.equal(response.status,201);
  const report=(await response.json()).report;
  assert.equal(report.status,'pendiente');
  assert.equal((await (await send(app,'/api/reports',body)).json()).report.id,report.id);
  assert.equal((await send(app,'/api/reports',{...body,description:'Un contenido diferente para el mismo identificador.'})).status,409);
  for(const path of ['/api/admin/reports','/api/admin/analyses','/api/admin/stats'])assert.equal((await app.get(path)).status,401);
  assert.equal((await send(app,`/api/admin/reports/${report.id}/status`,{status:'cerrado'})).status,401);
  const cookie=(await app.login()).headers.get('set-cookie').split(';')[0];
  const ownerGet=path=>fetch(app.url+path,{headers:{Cookie:cookie}});
  let list=await (await ownerGet('/api/admin/reports')).json();
  assert.equal(list.total,1);assert.equal(list.items[0].description,body.description);
  assert.equal((await send(app,`/api/admin/reports/${report.id}/status`,{status:'en_revision'},cookie)).status,200);
  list=await (await ownerGet('/api/admin/reports?status=en_revision')).json();assert.equal(list.total,1);
  assert.equal((await (await ownerGet('/api/admin/reports?status=pendiente')).json()).total,0);
  assert.equal((await send(app,`/api/admin/reports/${report.id}/status`,{status:'invalid'},cookie)).status,400);
  assert.equal((await send(app,`/api/admin/reports/${randomUUID()}/status`,{status:'cerrado'},cookie)).status,404);
  for(const query of ['limit=0','limit=1000','offset=-1','offset=foo','status=invalid'])assert.equal((await ownerGet('/api/admin/reports?'+query)).status,400);
  const stats=await (await ownerGet('/api/admin/stats')).json();assert.equal(stats.reports.total,1);assert.equal(stats.reports.reviewing,1);
  await send(app,'/api/auth/logout',{},cookie);
  assert.equal((await ownerGet('/api/admin/reports')).status,401);
});

test('SQLite migration, report status and analysis metadata survive closing and reopening', async t => {
  const dir=await mkdtemp(join(tmpdir(),'nexus-db-test-'));
  const path=join(dir,'nexus.sqlite');
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let db=openDatabase(path);
  let report,result;
  try{
    report=db.createReport(sampleReport());db.updateReport(report.id,'cerrado');
    result=db.saveAnalysis(analyzeContent({type:'mensaje',content:'URGENTE: tu cuenta bloqueada, comparte tu contraseña.'}));
  }finally{db.close();}
  db=openDatabase(path);
  try{
    assert.equal(db.listReports({limit:10,offset:0,status:''}).items[0].status,'cerrado');
    const analyses=db.listAnalyses({limit:10,offset:0});assert.equal(analyses.items[0].id,result.id);assert.equal(analyses.items[0].risk,'alto');
    assert.equal(Object.hasOwn(analyses.items[0],'content'),false);
    assert.equal(db.stats().reports.total,1);
  }finally{db.close();}
});

test('analysis uses input-dependent rules, stores no original text, and never calls AI', async t => {
  let calls=0;
  const app=await serve(t,{fetchImpl:()=>{calls++;throw new Error('No provider calls allowed');}});
  const high=await send(app,'/api/analyses',{type:'mensaje',content:'Urgente: cuenta bloqueada. Envíanos tu contraseña ahora.'});
  assert.equal(high.status,201);assert.equal((await high.json()).analysis.risk,'alto');
  const none=await send(app,'/api/analyses',{type:'enlace',content:'https://ejemplo.com/documentacion'});
  assert.equal((await none.json()).analysis.risk,'sin_senales');
  assert.equal(calls,0);
  const cookie=(await app.login()).headers.get('set-cookie').split(';')[0];
  const list=await (await fetch(app.url+'/api/admin/analyses',{headers:{Cookie:cookie}})).json();
  assert.equal(list.total,2);assert.doesNotMatch(JSON.stringify(list),/envianos|documentacion|contraseña ahora/i);
  assert.equal((await app.get('/data/nexus.sqlite')).status,404);
  for(const body of [{},{type:'mensaje',content:''},{type:'mensaje',content:'x'.repeat(4001)},{type:'enlace',content:'javascript:alert(1)'},{type:'enlace',content:'https://a.com https://b.com'},{type:'enlace',content:'not-a-url'}])assert.equal((await send(app,'/api/analyses',body)).status,400);
});

test('reports reject invalid fields, preserve SQL-like input as text and enforce submission limits', async t => {
  const app=await serve(t);
  for(const body of [{},{...sampleReport(),type:'bad'},{...sampleReport(),description:'x'},{...sampleReport(),medium:'bad'}])assert.equal((await send(app,'/api/reports',body)).status,400);
  const body={...sampleReport(),description:"<img src=x onerror=alert(1)> '); DROP TABLE reports; --"};
  assert.equal((await send(app,'/api/reports',body)).status,201);
  const limited=await send(app,'/api/reports',sampleReport());assert.equal(limited.status,429);
  const cookie=(await app.login()).headers.get('set-cookie').split(';')[0];
  const list=await (await fetch(app.url+'/api/admin/reports',{headers:{Cookie:cookie}})).json();
  assert.equal(list.items[0].description,body.description);
});

test('URL rules do not treat HTTPS as a safety guarantee', () => {
  assert.equal(analyzeContent({type:'enlace',content:'https://trusted.example@127.0.0.1/setup.exe'}).risk,'alto');
  assert.equal(analyzeContent({type:'enlace',content:'https://bit.ly/example'}).risk,'medio');
  assert.match(analyzeContent({type:'enlace',content:'https://example.com'}).summary,/no demuestra/);
  assert.equal(analyzeContent({type:'mensaje',content:'Un texto sin señales específicas de las reglas.'}).risk,'sin_senales');
});

test('report pagination is stable and status filters apply to totals and records', () => {
  const db=openDatabase(':memory:');
  try{
    assert.deepEqual({...db.stats().reports},{total:0,pending:0,reviewing:0,closed:0});
    for(let i=0;i<12;i++){const report=db.createReport(sampleReport());if(i%2===0)db.updateReport(report.id,'cerrado');}
    const first=db.listReports({limit:10,offset:0,status:''});
    const second=db.listReports({limit:10,offset:10,status:''});
    assert.equal(first.total,12);assert.equal(first.items.length,10);assert.equal(second.items.length,2);
    assert.equal(new Set([...first.items,...second.items].map(row=>row.id)).size,12);
    const closed=db.listReports({limit:10,offset:0,status:'cerrado'});
    assert.equal(closed.total,6);assert.ok(closed.items.every(row=>row.status==='cerrado'));
  }finally{db.close();}
});

test('public writes reject cross-site requests and oversized bodies without saving records', async t => {
  const app=await serve(t);
  for(const path of ['/api/reports','/api/analyses']){
    const response=await fetch(app.url+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://foreign.example'},body:JSON.stringify(sampleReport())});
    assert.equal(response.status,403);
  }
  const response=await fetch(app.url+'/api/reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({description:'x'.repeat(40000)})});
  assert.equal(response.status,413);
  const cookie=(await app.login()).headers.get('set-cookie').split(';')[0];
  const stats=await (await fetch(app.url+'/api/admin/stats',{headers:{Cookie:cookie}})).json();
  assert.equal(stats.reports.total,0);assert.equal(stats.analyses.total,0);
});

test('reported links only influence database analysis after owner approval and can be withdrawn', async t => {
  const app=await serve(t);
  const content='https://avisos-prueba.example/verificar?referencia=caso-demo';
  const check=async (url=content)=>(await (await send(app,'/api/analyses',{type:'enlace',content:url})).json()).analysis;
  assert.equal((await check()).risk,'sin_senales');
  const body={...sampleReport(),type:'enlace',content};
  const response=await send(app,'/api/reports',body);assert.equal(response.status,201);
  const {report}=await response.json();
  assert.equal((await check()).knowledge.matches.length,0);
  assert.equal((await send(app,`/api/admin/reports/${report.id}/review`,{decision:'aprobado'})).status,401);
  assert.equal((await app.get('/api/admin/knowledge')).status,401);
  const cookie=(await app.login()).headers.get('set-cookie').split(';')[0];
  const adminPost=(path,body)=>send(app,path,body,cookie);
  const adminGet=path=>fetch(app.url+path,{headers:{Cookie:cookie}});
  await adminPost(`/api/admin/reports/${report.id}/status`,{status:'cerrado'});
  assert.equal((await check()).knowledge.matches.length,0,'closing a report does not approve it');
  assert.equal((await adminPost(`/api/admin/reports/${report.id}/review`,{decision:'aprobado'})).status,200);
  let result=await check();assert.equal(result.risk,'medio');assert.equal(result.knowledge.matches[0].source,'community');
  assert.doesNotMatch(JSON.stringify(result),/caso-demo/);
  assert.equal((await check('https://avisos-prueba.example/otra-pagina')).risk,'sin_senales','a report does not blacklist the whole domain');
  const second=(await (await send(app,'/api/reports',{...body,requestId:randomUUID()})).json()).report;
  await adminPost(`/api/admin/reports/${second.id}/review`,{decision:'aprobado'});
  assert.equal((await check()).score,result.score,'multiple reports do not inflate scoring');
  const list=await (await adminGet('/api/admin/reports')).json();assert.equal(list.items[0].content,content);
  const knowledgeId=result.knowledge.matches[0].id;
  await adminPost(`/api/admin/knowledge/${knowledgeId}/active`,{active:false});
  await adminPost(`/api/admin/reports/${second.id}/review`,{decision:'aprobado'});
  assert.equal((await check()).knowledge.matches.length,0,'manual deactivation persists through later reviews');
  await adminPost(`/api/admin/knowledge/${knowledgeId}/active`,{active:true});
  await adminPost(`/api/admin/reports/${report.id}/review`,{decision:'rechazado'});
  assert.equal((await check()).knowledge.matches.length,1,'another approved contribution still supports the indicator');
  await adminPost(`/api/admin/reports/${second.id}/review`,{decision:'rechazado'});
  assert.equal((await check()).knowledge.matches.length,0);
});

test('reviewed message characteristics match similar messages without storing analysis text', () => {
  const db=openDatabase(':memory:');
  try{
    const message='Verificar cuenta mediante código en nuestro portal de prueba.';
    const report=db.createReport(validateReport({...sampleReport(),content:message}));
    const similar={type:'mensaje',content:'Nuestro portal usa un código para verificar la cuenta que mencionas.'};
    assert.equal(evaluateKnowledge(similar,db).matches.length,0);
    db.reviewReport(report.id,'aprobado');
    const knowledge=evaluateKnowledge(similar,db);
    assert.equal(knowledge.matches.length,1);assert.equal(knowledge.matches[0].kind,'pattern');
    const result=db.saveAnalysis(applyKnowledge(analyzeContent(similar),knowledge));
    assert.equal(result.risk,'medio');assert.ok(result.signals.some(signal=>signal.includes('aporte revisado')));
    assert.doesNotMatch(JSON.stringify(db.listAnalyses({limit:10,offset:0})),/que mencionas/);
    assert.equal(evaluateKnowledge({type:'mensaje',content:'Un código sin las otras características.'},db).matches.length,0);
    assert.ok(evaluateKnowledge({type:'mensaje',content:message.toUpperCase()},db).matches.some(item=>item.kind==='message'));
  }finally{db.close();}
});

test('invalid reviews, missing evidence, oversized report content and changed retry content are rejected', async t => {
  const app=await serve(t);
  assert.equal((await send(app,'/api/reports',{...sampleReport(),content:'x'.repeat(4001)})).status,400);
  assert.equal((await send(app,'/api/reports',{...sampleReport(),type:'enlace',content:'javascript:alert(1)'})).status,400);
  const body={...sampleReport(),content:'https://portal-prueba.example/caso',type:'enlace'};
  const report=(await (await send(app,'/api/reports',body)).json()).report;
  assert.equal((await send(app,'/api/reports',{...body,content:'https://portal-prueba.example/caso-distinto'})).status,409);
  const empty=(await (await send(app,'/api/reports',sampleReport())).json()).report;
  const cookie=(await app.login()).headers.get('set-cookie').split(';')[0];
  assert.equal((await send(app,`/api/admin/reports/${report.id}/review`,{decision:'invalid'},cookie)).status,400);
  assert.equal((await send(app,`/api/admin/reports/${empty.id}/review`,{decision:'aprobado'},cookie)).status,400);
  assert.equal((await send(app,`/api/admin/reports/${randomUUID()}/review`,{decision:'aprobado'},cookie)).status,404);
  assert.equal((await send(app,`/api/admin/knowledge/${randomUUID()}/active`,{active:'yes'},cookie)).status,400);
});

test('migration from v1 preserves existing reports and only activates reviewed legacy indicators', async t => {
  const dir=await mkdtemp(join(tmpdir(),'nexus-knowledge-migration-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'nexus.sqlite');const id=randomUUID();
  const previous=new DatabaseSync(path);
  previous.exec(`CREATE TABLE reports(id TEXT PRIMARY KEY,request_id TEXT UNIQUE,type TEXT,medium TEXT,description TEXT,status TEXT,created_at TEXT,updated_at TEXT);
    CREATE TABLE analyses(id TEXT PRIMARY KEY,type TEXT,risk TEXT,score INTEGER,signals_json TEXT,method TEXT,created_at TEXT);PRAGMA user_version=1;`);
  previous.prepare('INSERT INTO reports VALUES (?,?,?,?,?,?,?,?)').run(id,randomUUID(),'enlace','correo','Reporte antiguo https://legado-prueba.example/caso','cerrado','2026-01-01','2026-01-01');previous.close();
  let db=openDatabase(path);
  const body={type:'enlace',content:'https://legado-prueba.example/caso'};
  try{
    const reports=db.listReports({limit:10,offset:0,status:''});assert.equal(reports.total,1);assert.equal(reports.items[0].id,id);assert.equal(reports.items[0].status,'cerrado');
    assert.equal(evaluateKnowledge(body,db).matches.length,0);db.reviewReport(id,'aprobado');assert.equal(evaluateKnowledge(body,db).matches.length,1);
  }finally{db.close();}
  db=openDatabase(path);
  try{assert.equal(evaluateKnowledge(body,db).matches.length,1);assert.equal(db.listReports({limit:10,offset:0,status:''}).total,1);}finally{db.close();}
});

test('educational lessons and exercises are public, source-linked and never consume AI', async t => {
  let calls=0;
  const app=await serve(t,{config:{mode:'gemini',geminiApiKey:'test-key'},fetchImpl:()=>{calls++;throw new Error('No AI for education');}});
  const response=await app.get('/api/education');assert.equal(response.status,200);
  const {lessons,quiz,sources}=await response.json();
  assert.equal(lessons.length,4);assert.equal(quiz.length,4);
  const ids=new Set(lessons.map(lesson=>lesson.id));assert.equal(ids.size,4);
  for(const lesson of lessons){assert.ok(lesson.why&&lesson.habit);assert.ok(lesson.steps.length>=3);assert.ok(sources.some(source=>source.id===lesson.source));}
  for(const question of quiz){assert.ok(ids.has(question.lessonId));assert.ok(Number.isInteger(question.correct)&&question.correct>=0&&question.correct<question.options.length);assert.ok(question.explanation.length>20);}
  for(const source of sources){assert.equal(new URL(source.url).protocol,'https:');}
  assert.equal(calls,0);
  assert.equal((await send(app,'/api/education',{})).status,405);
});

test('analyses recommend prevention lessons relevant to the detected signals', async t => {
  const app=await serve(t);
  for(const [body,expected] of [
    [{type:'enlace',content:'https://ejemplo.com'},'enlaces'],
    [{type:'mensaje',content:'Urgente: comparte tu contraseña para desbloquear la cuenta.'},'cuentas'],
    [{type:'enlace',content:'https://ejemplo.com/aplicacion.exe'},'archivos'],
  ]){
    const response=await send(app,'/api/analyses',body);assert.equal(response.status,201);
    const {analysis}=await response.json();assert.ok(analysis.education.lessonIds.includes(expected));
    assert.ok(analysis.education.message.includes('riesgo'));
  }
});
