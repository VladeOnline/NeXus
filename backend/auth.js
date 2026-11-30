import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { AppError } from './ai-common.js';

const derive = promisify(scrypt);
export function createOwnerAuth(config) {
  const sessions = new Map();
  const salt = randomBytes(16);
  const expected = config.ownerPassword ? scryptSync(config.ownerPassword, salt, 32) : null;
  const secure = config.publicOrigin?.startsWith('https:');
  const cookieName = secure ? '__Host-nexus_owner' : 'nexus_owner';
  const lifetime = config.sessionMs || 2 * 60 * 60 * 1000;
  function cookie(token, maxAge) {
    return `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  }
  function token(req) {
    const match = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(cookieName + '='));
    const value = match?.slice(cookieName.length + 1) || '';
    return /^[a-f0-9]{64}$/.test(value) ? value : '';
  }
  function prune() {
    for (const [key, expiry] of sessions) if (expiry <= Date.now()) sessions.delete(key);
  }
  return {
    authenticated(req) {
      prune();
      return sessions.has(token(req));
    },
    require(req) {
      if (!this.authenticated(req)) throw new AppError(401, 'OWNER_REQUIRED', 'Inicia sesión como propietario para usar el chat privado.');
    },
    async login(password, res) {
      if (!expected) throw new AppError(503, 'OWNER_NOT_CONFIGURED', 'El acceso del propietario no está configurado.');
      if (typeof password !== 'string' || password.length > 128) throw new AppError(401, 'INVALID_LOGIN', 'Contraseña incorrecta.');
      const candidate = await derive(password, salt, 32);
      if (!timingSafeEqual(expected, candidate)) throw new AppError(401, 'INVALID_LOGIN', 'Contraseña incorrecta.');
      prune();
      while (sessions.size >= 5) sessions.delete(sessions.keys().next().value);
      const value = randomBytes(32).toString('hex');
      sessions.set(value, Date.now() + lifetime);
      res.setHeader('Set-Cookie', cookie(value, Math.ceil(lifetime / 1000)));
    },
    logout(req, res) {
      sessions.delete(token(req));
      res.setHeader('Set-Cookie', cookie('', 0));
    },
  };
}
