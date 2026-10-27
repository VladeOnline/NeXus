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
  }
  navButtons.forEach(button=>button.addEventListener('click',()=>showView(button.dataset.view)));
  mobileToggle.addEventListener('click',()=>{
    const open=nav.classList.toggle('open');
    mobileToggle.setAttribute('aria-expanded',String(open));
    mobileToggle.setAttribute('aria-label',open?'Cerrar menú':'Abrir menú');
  });
  document.getElementById('home-cta').addEventListener('click',()=>showView('analizar'));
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
  document.getElementById('analyze-submit').addEventListener('click',()=>showView('resultado'));
  document.getElementById('retry-analysis').addEventListener('click',()=>{resetAnalysis();showView('analizar')});
  document.querySelectorAll('.filter').forEach(button=>button.addEventListener('click',()=>{
    const category=button.dataset.filter;
    document.querySelectorAll('.filter').forEach(item=>{const active=item===button;item.classList.toggle('active',active);item.setAttribute('aria-pressed',String(active))});
    document.querySelectorAll('.case-card').forEach(card=>{card.hidden=category!=='todos'&&!card.dataset.category.split(' ').includes(category)});
  }));
  const reportForm=document.getElementById('report-form');
  const confirmation=document.getElementById('report-confirmation');
  reportForm.addEventListener('submit',event=>{
    event.preventDefault();
    if(!reportForm.reportValidity())return;
    reportForm.reset();
    reportForm.hidden=true;
    confirmation.classList.add('active');
  });
  document.getElementById('another-report').addEventListener('click',()=>{
    confirmation.classList.remove('active');
    reportForm.hidden=false;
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

// Interfaz local de demostracion. No envia consultas ni guarda conversaciones.
(() => {
  const panel = document.getElementById('nexus-chat');
  const launcher = document.getElementById('chat-launcher');
  const form = document.getElementById('chat-form');
  const input = document.getElementById('chat-input');
  const messages = document.getElementById('chat-messages');
  const status = document.getElementById('chat-status');
  const send = document.getElementById('chat-send');
  const suggestions = [...document.querySelectorAll('[data-chat-question]')];
  const welcome = messages.firstElementChild.cloneNode(true);
  let pending = null;

  function setOpen(open) {
    panel.hidden = !open;
    launcher.setAttribute('aria-expanded', String(open));
    launcher.setAttribute('aria-label', open ? 'Cerrar asistente NeXus' : 'Abrir asistente NeXus');
    if (open) { input.focus({ preventScroll: true }); }
    else { launcher.focus({ preventScroll: true }); }
  }
  launcher.addEventListener('click', () => setOpen(panel.hidden));
  document.getElementById('chat-close').addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) {
      event.preventDefault();
      setOpen(false);
    }
  });

  function addMessage(role, text) {
    const message = document.createElement('div');
    message.className = `chat-message chat-message--${role}`;
    const author = document.createElement('span');
    author.className = 'chat-author';
    author.textContent = role === 'user' ? 'Tú' : 'NeXus · Ejemplo';
    const body = document.createElement('p');
    body.textContent = text;
    message.append(author, body);
    messages.append(message);
    // Mantiene acotado el DOM incluso durante sesiones largas.
    while (messages.children.length > 41) messages.firstElementChild.remove();
    messages.scrollTop = messages.scrollHeight;
  }

  function demoReply(question) {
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

  function setBusy(busy) {
    send.disabled = busy;
    suggestions.forEach(button => { button.disabled = busy; });
    status.textContent = busy ? 'Buscando respuesta de ejemplo…' : '';
  }
  function submitQuestion(value) {
    const question = value.trim().slice(0, 1200);
    if (!question || pending !== null) return;
    addMessage('user', question);
    input.value = '';
    setBusy(true);
    // Sustituir esta respuesta local por una llamada al backend al integrar la IA.
    pending = setTimeout(() => {
      pending = null;
      addMessage('assistant', demoReply(question));
      setBusy(false);
    }, 300);
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    submitQuestion(input.value);
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      submitQuestion(input.value);
    }
  });
  suggestions.forEach(button => button.addEventListener('click', () => {
    submitQuestion(button.dataset.chatQuestion);
    input.focus({ preventScroll: true });
  }));
  document.getElementById('chat-reset').addEventListener('click', () => {
    clearTimeout(pending);
    pending = null;
    setBusy(false);
    messages.replaceChildren(welcome.cloneNode(true));
    input.value = '';
    input.focus({ preventScroll: true });
  });
})();
