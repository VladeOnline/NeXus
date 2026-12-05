// Las FAQ son públicas y preparadas. El chat privado requiere sesión del propietario.
(() => {
  const byId = id => document.getElementById(id);
  const panel = byId('nexus-chat');
  const launcher = byId('chat-launcher');
  const greeting = byId('chat-greeting');
  const greetingTimer = setTimeout(() => greeting.classList.add('chat-greeting--visible'), 1000);
  const greetingEndTimer = setTimeout(() => greeting.classList.remove('chat-greeting--visible'), 9000);
  const form = byId('chat-form');
  const input = byId('chat-input');
  const messages = byId('chat-messages');
  const status = byId('chat-status');
  const send = byId('chat-send');
  const suggestions = [...document.querySelectorAll('[data-faq-id]')];
  const welcome = messages.firstElementChild.cloneNode(true);
  const ownerForm = byId('chat-owner-form');
  const ownerToggle = byId('chat-owner-toggle');
  const password = byId('chat-owner-password');
  const ownerStatus = byId('chat-owner-status');
  const faqList = byId('chat-faqs');
  let state = null;
  let faqs = [];
  let connecting = null;
  let history = [];
  let pending = null;
  let faqPending = false;
  let generation = 0;

  function renderAccess() {
    const owner = Boolean(state?.owner?.authenticated);
    panel.classList.toggle('chat-panel--owner', owner);
    const ai = state?.chat?.mode === 'gemini';
    const label = document.createElement('span');
    label.textContent = owner ? ai ? 'Gemini' : 'Demo' : 'Sin IA';
    byId('chat-demo').replaceChildren(label, document.createTextNode(owner
      ? ai ? ' Asistente privado · Las FAQ son respuestas preparadas.' : ' Respuestas de ejemplo · Sin conexión a una IA.'
      : ' Respuestas preparadas para orientarte.'));
    byId('chat-access-label').textContent = owner ? 'Sesión del propietario' : 'Consultas públicas';
    ownerToggle.textContent = owner ? 'Cerrar sesión' : 'Acceso del propietario';
    form.hidden = !owner;
    input.disabled = !owner;
    send.disabled = !owner || Boolean(pending);
    input.placeholder = owner ? 'Escribe tu consulta privada…' : 'Chat privado del propietario';
    byId('chat-input-help').textContent = 'Enter para enviar · Mayús + Enter para otra línea';
    suggestions.forEach(button => { button.disabled = Boolean(pending) || faqPending; });
  }

  async function connect(refresh = false) {
    if (state && !refresh) return state;
    if (location.protocol === 'file:') throw new Error('Abre NeXus desde el servidor para consultar las preguntas frecuentes.');
    if (!connecting) connecting = (async () => {
      const responses = await Promise.all(['/api/health', '/api/faqs'].map(url => fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(5000) })));
      if (responses.some(response => !response.ok)) throw new Error('No se pudo conectar con el asistente. Intenta de nuevo.');
      const [health, data] = await Promise.all(responses.map(response => response.json()));
      if (!health.owner || !health.chat || !Array.isArray(data.faqs)) throw new Error('El asistente no está disponible.');
      const wasOwner = state?.owner?.authenticated;
      state = health;
      faqs = data.faqs.filter(faq => typeof faq.id === 'string' && typeof faq.question === 'string' && typeof faq.answer === 'string');
      if (wasOwner && !state.owner.authenticated) reset();
      renderAccess();
      return state;
    })().finally(() => { connecting = null; });
    return connecting;
  }

  function setOpen(open) {
    panel.hidden = !open;
    launcher.setAttribute('aria-expanded', String(open));
    launcher.setAttribute('aria-label', open ? 'Cerrar asistente NeXus' : 'Abrir asistente NeXus');
    if (open) {
      clearTimeout(greetingTimer);
      clearTimeout(greetingEndTimer);
      greeting.classList.remove('chat-greeting--visible');
      (state?.owner?.authenticated ? input : faqList.open ? suggestions[0] : messages).focus({ preventScroll: true });
      connect(true).catch(error => { status.textContent = error.message; });
    } else launcher.focus({ preventScroll: true });
  }
  launcher.addEventListener('click', () => setOpen(panel.hidden));
  byId('chat-close').addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) { event.preventDefault(); setOpen(false); }
  });

  function addMessage(role, text, mode) {
    const message = document.createElement('div');
    message.className = `chat-message chat-message--${role}`;
    const author = document.createElement('span');
    author.className = 'chat-author';
    author.textContent = role === 'user' ? 'Tú' : mode === 'faq' ? 'NeXus · Respuesta frecuente' : mode === 'gemini' ? 'NeXus · Gemini' : 'NeXus · Ejemplo';
    const body = document.createElement('p');
    body.textContent = text;
    message.append(author, body);
    messages.append(message);
    while (messages.children.length > 41) messages.firstElementChild.remove();
    if (role === 'assistant') {
      messages.scrollTop += message.getBoundingClientRect().top - messages.getBoundingClientRect().top - 20;
    } else messages.scrollTop = messages.scrollHeight;
  }
  function reset() {
    generation++;
    pending?.abort();
    pending = null;
    history = [];
    faqPending = false;
    input.value = '';
    status.textContent = '';
    messages.replaceChildren(welcome.cloneNode(true));
    if (state?.owner?.authenticated) {
      messages.querySelector('h3').textContent = 'Tu espacio de consulta';
      messages.querySelector('p').textContent = 'Cuéntanos qué pasó. Te ayudamos a entender las señales y los siguientes pasos.';
    }
    faqList.open = !state?.owner?.authenticated;
    renderAccess();
  }
  function answerFaq(faq) {
    faqList.open = false;
    addMessage('user', faq.question);
    addMessage('assistant', faq.answer, 'faq');
    messages.focus({ preventScroll: true });
    status.textContent = 'Respuesta preparada · No se utilizó IA.';
  }
  const normalize = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  suggestions.forEach(button => button.addEventListener('click', async () => {
    if (faqPending || pending) return;
    const version = generation;
    faqPending = true;
    renderAccess();
    try {
      await connect();
      if (version !== generation) return;
      const faq = faqs.find(item => item.id === button.dataset.faqId);
      if (!faq) throw new Error('Esta pregunta no está disponible. Intenta de nuevo.');
      answerFaq(faq);
    } catch (error) { if (version === generation) status.textContent = error.message; }
    finally { if (version === generation) { faqPending = false; renderAccess(); } }
  }));

  async function submitQuestion(value) {
    const question = value.trim().slice(0, 1200);
    if (!question || pending) return;
    if (!state?.owner?.authenticated) { status.textContent = 'El chat privado requiere acceso del propietario. Puedes consultar las preguntas frecuentes.'; return; }
    const faq = faqs.find(item => normalize(item.question) === normalize(question));
    if (faq) { answerFaq(faq); input.value = ''; return; }
    const controller = new AbortController();
    faqList.open = false;
    pending = controller;
    addMessage('user', question);
    input.value = '';
    status.textContent = 'Preparando respuesta…';
    renderAccess();
    try {
      const context = history.slice(-8);
      while (context.reduce((sum, item) => sum + item.content.length, question.length) > 16000) context.splice(0, 2);
      const conversation = [...context, { role: 'user', content: question }];
      const response = await fetch('/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]),
        body: JSON.stringify({ messages: conversation }),
      });
      const data = await response.json();
      if (pending !== controller) return;
      if (response.status === 401) {
        state.owner.authenticated = false;
        reset();
        status.textContent = 'La sesión terminó. Vuelve a iniciar sesión como propietario.';
        return;
      }
      if (!response.ok) throw new Error(data.error?.message || 'No se pudo obtener una respuesta.');
      if (typeof data.reply !== 'string' || !data.reply.trim() || !['demo', 'gemini', 'faq'].includes(data.mode)) throw new Error('Respuesta no válida del servidor.');
      addMessage('assistant', data.reply, data.mode);
      if (data.mode !== 'faq') history = [...conversation, { role: 'assistant', content: data.reply }].slice(-8);
      status.textContent = '';
    } catch (error) {
      if (pending !== controller) return;
      status.textContent = error.name === 'TimeoutError' ? 'La respuesta tardó demasiado. Intenta de nuevo.'
        : error instanceof TypeError ? 'No se pudo conectar con el servidor.' : error.message;
      if (!input.value && state?.owner?.authenticated) input.value = question;
    } finally {
      if (pending === controller) { pending = null; renderAccess(); }
    }
  }
  form.addEventListener('submit', event => { event.preventDefault(); submitQuestion(input.value); });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); submitQuestion(input.value); }
  });
  byId('chat-reset').addEventListener('click', () => { reset(); (state?.owner?.authenticated ? input : suggestions[0]).focus({ preventScroll: true }); });

  ownerToggle.addEventListener('click', async () => {
    if (state?.owner?.authenticated) {
      pending?.abort();
      ownerToggle.disabled = true;
      try {
        const response = await fetch('/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(5000) });
        if (!response.ok) throw new Error('No se pudo cerrar la sesión. Intenta de nuevo.');
        state.owner.authenticated = false;
        reset();
        status.textContent = 'Sesión cerrada. Las preguntas frecuentes siguen disponibles.';
        document.dispatchEvent(new Event('nexus:auth'));
      } catch (error) { status.textContent = error.message; }
      finally { ownerToggle.disabled = false; }
    } else {
      ownerForm.hidden = !ownerForm.hidden;
      ownerToggle.setAttribute('aria-expanded', String(!ownerForm.hidden));
      ownerStatus.textContent = '';
      if (!ownerForm.hidden) password.focus({ preventScroll: true });
    }
  });
  ownerForm.addEventListener('submit', async event => {
    event.preventDefault();
    const login = byId('chat-owner-login');
    if (login.disabled) return;
    login.disabled = true;
    ownerStatus.textContent = 'Verificando acceso…';
    const secret = password.value;
    password.value = '';
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: secret }), signal: AbortSignal.timeout(10000),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || 'No se pudo iniciar sesión.');
      await connect(true);
      ownerForm.hidden = true;
      ownerToggle.setAttribute('aria-expanded', 'false');
      ownerStatus.textContent = '';
      reset();
      if (!state.chat.ready) status.textContent = 'La sesión está activa. Falta configurar la conexión de IA en el servidor.';
      input.focus({ preventScroll: true });
      document.dispatchEvent(new Event('nexus:auth'));
    } catch (error) { ownerStatus.textContent = error instanceof TypeError ? 'No se pudo conectar con el servidor.' : error.message; }
    finally { login.disabled = false; }
  });
  renderAccess();
  document.addEventListener('nexus:auth', () => connect(true).catch(() => {}));
})();
