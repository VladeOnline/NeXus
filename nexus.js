const shell=document.getElementById('app-shell');
  const themeButton=document.getElementById('theme-toggle');
  function setTheme(theme){
    const light=theme==='claro';
    shell.classList.toggle('theme-light',light);
    document.getElementById('theme-icon-light').toggleAttribute('hidden',!light);
    document.getElementById('theme-icon-dark').toggleAttribute('hidden',light);
    themeButton.setAttribute('aria-label',light?'Cambiar a modo oscuro':'Cambiar a modo claro');
    themeButton.title=light?'Cambiar a modo oscuro':'Cambiar a modo claro';
    themeButton.setAttribute('aria-pressed',String(light));
    document.dispatchEvent(new CustomEvent('nexus:theme',{detail:theme}));
  }
  let savedTheme='oscuro';
  try{savedTheme=sessionStorage.getItem('nexus-theme')==='claro'?'claro':'oscuro'}catch(e){}
  setTheme(savedTheme);
  themeButton.addEventListener('click',()=>{
    const next=shell.classList.contains('theme-light')?'oscuro':'claro';
    setTheme(next);
    try{sessionStorage.setItem('nexus-theme',next)}catch(e){}
  });
  const views=document.querySelectorAll('.view');
  const navButtons=document.querySelectorAll('.nav-link');
  const nav=document.getElementById('main-nav');
  const mobileToggle=document.getElementById('mobile-toggle');
  const input=document.getElementById('content-input');
  const messageMode=document.getElementById('mode-message');
  const linkMode=document.getElementById('mode-link');
  function showView(name){
    if(!document.getElementById('view-'+name))return;
    views.forEach(view=>view.classList.toggle('active',view.id==='view-'+name));
    navButtons.forEach(button=>{
      const active=button.dataset.view===(name==='resultado'?'analizar':name);
      button.classList.toggle('active',active);
      if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
    });
    nav.classList.remove('open');
    mobileToggle.setAttribute('aria-expanded','false');
    mobileToggle.setAttribute('aria-label','Abrir menú');
    window.scrollTo({top:0,behavior:'instant'});
    document.dispatchEvent(new CustomEvent('nexus:view', {detail:name}));
  }
  navButtons.forEach(button=>button.addEventListener('click',()=>showView(button.dataset.view)));
  mobileToggle.addEventListener('click',()=>{
    const open=nav.classList.toggle('open');
    mobileToggle.setAttribute('aria-expanded',String(open));
    mobileToggle.setAttribute('aria-label',open?'Cerrar menú':'Abrir menú');
  });
  document.getElementById('home-cta').addEventListener('click',()=>showView('analizar'));
  document.getElementById('home-learn').addEventListener('click',()=>showView('aprender'));
  function selectMode(mode){
    const isMessage=mode==='mensaje';
    messageMode.classList.toggle('active',isMessage);
    linkMode.classList.toggle('active',!isMessage);
    messageMode.setAttribute('aria-pressed',String(isMessage));
    linkMode.setAttribute('aria-pressed',String(!isMessage));
    document.getElementById('message-help').hidden=!isMessage;
    document.getElementById('link-help').hidden=isMessage;
    input.setAttribute('aria-describedby',isMessage?'message-help':'link-help');
    input.placeholder=isMessage?'Pega aquí el texto del mensaje sospechoso…':'Pega aquí el enlace sospechoso…';
  }
  messageMode.addEventListener('click',()=>selectMode('mensaje'));
  linkMode.addEventListener('click',()=>selectMode('enlace'));
  function resetAnalysis(){input.value='';selectMode('mensaje')}
  document.getElementById('clear-analysis').addEventListener('click',()=>{resetAnalysis();input.focus()});
  async function apiRequest(path, body) {
    const response = await fetch(path, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), signal:AbortSignal.timeout(15000)});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || 'No se pudo completar la solicitud.');
    return data;
  }
  const analysisStatus = document.createElement('p');
  analysisStatus.className='api-status'; analysisStatus.setAttribute('role','status');
  document.getElementById('analyze-submit').closest('.form-actions').after(analysisStatus);
  input.maxLength=4000;
  function textAt(id, value){document.querySelector(`[data-template-id="${id}"]`).textContent=value;}
  function renderList(selector, values){
    const list=document.querySelector(selector);
    list.replaceChildren(...values.map(value=>{const item=document.createElement('li');item.textContent=value;return item;}));
  }
  const knowledgeSummary=document.createElement('p');knowledgeSummary.className='knowledge-summary';knowledgeSummary.setAttribute('role','status');
  document.querySelector('#view-resultado .page-heading').append(knowledgeSummary);
  const reportFromAnalysis=document.createElement('button');reportFromAnalysis.type='button';reportFromAnalysis.className='secondary';reportFromAnalysis.id='report-from-analysis';reportFromAnalysis.textContent='Reportar este contenido';
  document.getElementById('retry-analysis').after(reportFromAnalysis);
  document.getElementById('analyze-submit').addEventListener('click',async event=>{
    const button=event.currentTarget;
    if(button.disabled)return;
    if(input.value.trim().length<5){analysisStatus.textContent='Introduce al menos 5 caracteres para analizar.';input.focus();return;}
    button.disabled=true; input.disabled=true; document.getElementById('clear-analysis').disabled=true;
    analysisStatus.textContent='Evaluando señales…';
    try{
      const {analysis}=await apiRequest('/api/analyses',{type:messageMode.getAttribute('aria-pressed')==='true'?'mensaje':'enlace',content:input.value});
      const labels={alto:'SEÑALES ALTAS',medio:'SEÑALES MODERADAS',sin_senales:'SIN SEÑALES DETECTADAS'};
      textAt('risk-title',labels[analysis.risk]);textAt('risk-description',analysis.summary);
      textAt('result-intro','Evaluación por reglas sobre el contenido enviado. Referencia: '+analysis.id);
      textAt('risk-kicker','Resultado de las reglas preventivas');
      textAt('result-disclaimer',analysis.limitation);
      document.dispatchEvent(new CustomEvent('nexus:analysis-education',{detail:analysis.education}));
      const community=analysis.knowledge.matches.filter(item=>item.source==='community').length;
      knowledgeSummary.textContent=community?`Base consultada · ${community} coincidencia(s) con aportes revisados de la comunidad.`:analysis.knowledge.matches.length?'Base consultada · Coincidencias con características preventivas iniciales.':'Base consultada · Sin coincidencias activas. Esto no demuestra que el contenido sea seguro.';
      renderList('.detail-list.signals',analysis.signals.length?analysis.signals:['Ninguna de las reglas aplicadas detectó señales. Verifica siempre por canales oficiales.']);
      renderList('[data-template-id="advice-card"] .detail-list',analysis.recommendations);
      document.querySelector('[data-template-id="result-summary"]').dataset.risk=analysis.risk;
      const bars=document.querySelector('.risk-bars');bars.dataset.risk=analysis.risk;bars.setAttribute('aria-label',labels[analysis.risk]);
      analysisStatus.textContent='';showView('resultado');
    }catch(error){analysisStatus.textContent=error.name==='TimeoutError'?'El servidor tardó demasiado. Puedes volver a intentar.':error instanceof TypeError?'No se pudo conectar. Abre NeXus desde el servidor.':error.message;}
    finally{button.disabled=false;input.disabled=false;document.getElementById('clear-analysis').disabled=false;}
  });
  document.getElementById('retry-analysis').addEventListener('click',()=>{resetAnalysis();showView('analizar')});
  document.querySelectorAll('.filter').forEach(button=>button.addEventListener('click',()=>{
    const category=button.dataset.filter;
    document.querySelectorAll('.filter').forEach(item=>{const active=item===button;item.classList.toggle('active',active);item.setAttribute('aria-pressed',String(active))});
    document.querySelectorAll('.case-card').forEach(card=>{card.hidden=category!=='todos'&&!card.dataset.category.split(' ').includes(category)});
  }));
  const reportForm=document.getElementById('report-form');
  const confirmation=document.getElementById('report-confirmation');
  const reportStatus=document.createElement('p');reportStatus.className='api-status';reportStatus.setAttribute('role','status');reportForm.append(reportStatus);
  let reportRequestId=crypto.randomUUID();
  let reportFingerprint='';
  reportFromAnalysis.addEventListener('click',()=>{
    confirmation.classList.remove('active');reportForm.hidden=false;
    reportRequestId=crypto.randomUUID();reportFingerprint='';reportStatus.textContent='';
    document.getElementById('report-type').value=messageMode.getAttribute('aria-pressed')==='true'?'mensaje':'enlace';
    document.getElementById('report-content').value=input.value;
    showView('reportar');document.getElementById('report-description').focus();
  });
  reportForm.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!reportForm.reportValidity())return;
    const button=reportForm.querySelector('[type="submit"]');if(button.disabled)return;
    const body={type:document.getElementById('report-type').value,medium:document.getElementById('report-medium').value,description:document.getElementById('report-description').value,content:document.getElementById('report-content').value};
    const fingerprint=JSON.stringify(body);if(reportFingerprint&&reportFingerprint!==fingerprint)reportRequestId=crypto.randomUUID();reportFingerprint=fingerprint;
    const fields=[...reportForm.querySelectorAll('input,select,textarea')];
    button.disabled=true;fields.forEach(field=>field.disabled=true);reportStatus.textContent='Guardando reporte…';
    try{
      const {report}=await apiRequest('/api/reports',{...body,requestId:reportRequestId});
      textAt('confirmation-title','Reporte recibido');
      textAt('confirmation-body','Guardado en NeXus con estado pendiente. Referencia: '+report.id+'. No se ha enviado a ninguna entidad externa.');
      reportForm.reset();reportForm.hidden=true;confirmation.classList.add('active');reportStatus.textContent='';
    }catch(error){reportStatus.textContent=error.name==='TimeoutError'?'No pudimos confirmar el envío. Reintenta sin cambiar los datos para evitar duplicados.':error instanceof TypeError?'No se pudo conectar con NeXus. Tus datos siguen en el formulario.':error.message;}
    finally{button.disabled=false;fields.forEach(field=>field.disabled=false);}
  });
  document.getElementById('another-report').addEventListener('click',()=>{
    confirmation.classList.remove('active');
    reportForm.hidden=false;
    reportRequestId=crypto.randomUUID();reportFingerprint='';reportStatus.textContent='';
    document.getElementById('report-type').focus();
  });
  if (window.lucide) {
    window.lucide.createIcons();
  } else {
    document.getElementById('icons-script').addEventListener('load', () => {
      if (window.lucide) window.lucide.createIcons();
    }, { once: true });
  }

