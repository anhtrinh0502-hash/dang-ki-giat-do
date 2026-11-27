const crypto = require('node:crypto');

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 ngày
const COOKIE_NAME = 'laundry_session';

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuffer = Buffer.from(keyHex, 'hex');
  const derivedBuffer = crypto.scryptSync(password, salt, 64);
  if (keyBuffer.length !== derivedBuffer.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
}

function hashSessionToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function createAuthService(store) {
  function registerUser({ username, password, displayName, room }) {
    const cleanUsername = typeof username === 'string' ? username.trim() : '';
    const cleanDisplayName = typeof displayName === 'string' ? displayName.trim() : '';
    const cleanRoom = typeof room === 'string' ? room.trim().slice(0, 30) : '';

    if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(cleanUsername)) {
      const err = new Error(
        'Tên tài khoản cần từ 3–24 ký tự, viết liền không dấu (chữ, số, dấu chấm, gạch dưới).'
      );
      err.statusCode = 400;
      throw err;
    }

    if (!cleanDisplayName || cleanDisplayName.length < 2 || cleanDisplayName.length > 40) {
      const err = new Error('Vui lòng nhập tên hiển thị (từ 2–40 ký tự, ví dụ: Minh).');
      err.statusCode = 400;
      throw err;
    }

    if (typeof password !== 'string' || password.length < 6) {
      const err = new Error('Mật khẩu cần tối thiểu 6 ký tự.');
      err.statusCode = 400;
      throw err;
    }

    const existing = store.statements.findUserByUsername.get(cleanUsername);
    if (existing) {
      const err = new Error('Tên tài khoản này đã có người sử dụng. Vui lòng chọn tên khác.');
      err.statusCode = 409;
      throw err;
    }

    const passwordHash = hashPassword(password);
    const avatarColor = store.pickAvatarColor(cleanUsername.toLowerCase());
    const nowIso = new Date().toISOString();

    const info = store.statements.insertUser.run(
      cleanUsername,
      cleanDisplayName,
      cleanRoom,
      passwordHash,
      avatarColor,
      nowIso
    );

    const userId = Number(info.lastInsertRowid);
    return store.statements.findUserById.get(userId);
  }

  function loginUser({ username, password }) {
    const cleanUsername = typeof username === 'string' ? username.trim() : '';
    if (!cleanUsername || typeof password !== 'string') {
      const err = new Error('Vui lòng nhập đầy đủ tên tài khoản và mật khẩu.');
      err.statusCode = 400;
      throw err;
    }

    const user = store.statements.findUserByUsername.get(cleanUsername);
    if (!user || !verifyPassword(password, user.password_hash)) {
      const err = new Error('Sai tên tài khoản hoặc mật khẩu.');
      err.statusCode = 401;
      throw err;
    }

    return {
      id: user.id,
      username: user.username,
      display_name: user.display_name,
      room: user.room,
      avatar_color: user.avatar_color,
    };
  }

  function createSession(userId) {
    store.statements.deleteExpiredSessions.run(Date.now());
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashSessionToken(rawToken);
    const expiresAt = Date.now() + SESSION_TTL_MS;
    store.statements.insertSession.run(tokenHash, userId, expiresAt, new Date().toISOString());
    return { rawToken, expiresAt };
  }

  function getUserFromRequest(req) {
    const cookies = parseCookies(req.headers.cookie);
    let token = cookies[COOKIE_NAME];

    if (!token && req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.slice(7).trim();
    }
    if (!token) return null;

    const tokenHash = hashSessionToken(token);
    const row = store.statements.findSessionUser.get(tokenHash);
    if (!row) return null;

    if (row.expires_at <= Date.now()) {
      store.statements.deleteSession.run(tokenHash);
      return null;
    }

    return {
      id: row.id,
      username: row.username,
      display_name: row.display_name,
      room: row.room,
      avatar_color: row.avatar_color,
      tokenHash,
    };
  }

  function destroySessionFromRequest(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[COOKIE_NAME];
    if (token) {
      store.statements.deleteSession.run(hashSessionToken(token));
    }
  }

  function makeSessionCookie(rawToken) {
    const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
    return `${COOKIE_NAME}=${encodeURIComponent(rawToken)}; HttpOnly; Path=/; Max-Age=${maxAgeSec}; SameSite=Lax`;
  }

  function makeLogoutCookie() {
    return `${COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`;
  }

  return {
    registerUser,
    loginUser,
    createSession,
    getUserFromRequest,
    destroySessionFromRequest,
    makeSessionCookie,
    makeLogoutCookie,
  };
}

module.exports = { createAuthService };
