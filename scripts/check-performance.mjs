import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// Local Chrome audit, without dependencies or changes to the user's browser profile.
const output = resolve(process.argv[2] || 'performance/results.json');
await mkdir(dirname(output), { recursive: true });
const profile = await mkdtemp(join(tmpdir(), 'nexus-performance-'));
const browser = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--disable-background-networking', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], windowsHide: true });
let sequence = 0;
let buffer = '';
const pending = new Map();
const listeners = new Map();
let session;
function call(method, params = {}, sessionId = session) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`Timeout: ${method}`)); }, 20000);
    pending.set(id, { resolve, reject, timeout });
    browser.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
  });
}
browser.stdio[4].on('data', chunk => {
  buffer += chunk;
  let end;
  while ((end = buffer.indexOf('\0')) !== -1) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    if (message.id) {
      const job = pending.get(message.id);
      if (job) {
        clearTimeout(job.timeout); pending.delete(message.id);
        message.error ? job.reject(new Error(JSON.stringify(message.error))) : job.resolve(message.result);
      }
    } else {
      for (const handler of listeners.get(message.method) || []) handler(message.params);
    }
  }
});
browser.on('error', error => { console.error(error); process.exitCode = 1; });
function on(name, handler) {
  if (!listeners.has(name)) listeners.set(name, []);
  listeners.get(name).push(handler);
}
async function evaluate(expression) {
  const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
}
const pause = ms => new Promise(r => setTimeout(r, ms));
let layers = [];
const errors = [];
on('LayerTree.layerTreeDidChange', e => { if (e.layers) layers = e.layers; });
on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails.text));
async function sample(label) {
  await pause(700);
  await call('Page.bringToFront');
  const screenshot = await call('Page.captureScreenshot', { format: 'png' });
  if (!process.argv.includes('--no-screenshots')) {
    await writeFile(output.replace(/\.json$/, `-${label}.png`), Buffer.from(screenshot.data, 'base64'));
  }
  const events = [];
  const collector = e => events.push(...e.value);
  on('Tracing.dataCollected', collector);
  await call('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,cc', transferMode: 'ReportEvents' }, undefined);
  const frame = await evaluate(`new Promise(resolve => {
    const times = []; let last; const start = performance.now();
    function next(now) {
      if(last !== undefined) times.push(now-last); last=now;
      if(now-start < 3000) requestAnimationFrame(next);
      else {const sorted=times.slice().sort((a,b)=>a-b); resolve({frames:times.length, meanMs:times.reduce((a,b)=>a+b,0)/times.length,p95Ms:sorted[Math.floor(sorted.length*.95)],over25ms:times.filter(t=>t>25).length});}
    } requestAnimationFrame(next);
  })`);
  const done = new Promise(resolve => on('Tracing.tracingComplete', resolve));
  await call('Tracing.end', {}, undefined); await done;
  listeners.set('Tracing.dataCollected', listeners.get('Tracing.dataCollected').filter(x => x !== collector));
  const names = ['Paint', 'RasterTask', 'Layout', 'UpdateLayoutTree'];
  const work = Object.fromEntries(names.map(name => {
    const matching = events.filter(e => e.name === name && e.ph === 'X');
    return [name, { count: matching.length, totalMs: matching.reduce((sum,e) => sum + (e.dur || 0), 0)/1000 }];
  }));
  const contentLayers = layers.filter(x => x.drawsContent);
  const surfaces = await evaluate(`[
    ['lines','.ambient-lines','::before'],['particles','.ambient-particles',null],
    ['glow1','.ambient','::before'],['glow2','.ambient','::after']
  ].map(([name,selector,pseudo])=>{const s=getComputedStyle(document.querySelector(selector),pseudo);return {name,width:parseFloat(s.width),height:parseFloat(s.height),display:s.display,animation:s.animationName};})`);
  return { label, frame, work, surfaces, layers: contentLayers.map(x => ({width:x.width,height:x.height,paintCount:x.paintCount})),
    animations: await evaluate(`document.getAnimations().map(a=>({name:a.animationName,state:a.playState}))`) };
}
try {
  const target = await call('Target.createTarget', { url: 'about:blank' }, undefined);
  session = (await call('Target.attachToTarget', { targetId: target.targetId, flatten: true }, undefined)).sessionId;
  await call('Page.enable'); await call('Runtime.enable'); await call('LayerTree.enable');
  await call('Page.bringToFront');
  await call('Emulation.setDeviceMetricsOverride', { width:1440,height:900,deviceScaleFactor:1,mobile:false });
  await call('Page.navigate', { url: process.env.NEXUS_URL || 'http://127.0.0.1:3000' });
  for (let i=0;i<50;i++) {
    if (await evaluate(`document.readyState==='complete' && typeof showView==='function'`)) break;
    await pause(200);
  }
  await evaluate(`document.fonts.ready.then(()=>true)`);
  await evaluate(`setTheme('oscuro')`);
  const robotChecks = {};
  if (await evaluate(`Boolean(document.getElementById('chat-greeting'))`)) {
    await pause(1300);
    robotChecks.robotGreeting = await evaluate(`(()=>{const e=document.getElementById('chat-greeting');return getComputedStyle(e).visibility==='visible' && getComputedStyle(e).opacity==='1' && e.textContent.includes('Hola')})()`);
    const greetingShot = await call('Page.captureScreenshot', {format:'png'});
    await writeFile(output.replace(/\.json$/, '-robot-greeting.png'), Buffer.from(greetingShot.data,'base64'));
  }
  const samples = [await sample('desktop-dark')];
  // Isolate each effect to locate paint/raster costs without changing source files.
  if (process.argv.includes('--isolate')) {
    for (const [label, css] of [
      ['without-glows','.ambient::before,.ambient::after{display:none!important}'],
      ['without-lines','.ambient-lines{display:none!important}'],
      ['without-particles','.ambient-particles{display:none!important}'],
    ]) {
      await evaluate(`(()=>{const s=document.createElement('style');s.id='audit-style';s.textContent=${JSON.stringify(css)};document.head.append(s)})()`);
      samples.push(await sample(label));
      await evaluate(`document.getElementById('audit-style').remove()`);
    }
  }
  await evaluate(`document.getElementById('theme-toggle').click()`);
  samples.push(await sample('desktop-light'));
  const checks = { ...robotChecks };
  checks.theme = await evaluate(`document.getElementById('app-shell').classList.contains('theme-light')`);
  checks.themeIcon = await evaluate(`getComputedStyle(document.getElementById('theme-icon-light')).display!=='none' && getComputedStyle(document.getElementById('theme-icon-dark')).display==='none'`);
  if (await evaluate(`Boolean(document.getElementById('nexus-chat'))`)) {
    // Add latency only in the test so pending/reset behavior is deterministic.
    await evaluate(`window.__auditChatRequests=[];window.__auditFetch=window.fetch.bind(window);window.fetch=(...args)=>{if(String(args[0])!=='/api/chat')return window.__auditFetch(...args);window.__auditChatRequests.push(JSON.parse(args[1].body));return new Promise(resolve=>setTimeout(resolve,100)).then(()=>window.__auditFetch(...args))}`);
    await evaluate(`setTheme('oscuro');document.getElementById('chat-launcher').click()`);
    checks.chatOpens = await evaluate(`!document.getElementById('nexus-chat').hidden && Boolean(document.activeElement.dataset.faqId)`);
    checks.robotGreetingDismissed = await evaluate(`getComputedStyle(document.getElementById('chat-greeting')).display==='none' && !document.getElementById('chat-greeting').classList.contains('chat-greeting--visible')`);
    await pause(250);
    let welcomeShot = await call('Page.captureScreenshot', {format:'png'});
    await writeFile(output.replace(/\.json$/, '-chat-welcome-dark.png'), Buffer.from(welcomeShot.data,'base64'));
    await evaluate(`setTheme('claro')`);
    await pause(200);
    welcomeShot = await call('Page.captureScreenshot', {format:'png'});
    await writeFile(output.replace(/\.json$/, '-chat-welcome-light.png'), Buffer.from(welcomeShot.data,'base64'));
    await evaluate(`setTheme('oscuro')`);
    await evaluate(`document.querySelector('[data-chat-question]').click()`);
    await pause(400);
    checks.chatReply = await evaluate(`document.querySelector('#chat-messages .chat-message:last-child').textContent.includes('Cierra la página')`);
    checks.publicFaqNeverUsesChat = await evaluate(`window.__auditChatRequests.length===0`);
    checks.faqCollapsesAfterAnswer = await evaluate(`!document.getElementById('chat-faqs').open && document.activeElement.id==='chat-messages'`);
    checks.answerStartsVisible = await evaluate(`(()=>{const message=document.querySelector('#chat-messages .chat-message:last-child').getBoundingClientRect();const log=document.getElementById('chat-messages').getBoundingClientRect();return message.top>=log.top && message.top<log.top+40})()`);
    let shot = await call('Page.captureScreenshot', {format:'png'});
    await writeFile(output.replace(/\.json$/, '-chat-dark.png'), Buffer.from(shot.data,'base64'));
    await evaluate(`document.getElementById('chat-input').value='Consulta privada sin sesión';document.getElementById('chat-form').dispatchEvent(new Event('submit',{cancelable:true}))`);
    checks.publicCannotSubmit = await evaluate(`window.__auditChatRequests.length===0 && document.getElementById('chat-form').hidden`);
    if (process.env.NEXUS_TEST_OWNER_PASSWORD) {
    if (!await evaluate(`fetch('/api/health').then(r=>r.json()).then(d=>d.chat.mode==='demo')`)) throw new Error('Private browser checks require CHAT_MODE=demo to avoid API usage.');
    await evaluate(`document.getElementById('chat-owner-toggle').click();document.getElementById('chat-owner-password').value=${JSON.stringify(process.env.NEXUS_TEST_OWNER_PASSWORD)};document.getElementById('chat-owner-form').dispatchEvent(new Event('submit',{cancelable:true}))`);
    await pause(400);
    checks.ownerLogin = await evaluate(`!document.getElementById('chat-form').hidden && !document.getElementById('chat-input').disabled`);
    await evaluate(`document.getElementById('chat-input').value='Ya abrí un enlace desconocido y no sé qué hacer.';document.getElementById('chat-form').dispatchEvent(new Event('submit',{cancelable:true}))`);
    checks.chatBusy = await evaluate(`document.getElementById('chat-send').disabled`);
    await pause(400);
    checks.ownerReply = await evaluate(`document.querySelector('#chat-messages .chat-message:last-child').textContent.includes('Cierra la página')`);
    await evaluate(`setTheme('claro');document.getElementById('chat-input').value='<img src=x onerror=alert(1)> ¿Cómo reconozco un correo falso?';document.getElementById('chat-input').focus()`);
    await call('Input.dispatchKeyEvent', {type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await call('Input.dispatchKeyEvent', {type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await pause(400);
    checks.chatSafeText = await evaluate(`!document.querySelector('#chat-messages img') && document.getElementById('chat-messages').textContent.includes('<img')`);
    checks.chatEnter = await evaluate(`document.querySelector('#chat-messages .chat-message:last-child').textContent.includes('dirección completa del remitente')`);
    checks.chatContext = await evaluate(`window.__auditChatRequests.at(-1).messages.length===3`);
    shot = await call('Page.captureScreenshot', {format:'png'});
    await writeFile(output.replace(/\.json$/, '-chat-light.png'), Buffer.from(shot.data,'base64'));
    await evaluate(`document.getElementById('chat-input').value='   ';document.getElementById('chat-form').dispatchEvent(new Event('submit',{cancelable:true}))`);
    checks.chatBlankIgnored = await evaluate(`document.querySelectorAll('#chat-messages .chat-message').length===5`);
    await evaluate(`document.getElementById('chat-input').value='Revisa este caso de enlace desconocido';document.getElementById('chat-form').dispatchEvent(new Event('submit',{cancelable:true}));document.getElementById('chat-reset').click()`);
    await pause(400);
    checks.chatReset = await evaluate(`document.querySelectorAll('#chat-messages .chat-message').length===1 && !document.getElementById('chat-send').disabled`);
    await evaluate(`document.querySelector('[data-faq-id]').click()`);
    await pause(150);
    checks.ownerFaqNeverUsesChat = await evaluate(`window.__auditChatRequests.length===3`);
    await evaluate(`document.getElementById('chat-owner-toggle').click()`);
    await pause(250);
    checks.ownerLogout = await evaluate(`document.getElementById('chat-form').hidden && document.querySelectorAll('#chat-messages .chat-message').length===1`);
    }
    await evaluate(`setTheme('claro')`);
    await call('Input.dispatchKeyEvent', {type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await call('Input.dispatchKeyEvent', {type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    checks.chatEscape = await evaluate(`document.getElementById('nexus-chat').hidden && document.activeElement.id==='chat-launcher'`);
  }
  await evaluate(`document.getElementById('home-cta').click();document.getElementById('mode-link').click()`);
  checks.analysisMode = await evaluate(`document.getElementById('view-analizar').classList.contains('active') && document.getElementById('mode-link').getAttribute('aria-pressed')==='true'`);
  await evaluate(`document.getElementById('analyze-submit').click()`);
  checks.result = await evaluate(`document.getElementById('view-resultado').classList.contains('active')`);
  await evaluate(`showView('aprender');document.querySelector('[data-filter="banca"]').click()`);
  checks.filter = await evaluate(`[...document.querySelectorAll('.case-card')].filter(c=>!c.hidden).every(c=>c.dataset.category.split(' ').includes('banca'))`);
  await evaluate(`showView('reportar');document.getElementById('report-type').value='mensaje';document.getElementById('report-medium').value='sms';document.getElementById('report-description').value='Mensaje de prueba para verificar el formulario.';document.getElementById('report-form').requestSubmit()`);
  checks.report = await evaluate(`document.getElementById('report-confirmation').classList.contains('active')`);
  await evaluate(`showView('inicio')`);
  await call('Emulation.setDeviceMetricsOverride', { width:390,height:844,deviceScaleFactor:1,mobile:true });
  samples.push(await sample('mobile'));
  checks.mobileHeroFits = await evaluate(`[...document.querySelectorAll('.hero > *, .hero h1, .hero-description')].every(e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().right<=innerWidth+1)`);
  checks.mobileBackgroundMoves = await evaluate(`new Promise(resolve=>{const layer=document.querySelector('.ambient-lines');const before=getComputedStyle(layer,'::before').transform;setTimeout(()=>resolve(before!==getComputedStyle(layer,'::before').transform),150)})`);
  if (await evaluate(`Boolean(document.getElementById('nexus-chat'))`)) {
    await evaluate(`document.getElementById('chat-reset').click()`);
    await evaluate(`document.getElementById('chat-launcher').click()`);
    await pause(250);
    checks.chatMobileFits = await evaluate(`(()=>{const r=document.getElementById('nexus-chat').getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight})()`);
    const shot = await call('Page.captureScreenshot', {format:'png'});
    await writeFile(output.replace(/\.json$/, '-chat-mobile.png'), Buffer.from(shot.data,'base64'));
    await evaluate(`document.getElementById('chat-close').click()`);
  }
  await evaluate(`document.getElementById('mobile-toggle').click()`);
  checks.mobileMenu = await evaluate(`document.getElementById('main-nav').classList.contains('open')`);
  await evaluate(`document.querySelector('[data-view="acerca"]').click()`);
  checks.menuCloses = await evaluate(`!document.getElementById('main-nav').classList.contains('open') && document.getElementById('view-acerca').classList.contains('active')`);
  checks.noHorizontalOverflow = await evaluate(`document.documentElement.scrollWidth<=innerWidth`);
  await evaluate(`showView('aprender');window.scrollTo({top:500,behavior:'instant'})`);
  checks.scroll = await evaluate(`scrollY>0`);
  await call('Emulation.setEmulatedMedia', { features:[{name:'prefers-reduced-motion',value:'reduce'}] });
  checks.reducedMotion = await evaluate(`document.getAnimations().every(a=>a.playState!=='running')`);
  checks.noRuntimeErrors = errors.length === 0;
  const report = { date:new Date().toISOString(), environment:'Chrome headless; 3-second samples; deviceScaleFactor 1; no CPU throttling', samples, checks, errors };
  await writeFile(output, JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
  if (Object.values(checks).some(x=>!x)) process.exitCode=1;
} finally {
  try { await call('Browser.close', {}, undefined); } catch {}
  browser.kill();
}