// Pausa el fondo mientras la pestaña no está visible, sin temporizadores.
function syncAmbientMotion() {
  document.documentElement.classList.toggle('motion-paused', document.hidden);
}
document.addEventListener('visibilitychange', syncAmbientMotion);
syncAmbientMotion();

// Motion Mini: solo transforma capas decorativas; sin bucles JS por fotograma.
// Si el CDN no está disponible, Web Animations conserva el mismo movimiento.
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = matchMedia('(max-width: 680px)');
  let animate = (element, keyframes, options) => {
    const animation = element.animate(keyframes, {
      duration: options.duration * 1000, iterations: Infinity,
      easing: 'ease-in-out', direction: 'alternate',
    });
    return {play: () => animation.play(), pause: () => animation.pause(), cancel: () => animation.cancel(),
      get time(){return (animation.currentTime || 0)/1000},set time(value){animation.currentTime=value*1000}};
  };
  let controls = [];
  let libraryRequested = false;
  let generation = 0;
  function clear() {
    // cancel() no intenta fijar estilos en capas que ya están ocultas.
    controls.forEach(control => control.cancel());
    controls = [];
  }
  function sync(rebuild = false) {
    const eligible = !reduced.matches;
    if (!eligible) { clear(); return; }
    const previousTimes = rebuild ? controls.map(control => control.time) : [];
    if (rebuild) clear();
    if (!controls.length && !document.hidden) {
      const layers = [
        ['.ambient-bloom--sky', ['translate(0,0) scale(1)', 'translate(-90px,65px) scale(1.18)'], 18],
        ...(!mobile.matches ? [
          ['.ambient-bloom--mint', ['translate(0,0) scale(1)', 'translate(100px,-65px) scale(1.14)'], 22],
          ['.ambient-orbit', ['rotate(-20deg)', 'rotate(100deg)'], 30],
          ['.ambient-aurora', ['translate(-35px,-20px) rotate(-18deg)', 'translate(65px,45px) rotate(8deg)'], 20],
        ] : []),
      ];
      controls = layers.map(([selector, transform, duration]) => animate(
        document.querySelector(selector), {transform}, {duration, repeat:Infinity, repeatType:'reverse', ease:'easeInOut'},
      ));
      controls.forEach((control,index)=>{if(Number.isFinite(previousTimes[index]))control.time=previousTimes[index];});
    }
    controls.forEach(control => document.hidden || shell.classList.contains('is-navigating') ? control.pause() : control.play());
    if (!libraryRequested && !document.hidden) {
      libraryRequested = true;
      const request = ++generation;
      import('https://cdn.jsdelivr.net/npm/motion@14.11.1/mini/+esm').then(module => {
        if (request !== generation || typeof module.animate !== 'function') return;
        animate = module.animate;
        shell.dataset.backgroundEngine = 'motion-mini';
        sync(true);
      }).catch(() => { shell.dataset.backgroundEngine = 'native'; });
    }
  }
  document.addEventListener('nexus:theme', () => sync());
  document.addEventListener('nexus:motion-state', () => sync());
  document.addEventListener('visibilitychange', () => sync());
  reduced.addEventListener('change', () => sync(true));
  mobile.addEventListener('change', () => sync(true));
  window.addEventListener('pagehide', () => { generation++; clear(); });
  window.addEventListener('pageshow', () => sync());
  sync();
})();

