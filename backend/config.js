export function loadConfig(env = process.env) {
  const mode = env.CHAT_MODE || 'demo';
  if (!['demo', 'gemini'].includes(mode)) throw new Error('CHAT_MODE debe ser demo o gemini.');
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT debe estar entre 1 y 65535.');
  const ownerPassword = env.OWNER_PASSWORD || '';
  if (ownerPassword && (ownerPassword.length < 16 || ownerPassword.length > 128)) throw new Error('OWNER_PASSWORD debe tener entre 16 y 128 caracteres.');
  let publicOrigin = '';
  if (env.PUBLIC_ORIGIN) {
    const url = new URL(env.PUBLIC_ORIGIN);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('PUBLIC_ORIGIN debe ser el origen HTTPS de tu sitio, sin rutas.');
    publicOrigin = url.origin;
  }
  if (env.NODE_ENV === 'production' && !publicOrigin) throw new Error('Configura PUBLIC_ORIGIN con tu dominio HTTPS para publicar el sitio.');
  const geminiModel = (env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite').replace(/^models\//, '');
  if (!/^[a-zA-Z0-9._-]+$/.test(geminiModel)) throw new Error('GEMINI_MODEL debe ser un identificador de modelo válido.');
  return {
    host: env.HOST || '127.0.0.1', port, mode,
    ownerPassword, publicOrigin,
    databasePath: env.DATABASE_PATH?.trim() || 'data/nexus.sqlite',
    geminiApiKey: env.GEMINI_API_KEY?.trim() || '',
    geminiModel,
    timeoutMs: 30000,
    rateLimit: 20,
    rateWindowMs: 60000,
  };
}
