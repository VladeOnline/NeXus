import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// Local Chrome audit, without dependencies or changes to the user's browser profile.
const output = resolve(process.argv[2] || 'performance/results.json');
const communityTestUrl = 'https://ejemplo-prueba.invalid/caso-' + Date.now();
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
    robotChecks.footerIdentityIsClear = await evaluate(`(()=>{const a=document.querySelector('.footer-identity').getBoundingClientRect();const b=document.getElementById('chat-greeting').getBoundingClientRect();return a.right<=b.left||a.left>=b.right||a.bottom<=b.top||a.top>=b.bottom})()`);
    robotChecks.ownerEntryIsNotPublic = await evaluate(`!document.querySelector('#open-admin,.footer-admin')`);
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
  if(await evaluate(`Boolean(document.getElementById('home-learn'))`)){
    await evaluate(`document.getElementById('home-learn').click()`);
    checks.homeLearningLink=await evaluate(`document.getElementById('view-aprender').classList.contains('active')`);
    await evaluate(`showView('inicio')`);
  }
  if(await evaluate(`Boolean(document.getElementById('learning-lessons'))`)){
    await evaluate(`showView('aprender')`);
    for(let i=0;i<40;i++){if(await evaluate(`document.querySelectorAll('.learning-lesson').length===4`))break;await pause(100);}
    checks.publicPreventionLessons=await evaluate(`document.querySelectorAll('.learning-lesson').length===4 && [...document.querySelectorAll('#learning-sources a')].every(a=>a.href.startsWith('https://'))`);
    await evaluate(`document.getElementById('learning-reset').click();document.getElementById('lesson-pausa').open=true;document.querySelector('[data-complete-lesson="pausa"]').click();window.__educationPosts=[];window.__educationFetch=window.fetch;window.fetch=(...args)=>{if(args[1]?.method==='POST')window.__educationPosts.push(String(args[0]));return window.__educationFetch(...args)};document.querySelector('#quiz-question input[value="0"]').checked=true;document.getElementById('learning-quiz').requestSubmit()`);
    checks.quizExplainsIncorrectAnswer=await evaluate(`document.getElementById('quiz-feedback').textContent.includes('Puedes aprender') && document.getElementById('quiz-feedback').textContent.includes('Una opción más segura')`);
    await evaluate(`document.getElementById('quiz-next').click();for(const value of [2,0,1]){document.querySelector('#quiz-question input[value="'+value+'"]').checked=true;document.getElementById('learning-quiz').requestSubmit();document.getElementById('quiz-next').click()}`);
    checks.quizCompletesWithFeedback=await evaluate(`document.getElementById('learning-quiz').hidden && document.getElementById('quiz-feedback').textContent.includes('3 de 4')`);
    checks.practiceNeverWritesToBackend=await evaluate(`window.__educationPosts.length===0`);
    await evaluate(`window.fetch=window.__educationFetch`);
    await call('Page.reload');
    for(let i=0;i<40;i++){if(await evaluate(`document.readyState==='complete' && typeof showView==='function' && Boolean(document.getElementById('learning-quiz'))`))break;await pause(100);}
    await evaluate(`showView('aprender')`);
    for(let i=0;i<40;i++){if(await evaluate(`document.querySelectorAll('.learning-lesson').length===4`))break;await pause(100);}
    checks.learningProgressSurvivesReload=await evaluate(`document.querySelector('[data-complete-lesson="pausa"]').getAttribute('aria-pressed')==='true' && document.getElementById('learning-progress').textContent.includes('Práctica realizada')`);
    await evaluate(`document.getElementById('learning-reset').click()`);
    checks.learningProgressCanReset=await evaluate(`document.getElementById('learning-progress').textContent.includes('0 de 4') && document.getElementById('learning-progress').textContent.includes('Práctica pendiente')`);
    await pause(350);
    const learningShot=await call('Page.captureScreenshot',{format:'png'});
    await writeFile(output.replace(/\.json$/, '-learning-desktop.png'),Buffer.from(learningShot.data,'base64'));
    await evaluate(`showView('inicio')`);
  }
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
  await evaluate(`document.getElementById('content-input').value='https://ejemplo.com';document.getElementById('analyze-submit').click()`);
  for(let i=0;i<40;i++){if(await evaluate(`document.getElementById('view-resultado').classList.contains('active')`))break;await pause(100);}
  checks.result = await evaluate(`document.getElementById('view-resultado').classList.contains('active')`);
  checks.analysisUsesInput = await evaluate(`document.querySelector('[data-template-id="risk-title"]').textContent==='SIN SEÑALES DETECTADAS' && document.querySelector('[data-template-id="result-intro"]').textContent.includes('Referencia:')`);
  for(let i=0;i<30;i++){if(await evaluate(`Boolean(document.querySelector('#result-lessons [data-lesson]'))`))break;await pause(100);}
  checks.analysisTeachesPrevention=await evaluate(`Boolean(document.querySelector('#result-lessons [data-lesson="enlaces"]'))`);
  await evaluate(`document.querySelector('#result-lessons [data-lesson="enlaces"]').click()`);
  await pause(250);
  checks.analysisOpensRelevantLesson=await evaluate(`document.getElementById('view-aprender').classList.contains('active') && document.getElementById('lesson-enlaces').open`);
  await evaluate(`showView('aprender');document.querySelector('[data-filter="banca"]').click()`);
  checks.filter = await evaluate(`[...document.querySelectorAll('.case-card')].filter(c=>!c.hidden).every(c=>c.dataset.category.split(' ').includes('banca'))`);
  await evaluate(`showView('resultado');document.getElementById('report-from-analysis').click()`);
  checks.reportAnalysisPrefillsContent=await evaluate(`document.getElementById('view-reportar').classList.contains('active') && document.getElementById('report-content').value==='https://ejemplo.com'`);
  await evaluate(`document.getElementById('report-type').value='enlace';document.getElementById('report-content').value=${JSON.stringify(communityTestUrl)};document.getElementById('report-medium').value='sms';document.getElementById('report-description').value='Mensaje de prueba para verificar el formulario. <img src=x onerror=alert(1)>';window.__reportFetch=window.fetch;window.fetch=(...args)=>String(args[0])==='/api/reports'?Promise.resolve(Response.json({error:{message:'Fallo simulado del servidor.'}},{status:503})):window.__reportFetch(...args);document.getElementById('report-form').requestSubmit()`);
  await pause(200);
  checks.reportFailurePreservesInput = await evaluate(`!document.querySelector('#report-form [type="submit"]').disabled && !document.getElementById('report-description').disabled && document.getElementById('report-description').value.includes('Mensaje de prueba') && !document.getElementById('report-confirmation').classList.contains('active') && document.getElementById('report-form').textContent.includes('Fallo simulado')`);
  await evaluate(`window.fetch=window.__reportFetch;document.getElementById('report-form').requestSubmit()`);
  for(let i=0;i<40;i++){if(await evaluate(`document.getElementById('report-confirmation').classList.contains('active')`))break;await pause(100);}
  checks.report = await evaluate(`document.getElementById('report-confirmation').classList.contains('active')`);
  checks.reportReceipt = await evaluate(`document.querySelector('[data-template-id="confirmation-body"]').textContent.includes('Referencia:')`);
  if(process.env.NEXUS_TEST_OWNER_PASSWORD){
    await evaluate(`location.hash='propietario'`);
    await pause(200);
    await evaluate(`document.getElementById('admin-password').value=${JSON.stringify(process.env.NEXUS_TEST_OWNER_PASSWORD)};document.getElementById('admin-login').requestSubmit()`);
    for(let i=0;i<40;i++){if(await evaluate(`!document.getElementById('admin-content').hidden`))break;await pause(100);}
    checks.adminShowsSavedReport = await evaluate(`!document.getElementById('admin-content').hidden && document.getElementById('admin-reports').textContent.includes('Mensaje de prueba para verificar el formulario.')`);
    checks.adminStoredTextIsSafe = await evaluate(`!document.querySelector('#admin-reports img') && document.getElementById('admin-reports').textContent.includes('<img')`);
    checks.adminShowsAnalysisHistory = await evaluate(`document.getElementById('admin-analyses').textContent.includes('Sin señales detectadas')`);
    checks.communityContributionIsPending=await evaluate(`document.querySelector('#admin-reports .knowledge-review-status').textContent.includes('Pendiente')`);
    checks.pendingReportDoesNotInfluence=await evaluate(`fetch('/api/analyses',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'enlace',content:${JSON.stringify(communityTestUrl)}})}).then(r=>r.json()).then(d=>d.analysis.knowledge.matches.length===0)`);
    await evaluate(`document.querySelector('#admin-reports [data-review="aprobado"]').click()`);
    for(let i=0;i<30;i++){if(await evaluate(`document.querySelector('#admin-reports .knowledge-review-status')?.textContent.includes('Aprobado')`))break;await pause(100);}
    checks.ownerApprovesContribution=await evaluate(`document.querySelector('#admin-reports .knowledge-review-status').textContent.includes('Aprobado')`);
    await evaluate(`document.querySelector('#admin-knowledge [data-indicator-id]').click()`);await pause(250);
    checks.ownerCanDisableSignal=await evaluate(`document.querySelector('#admin-knowledge [data-indicator-id]').textContent==='Activar señal'`);
    await evaluate(`document.querySelector('#admin-knowledge [data-indicator-id]').click()`);await pause(250);
    await evaluate(`(()=>{const s=document.querySelector('#admin-reports select');s.value='cerrado';s.dispatchEvent(new Event('change'))})()`);
    await pause(300);
    await evaluate(`document.getElementById('admin-filter').value='cerrado';document.getElementById('admin-filter').dispatchEvent(new Event('change'))`);
    await pause(300);
    checks.adminUpdatesReport = await evaluate(`document.querySelector('#admin-reports select')?.value==='cerrado'`);
    let adminShot=await call('Page.captureScreenshot',{format:'png'});
    await writeFile(output.replace(/\.json$/, '-admin-desktop.png'),Buffer.from(adminShot.data,'base64'));
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    checks.adminMobileFits=await evaluate(`document.documentElement.scrollWidth<=innerWidth`);
    adminShot=await call('Page.captureScreenshot',{format:'png'});
    await writeFile(output.replace(/\.json$/, '-admin-mobile.png'),Buffer.from(adminShot.data,'base64'));
    await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    await evaluate(`document.getElementById('admin-logout').click()`);
    await pause(300);
    checks.adminLogoutClearsRecords=await evaluate(`document.getElementById('admin-content').hidden && document.getElementById('admin-reports').children.length===0`);
    await evaluate(`showView('analizar');document.getElementById('mode-link').click();document.getElementById('content-input').value=${JSON.stringify(communityTestUrl)};document.getElementById('analyze-submit').click()`);
    for(let i=0;i<30;i++){if(await evaluate(`document.getElementById('view-resultado').classList.contains('active')`))break;await pause(100);}
    checks.approvedReportFeedsLaterAnalysis=await evaluate(`document.querySelector('.knowledge-summary').textContent.includes('aportes revisados de la comunidad') && document.querySelector('[data-template-id="risk-title"]').textContent==='SEÑALES MODERADAS'`);
    await pause(350);
    const matchShot=await call('Page.captureScreenshot',{format:'png'});
    await writeFile(output.replace(/\.json$/, '-knowledge-match.png'),Buffer.from(matchShot.data,'base64'));
  }
  await evaluate(`showView('inicio')`);
  await call('Emulation.setDeviceMetricsOverride', { width:390,height:844,deviceScaleFactor:1,mobile:true });
  samples.push(await sample('mobile'));
  checks.mobileHeroFits = await evaluate(`[...document.querySelectorAll('.hero > *, .hero h1, .hero-description')].every(e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().right<=innerWidth+1)`);
  checks.mobileBackgroundMoves = await evaluate(`new Promise(resolve=>{const layer=document.querySelector('.ambient-lines');const before=getComputedStyle(layer,'::before').transform;setTimeout(()=>resolve(before!==getComputedStyle(layer,'::before').transform),150)})`);
  await evaluate(`showView('aprender');document.getElementById('lesson-pausa').open=true`);
  checks.learningMobileFits=await evaluate(`document.documentElement.scrollWidth<=innerWidth`);
  await pause(350);
  const mobileLessonShot=await call('Page.captureScreenshot',{format:'png'});
  await writeFile(output.replace(/\.json$/, '-learning-mobile.png'),Buffer.from(mobileLessonShot.data,'base64'));
  await evaluate(`showView('inicio')`);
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
  // matchMedia entrega el cambio de preferencia de forma asíncrona.
  await pause(100);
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