// Transiciones de navegación interrumpibles: el contenido cambia al instante.
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const compact = matchMedia('(max-width: 680px)');
  let current = document.querySelector('.view.active')?.id.slice(5) || 'inicio';
  let running = [];
  let revealObserver;
  const revealed = new WeakSet();
  shell.classList.add('motion-ready');
  function settle() {
    if(!shell.classList.contains('is-navigating'))return;
    shell.classList.remove('is-navigating');
    document.dispatchEvent(new Event('nexus:motion-state'));
  }
  function cancel() { running.forEach(animation => animation.cancel()); running = [];settle(); }
  function enter(element, frames, options) {
    const animation = element.animate(frames, {duration:280,easing:'cubic-bezier(.22,.61,.36,1)',fill:'backwards',...options});
    running.push(animation);
    animation.addEventListener('finish', () => { running = running.filter(item => item !== animation); }, {once:true});
    return animation;
  }
  function revealCards(view) {
    revealObserver?.disconnect();
    if(reduced.matches || !('IntersectionObserver' in window))return;
    const observed = new WeakSet();
    revealObserver = new IntersectionObserver(entries => {
      for(const entry of entries) {
        // Usa la geometría que calcula el navegador; no fuerza layout al navegar.
        if(!observed.has(entry.target)){
          observed.add(entry.target);
          if(entry.isIntersecting){revealed.add(entry.target);revealObserver.unobserve(entry.target);}
          continue;
        }
        if(!entry.isIntersecting)continue;
        revealObserver.unobserve(entry.target);
        if(revealed.has(entry.target))continue;
        revealed.add(entry.target);
        enter(entry.target, [{opacity:.65,transform:'translateY(10px)'},{opacity:1,transform:'translateY(0)'}], {duration:260});
      }
    }, {threshold:.12});
    view.querySelectorAll('.case-card,.learning-recovery,.learning-practice').forEach(card => revealObserver.observe(card));
  }
  function transition(name, initial = false) {
    const view = document.getElementById('view-'+name);
    if(!view)return;
    current = name;
    cancel();
    revealObserver?.disconnect();
    if(reduced.matches)return;
    const distance = compact.matches ? 18 : 32;
    // Todas las secciones entran desde la izquierda y se deslizan a la derecha.
    // Una sola composición por sección: evita animar el padre y sus hijos a la vez.
    shell.classList.add('is-navigating');
    document.dispatchEvent(new Event('nexus:motion-state'));
    const pageAnimation=enter(view, [{transform:initial?'translateY(8px)':`translateX(-${distance}px)`},{transform:'translate(0,0)'}], {duration:compact.matches?220:280});
    pageAnimation.addEventListener('finish',settle,{once:true});
    // Dos acentos breves, sin transformar de nuevo bloques dentro de la página.
    const accents=name==='inicio'
      ? view.querySelectorAll('.hero h1,.hero-actions')
      : view.querySelectorAll('.page-heading');
    [...accents].slice(0,2).forEach((element,index)=>enter(element,
      [{opacity:.45},{opacity:1}],{duration:160,delay:30+index*40},
    ));
    revealCards(view);
  }
  document.addEventListener('nexus:view', event => {
    if(event.detail!==current)transition(event.detail);
  });
  document.addEventListener('visibilitychange', () => { if(document.hidden)cancel(); });
  reduced.addEventListener('change', () => { cancel();revealObserver?.disconnect(); });
  window.addEventListener('pagehide', () => {cancel();revealObserver?.disconnect();});
  // Profundidad discreta bajo el cursor, sin seguir el puntero en dispositivos táctiles.
  const art = document.querySelector('.hero-art');
  const fine = matchMedia('(hover:hover) and (pointer:fine)');
  let pointerFrame = 0;
  let bounds;
  let pointerX=0,pointerY=0;
  function resetTilt() {
    cancelAnimationFrame(pointerFrame);pointerFrame=0;
    art.style.removeProperty('transform');bounds=null;
  }
  art.addEventListener('pointermove', event => {
    if(reduced.matches || !fine.matches)return;
    pointerX=event.clientX;pointerY=event.clientY;
    if(pointerFrame)return;
    bounds ||= art.getBoundingClientRect();
    pointerFrame=requestAnimationFrame(() => {
      pointerFrame=0;
      const x=Math.max(-.5,Math.min(.5,(pointerX-bounds.left)/bounds.width-.5));
      const y=Math.max(-.5,Math.min(.5,(pointerY-bounds.top)/bounds.height-.5));
      art.style.transform=`perspective(1000px) rotateX(${y*-5}deg) rotateY(${x*5}deg)`;
    });
  },{passive:true});
  art.addEventListener('pointerleave',resetTilt);
  window.addEventListener('blur',resetTilt);
  window.addEventListener('resize',resetTilt,{passive:true});
  window.addEventListener('scroll',resetTilt,{passive:true});
  document.addEventListener('nexus:view',resetTilt);
  // Las órbitas y el flotado se conservan, pero descansan fuera de la pantalla.
  if('IntersectionObserver' in window){
    const heroObserver=new IntersectionObserver(entries=>{
      shell.classList.toggle('hero-out-of-view',!entries[0].isIntersecting);
    });
    heroObserver.observe(art);
  }
  reduced.addEventListener('change',resetTilt);
  fine.addEventListener('change',resetTilt);
  transition(current,true);
})();
