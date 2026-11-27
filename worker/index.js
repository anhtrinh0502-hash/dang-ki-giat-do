import { STATIC_ASSETS } from './assets.js';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Ho_Chi_Minh (UTC+7)
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 ngày
const COOKIE_NAME = 'laundry_session';
const PBKDF2_ITERATIONS = 100000;

const DAY_LABELS = [
  'Thứ Hai',
  'Thứ Ba',
  'Thứ Tư',
  'Thứ Năm',
  'Thứ Sáu',
  'Thứ Bảy',
  'Chủ Nhật',
];
const SHORT_DAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const AVATAR_COLORS = [
  '#2563eb',
  '#0891b2',
  '#059669',
  '#7c3aed',
  '#db2777',
  '#ea580c',
  '#ca8a04',
  '#4f46e5',
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatYMD(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function addDaysUTC(year, month, day, deltaDays) {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

function getWeekInfo(now = new Date()) {
  const shifted = new Date(now.getTime() + VN_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const dayOfWeek = shifted.getUTCDay();
  const currentMinutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();

  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = addDaysUTC(year, month, day, mondayOffset);
  const sunday = addDaysUTC(monday.year, monday.month, monday.day, 6);
  const nextMonday = addDaysUTC(monday.year, monday.month, monday.day, 7);

  const nextResetUtcMs =
    Date.UTC(nextMonday.year, nextMonday.month - 1, nextMonday.day, 0, 0, 0) - VN_OFFSET_MS;
  const todayYMD = formatYMD(year, month, day);

  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = addDaysUTC(monday.year, monday.month, monday.day, i);
    const dateStr = formatYMD(d.year, d.month, d.day);
    days.push({
      index: i,
      date: dateStr,
      shortDate: `${pad2(d.day)}/${pad2(d.month)}`,
      label: DAY_LABELS[i],
      shortLabel: SHORT_DAY_LABELS[i],
      isToday: dateStr === todayYMD,
      isPast: dateStr < todayYMD,
    });
  }

  return {
    weekStart: formatYMD(monday.year, monday.month, monday.day),
    weekEnd: formatYMD(sunday.year, sunday.month, sunday.day),
    weekLabel: `${pad2(monday.day)}/${pad2(monday.month)}/${monday.year} – ${pad2(sunday.day)}/${pad2(sunday.month)}/${sunday.year}`,
    today: todayYMD,
    currentMinutes,
    nextResetAt: new Date(nextResetUtcMs).toISOString(),
    msUntilReset: Math.max(0, nextResetUtcMs - now.getTime()),
    days,
  };
}

function parseTimeToMinutes(timeStr, { allowEndOfDay = false } = {}) {
  if (typeof timeStr !== 'string') return null;
  const trimmed = timeStr.trim();
  if (allowEndOfDay && trimmed === '24:00') return 1440;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function minutesToTimeString(minutes) {
  if (minutes === 1440) return '24:00';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex) {
  if (hex.length % 2 !== 0) return new Uint8Array(0);
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2:${PBKDF2_ITERATIONS}:${bytesToHex(salt)}:${bytesToHex(new Uint8Array(bits))}`;
}

async function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.startsWith('pbkdf2:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 4) return false;
  const iterations = Number(parts[1]);
  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  if (!iterations || salt.length === 0 || expected.length === 0) return false;

  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    expected.length * 8
  );
  return constantTimeEqual(new Uint8Array(bits), expected);
}

async function sha256Hex(input) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return bytesToHex(new Uint8Array(digest));
}

function randomTokenHex(byteLen = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLen));
  return bytesToHex(bytes);
}

function pickAvatarColor(username) {
  let hash = 0;
  for (let i = 0; i < username.length; i++) {
    hash = (hash * 31 + username.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    cookies[k] = decodeURIComponent(v);
  }
  return cookies;
}

function makeSessionCookie(rawToken, isSecure) {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const secureFlag = isSecure ? '; Secure' : '';
  return `${COOKIE_NAME}=${encodeURIComponent(rawToken)}; HttpOnly; Path=/; Max-Age=${maxAgeSec}; SameSite=Lax${secureFlag}`;
}

function makeLogoutCookie(isSecure) {
  const secureFlag = isSecure ? '; Secure' : '';
  return `${COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax${secureFlag}`;
}

function jsonResponse(status, data, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

async function readJsonBody(request) {
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > 64 * 1024) {
    throw httpError(413, 'Dữ liệu gửi lên quá lớn.');
  }
  const text = await request.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch (_) {
    throw httpError(400, 'Dữ liệu JSON không hợp lệ.');
  }
}

/**
 * Tự động xóa sạch lịch của các tuần cũ ngay khi bước sang tuần mới (Thứ Hai 00:00 giờ VN).
 */
async function ensureCurrentWeek(db, now = new Date()) {
  const week = getWeekInfo(now);
  const saved = await db
    .prepare('SELECT value FROM app_state WHERE key = ?')
    .bind('current_week_start')
    .first();

  let resetPerformed = false;
  if (!saved || saved.value !== week.weekStart) {
    await db.batch([
      db.prepare('DELETE FROM bookings WHERE week_start != ?').bind(week.weekStart),
      db
        .prepare(
          `INSERT INTO app_state (key, value) VALUES ('current_week_start', ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`
        )
        .bind(week.weekStart),
      db
        .prepare(
          `INSERT INTO app_state (key, value) VALUES ('last_reset_at', ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`
        )
        .bind(now.toISOString()),
    ]);
    resetPerformed = true;
  }

  return { week, resetPerformed };
}

async function getSchedulePayload(db, now = new Date()) {
  const { week, resetPerformed } = await ensureCurrentWeek(db, now);
  const { results } = await db
    .prepare(
      `SELECT
        b.id,
        b.user_id,
        b.week_start,
        b.day_date,
        b.start_minutes,
        b.end_minutes,
        b.start_time,
        b.end_time,
        b.note,
        b.created_at,
        b.updated_at,
        u.username,
        u.display_name,
        u.room,
        u.avatar_color
      FROM bookings b
      JOIN users u ON u.id = b.user_id
      WHERE b.week_start = ?
      ORDER BY b.day_date ASC, b.start_minutes ASC`
    )
    .bind(week.weekStart)
    .all();

  const lastResetRow = await db
    .prepare('SELECT value FROM app_state WHERE key = ?')
    .bind('last_reset_at')
    .first();

  return {
    week,
    resetPerformed,
    lastResetAt: lastResetRow ? lastResetRow.value : null,
    bookings: results || [],
  };
}

function validateBookingPayload({ dayDate, startTime, endTime, note }, week) {
  const validDates = new Set(week.days.map((d) => d.date));
  if (!dayDate || !validDates.has(dayDate)) {
    throw httpError(400, 'Ngày đăng ký phải nằm trong tuần hiện tại (Thứ Hai đến Chủ Nhật).');
  }

  const startMinutes = parseTimeToMinutes(startTime, { allowEndOfDay: false });
  const endMinutes = parseTimeToMinutes(endTime, { allowEndOfDay: true });

  if (startMinutes === null || endMinutes === null) {
    throw httpError(400, 'Định dạng giờ không hợp lệ (ví dụ hợp lệ: 07:30, 19:00).');
  }
  if (startMinutes >= endMinutes) {
    throw httpError(400, 'Giờ kết thúc phải lớn hơn giờ bắt đầu.');
  }

  const duration = endMinutes - startMinutes;
  if (duration < 15) {
    throw httpError(400, 'Mỗi lượt giặt cần tối thiểu 15 phút.');
  }
  if (duration > 240) {
    throw httpError(400, 'Mỗi lượt đăng ký tối đa 4 tiếng để nhường máy cho người khác.');
  }

  const cleanNote = typeof note === 'string' ? note.trim().slice(0, 120) : '';
  return {
    dayDate,
    startMinutes,
    endMinutes,
    startTime: minutesToTimeString(startMinutes),
    endTime: minutesToTimeString(endMinutes),
    note: cleanNote,
  };
}

function formatConflictMessage(conflict) {
  if (!conflict) {
    return 'Khung giờ này vừa có người khác đăng ký. Vui lòng chọn khung giờ khác!';
  }
  const ownerLabel = conflict.room
    ? `${conflict.display_name} (${conflict.room})`
    : conflict.display_name;
  return `Khung giờ này bị trùng với lịch của ${ownerLabel} (${conflict.start_time} – ${conflict.end_time}). Vui lòng chọn giờ khác!`;
}

async function findConflictingBooking(db, weekStart, dayDate, startMinutes, endMinutes, excludeId) {
  if (excludeId) {
    return db
      .prepare(
        `SELECT b.id, b.start_time, b.end_time, u.display_name, u.room
         FROM bookings b
         JOIN users u ON u.id = b.user_id
         WHERE b.week_start = ?
           AND b.day_date = ?
           AND b.start_minutes < ?
           AND b.end_minutes > ?
           AND b.id != ?
         ORDER BY b.start_minutes ASC
         LIMIT 1`
      )
      .bind(weekStart, dayDate, endMinutes, startMinutes, excludeId)
      .first();
  }
  return db
    .prepare(
      `SELECT b.id, b.start_time, b.end_time, u.display_name, u.room
       FROM bookings b
       JOIN users u ON u.id = b.user_id
       WHERE b.week_start = ?
         AND b.day_date = ?
         AND b.start_minutes < ?
         AND b.end_minutes > ?
       ORDER BY b.start_minutes ASC
       LIMIT 1`
    )
    .bind(weekStart, dayDate, endMinutes, startMinutes)
    .first();
}

async function getAuthenticatedUser(request, db) {
  const cookies = parseCookies(request.headers.get('cookie'));
  let token = cookies[COOKIE_NAME];
  const authHeader = request.headers.get('authorization');
  if (!token && authHeader?.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  }
  if (!token) return null;

  const tokenHash = await sha256Hex(token);
  const row = await db
    .prepare(
      `SELECT u.id, u.username, u.display_name, u.room, u.avatar_color, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .bind(tokenHash)
    .first();

  if (!row) return null;
  if (row.expires_at <= Date.now()) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }

  return {
    id: row.id,
    username: row.username,
    display_name: row.display_name,
    room: row.room,
    avatar_color: row.avatar_color,
  };
}

function serveStaticAsset(pathname) {
  const key = pathname === '/' ? '/index.html' : pathname;
  const asset = STATIC_ASSETS[key] || STATIC_ASSETS['/index.html'];
  return new Response(asset.body, {
    status: 200,
    headers: {
      'Content-Type': asset.contentType,
      'Cache-Control': key.endsWith('.html') || pathname === '/' ? 'no-cache' : 'public, max-age=300',
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const method = request.method.toUpperCase();
    const isSecure = url.protocol === 'https:';

    try {
      if (!pathname.startsWith('/api/')) {
        if (env.ASSETS) {
          return env.ASSETS.fetch(request);
        }
        return serveStaticAsset(pathname);
      }

      if (pathname === '/api/health' && method === 'GET') {
        const { week } = await ensureCurrentWeek(env.DB);
        return jsonResponse(200, { ok: true, weekStart: week.weekStart });
      }

      // Đăng ký tài khoản mới
      if (pathname === '/api/auth/register' && method === 'POST') {
        const body = await readJsonBody(request);
        const cleanUsername = typeof body.username === 'string' ? body.username.trim() : '';
        const cleanDisplayName =
          typeof body.displayName === 'string' ? body.displayName.trim() : '';
        const cleanRoom = typeof body.room === 'string' ? body.room.trim().slice(0, 30) : '';
        const password = body.password;

        if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(cleanUsername)) {
          throw httpError(
            400,
            'Tên tài khoản cần từ 3–24 ký tự, viết liền không dấu (chữ, số, dấu chấm, gạch dưới).'
          );
        }
        if (!cleanDisplayName || cleanDisplayName.length < 2 || cleanDisplayName.length > 40) {
          throw httpError(400, 'Vui lòng nhập tên hiển thị (từ 2–40 ký tự, ví dụ: Minh).');
        }
        if (typeof password !== 'string' || password.length < 6) {
          throw httpError(400, 'Mật khẩu cần tối thiểu 6 ký tự.');
        }

        const existing = await env.DB.prepare('SELECT id FROM users WHERE username = ?')
          .bind(cleanUsername)
          .first();
        if (existing) {
          throw httpError(409, 'Tên tài khoản này đã có người sử dụng. Vui lòng chọn tên khác.');
        }

        const passwordHash = await hashPassword(password);
        const avatarColor = pickAvatarColor(cleanUsername.toLowerCase());
        const nowIso = new Date().toISOString();

        const insertRes = await env.DB.prepare(
          `INSERT INTO users (username, display_name, room, password_hash, avatar_color, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
          .bind(cleanUsername, cleanDisplayName, cleanRoom, passwordHash, avatarColor, nowIso)
          .run();

        const userId = Number(insertRes.meta.last_row_id);
        const rawToken = randomTokenHex(32);
        const tokenHash = await sha256Hex(rawToken);
        await env.DB.prepare(
          'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
        )
          .bind(tokenHash, userId, Date.now() + SESSION_TTL_MS, nowIso)
          .run();

        const user = {
          id: userId,
          username: cleanUsername,
          display_name: cleanDisplayName,
          room: cleanRoom,
          avatar_color: avatarColor,
        };
        return jsonResponse(
          201,
          { user },
          { 'Set-Cookie': makeSessionCookie(rawToken, isSecure) }
        );
      }

      // Đăng nhập
      if (pathname === '/api/auth/login' && method === 'POST') {
        const body = await readJsonBody(request);
        const cleanUsername = typeof body.username === 'string' ? body.username.trim() : '';
        const password = body.password;

        if (!cleanUsername || typeof password !== 'string') {
          throw httpError(400, 'Vui lòng nhập đầy đủ tên tài khoản và mật khẩu.');
        }

        const row = await env.DB.prepare('SELECT * FROM users WHERE username = ?')
          .bind(cleanUsername)
          .first();

        if (!row || !(await verifyPassword(password, row.password_hash))) {
          throw httpError(401, 'Sai tên tài khoản hoặc mật khẩu.');
        }

        const rawToken = randomTokenHex(32);
        const tokenHash = await sha256Hex(rawToken);
        const now = Date.now();
        ctx.waitUntil(
          env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now).run()
        );
        await env.DB.prepare(
          'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
        )
          .bind(tokenHash, row.id, now + SESSION_TTL_MS, new Date(now).toISOString())
          .run();

        const user = {
          id: row.id,
          username: row.username,
          display_name: row.display_name,
          room: row.room,
          avatar_color: row.avatar_color,
        };
        return jsonResponse(
          200,
          { user },
          { 'Set-Cookie': makeSessionCookie(rawToken, isSecure) }
        );
      }

      // Đăng xuất
      if (pathname === '/api/auth/logout' && method === 'POST') {
        const cookies = parseCookies(request.headers.get('cookie'));
        const token = cookies[COOKIE_NAME];
        if (token) {
          const tokenHash = await sha256Hex(token);
          await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
        }
        return jsonResponse(200, { ok: true }, { 'Set-Cookie': makeLogoutCookie(isSecure) });
      }

      // Phiên đăng nhập hiện tại
      if (pathname === '/api/auth/me' && method === 'GET') {
        const user = await getAuthenticatedUser(request, env.DB);
        if (!user) {
          return jsonResponse(401, { user: null });
        }
        return jsonResponse(200, { user });
      }

      // Các API lịch giặt yêu cầu đăng nhập
      const user = await getAuthenticatedUser(request, env.DB);
      if (!user) {
        return jsonResponse(401, { error: 'Vui lòng đăng nhập để tiếp tục.' });
      }

      if (pathname === '/api/schedule' && method === 'GET') {
        const schedule = await getSchedulePayload(env.DB);
        return jsonResponse(200, schedule);
      }

      if (pathname === '/api/bookings' && method === 'POST') {
        const now = new Date();
        const { week } = await ensureCurrentWeek(env.DB, now);
        const body = await readJsonBody(request);
        const parsed = validateBookingPayload(body, week);

        // Chèn nguyên tử (atomic conditional insert) để chống đặt trùng tuyệt đối
        const nowIso = now.toISOString();
        const insertRes = await env.DB.prepare(
          `INSERT INTO bookings (
            user_id, week_start, day_date, start_minutes, end_minutes, start_time, end_time, note, created_at, updated_at
          )
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
          WHERE NOT EXISTS (
            SELECT 1 FROM bookings
            WHERE week_start = ?
              AND day_date = ?
              AND start_minutes < ?
              AND end_minutes > ?
          )`
        )
          .bind(
            user.id,
            week.weekStart,
            parsed.dayDate,
            parsed.startMinutes,
            parsed.endMinutes,
            parsed.startTime,
            parsed.endTime,
            parsed.note,
            nowIso,
            nowIso,
            week.weekStart,
            parsed.dayDate,
            parsed.endMinutes,
            parsed.startMinutes
          )
          .run();

        if (!insertRes.meta.changes) {
          const conflict = await findConflictingBooking(
            env.DB,
            week.weekStart,
            parsed.dayDate,
            parsed.startMinutes,
            parsed.endMinutes,
            null
          );
          throw httpError(409, formatConflictMessage(conflict));
        }

        const bookingId = Number(insertRes.meta.last_row_id);
        const schedule = await getSchedulePayload(env.DB, now);
        return jsonResponse(201, { bookingId, ...schedule });
      }

      const bookingMatch = /^\/api\/bookings\/(\d+)$/.exec(pathname);
      if (bookingMatch) {
        const bookingId = Number(bookingMatch[1]);
        const now = new Date();
        const { week } = await ensureCurrentWeek(env.DB, now);

        const existing = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?')
          .bind(bookingId)
          .first();

        if (!existing || existing.week_start !== week.weekStart) {
          throw httpError(404, 'Không tìm thấy lịch giặt này trong tuần hiện tại.');
        }
        if (existing.user_id !== user.id) {
          throw httpError(403, 'Bạn chỉ có thể chỉnh sửa hoặc xóa lịch giặt do chính bạn đăng ký.');
        }

        if (method === 'PUT') {
          const body = await readJsonBody(request);
          const parsed = validateBookingPayload(body, week);

          const updateRes = await env.DB.prepare(
            `UPDATE bookings
             SET day_date = ?,
                 start_minutes = ?,
                 end_minutes = ?,
                 start_time = ?,
                 end_time = ?,
                 note = ?,
                 updated_at = ?
             WHERE id = ?
               AND user_id = ?
               AND NOT EXISTS (
                 SELECT 1 FROM bookings
                 WHERE week_start = ?
                   AND day_date = ?
                   AND start_minutes < ?
                   AND end_minutes > ?
                   AND id != ?
               )`
          )
            .bind(
              parsed.dayDate,
              parsed.startMinutes,
              parsed.endMinutes,
              parsed.startTime,
              parsed.endTime,
              parsed.note,
              now.toISOString(),
              bookingId,
              user.id,
              week.weekStart,
              parsed.dayDate,
              parsed.endMinutes,
              parsed.startMinutes,
              bookingId
            )
            .run();

          if (!updateRes.meta.changes) {
            const conflict = await findConflictingBooking(
              env.DB,
              week.weekStart,
              parsed.dayDate,
              parsed.startMinutes,
              parsed.endMinutes,
              bookingId
            );
            throw httpError(409, formatConflictMessage(conflict));
          }

          const schedule = await getSchedulePayload(env.DB, now);
          return jsonResponse(200, { bookingId, ...schedule });
        }

        if (method === 'DELETE') {
          await env.DB.prepare('DELETE FROM bookings WHERE id = ? AND user_id = ?')
            .bind(bookingId, user.id)
            .run();
          const schedule = await getSchedulePayload(env.DB, now);
          return jsonResponse(200, { ok: true, ...schedule });
        }
      }

      return jsonResponse(404, { error: 'API không tồn tại.' });
    } catch (err) {
      const status = err.statusCode || 500;
      if (status >= 500) {
        console.error(
          JSON.stringify({
            message: 'worker_request_failed',
            method,
            path: pathname,
            error: err instanceof Error ? err.message : String(err),
          })
        );
      }
      return jsonResponse(status, {
        error: err.message || 'Đã xảy ra lỗi hệ thống.',
      });
    }
  },

  // Cron Trigger chạy tự động vào 00:00 Thứ Hai giờ Việt Nam (17:00 Chủ Nhật UTC)
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      (async () => {
        const { week, resetPerformed } = await ensureCurrentWeek(
          env.DB,
          new Date(controller.scheduledTime || Date.now())
        );
        console.log(
          JSON.stringify({
            message: 'weekly_cron_check',
            weekStart: week.weekStart,
            resetPerformed,
          })
        );
      })()
    );
  },
};
