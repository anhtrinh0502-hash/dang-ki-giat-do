const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { getWeekInfo, parseTimeToMinutes, minutesToTimeString } = require('./week');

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

function createDatabase(customDbPath) {
  const dbPath =
    customDbPath ||
    process.env.DB_PATH ||
    path.join(__dirname, '..', 'data', 'laundry.db');

  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      room TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      avatar_color TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      week_start TEXT NOT NULL,
      day_date TEXT NOT NULL,
      start_minutes INTEGER NOT NULL,
      end_minutes INTEGER NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CHECK (start_minutes >= 0 AND end_minutes <= 1440 AND start_minutes < end_minutes)
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_week_day
      ON bookings(week_start, day_date, start_minutes, end_minutes);

    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const statements = {
    getState: db.prepare('SELECT value FROM app_state WHERE key = ?'),
    setState: db.prepare(`
      INSERT INTO app_state (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `),
    deleteOldWeekBookings: db.prepare('DELETE FROM bookings WHERE week_start != ?'),
    deleteExpiredSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    findUserByUsername: db.prepare('SELECT * FROM users WHERE username = ?'),
    findUserById: db.prepare(
      'SELECT id, username, display_name, room, avatar_color, created_at FROM users WHERE id = ?'
    ),
    insertUser: db.prepare(`
      INSERT INTO users (username, display_name, room, password_hash, avatar_color, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `),
    insertSession: db.prepare(`
      INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
      VALUES (?, ?, ?, ?)
    `),
    findSessionUser: db.prepare(`
      SELECT u.id, u.username, u.display_name, u.room, u.avatar_color, s.expires_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    listWeekBookings: db.prepare(`
      SELECT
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
      ORDER BY b.day_date ASC, b.start_minutes ASC
    `),
    findBookingById: db.prepare('SELECT * FROM bookings WHERE id = ?'),
    findConflict: db.prepare(`
      SELECT
        b.id,
        b.start_time,
        b.end_time,
        b.user_id,
        u.display_name,
        u.room
      FROM bookings b
      JOIN users u ON u.id = b.user_id
      WHERE b.week_start = ?
        AND b.day_date = ?
        AND b.start_minutes < ?
        AND b.end_minutes > ?
        AND (? IS NULL OR b.id != ?)
      ORDER BY b.start_minutes ASC
      LIMIT 1
    `),
    insertBooking: db.prepare(`
      INSERT INTO bookings (
        user_id, week_start, day_date, start_minutes, end_minutes, start_time, end_time, note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    updateBooking: db.prepare(`
      UPDATE bookings
      SET day_date = ?,
          start_minutes = ?,
          end_minutes = ?,
          start_time = ?,
          end_time = ?,
          note = ?,
          updated_at = ?
      WHERE id = ? AND user_id = ?
    `),
    deleteBooking: db.prepare('DELETE FROM bookings WHERE id = ? AND user_id = ?'),
  };

  function withTransaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch (_) {}
      throw err;
    }
  }

  /**
   * Kiểm tra tuần hiện tại; nếu bước sang tuần mới (Thứ Hai 00:00 giờ VN),
   * tự động xóa toàn bộ lịch cũ để mọi người đăng ký lại từ đầu.
   */
  function ensureCurrentWeek(now = new Date()) {
    const week = getWeekInfo(now);
    const saved = statements.getState.get('current_week_start');
    let resetPerformed = false;

    if (!saved || saved.value !== week.weekStart) {
      withTransaction(() => {
        statements.deleteOldWeekBookings.run(week.weekStart);
        statements.setState.run('current_week_start', week.weekStart);
        statements.setState.run('last_reset_at', now.toISOString());
      });
      resetPerformed = true;
    }

    return { week, resetPerformed };
  }

  function pickAvatarColor(username) {
    let hash = 0;
    for (let i = 0; i < username.length; i++) {
      hash = (hash * 31 + username.charCodeAt(i)) >>> 0;
    }
    return AVATAR_COLORS[hash % AVATAR_COLORS.length];
  }

  function validateBookingPayload({ dayDate, startTime, endTime, note }, week) {
    const validDates = new Set(week.days.map((d) => d.date));
    if (!dayDate || !validDates.has(dayDate)) {
      const err = new Error('Ngày đăng ký phải nằm trong tuần hiện tại (Thứ Hai đến Chủ Nhật).');
      err.statusCode = 400;
      throw err;
    }

    const startMinutes = parseTimeToMinutes(startTime, { allowEndOfDay: false });
    const endMinutes = parseTimeToMinutes(endTime, { allowEndOfDay: true });

    if (startMinutes === null || endMinutes === null) {
      const err = new Error('Định dạng giờ không hợp lệ (ví dụ hợp lệ: 07:30, 19:00).');
      err.statusCode = 400;
      throw err;
    }

    if (startMinutes >= endMinutes) {
      const err = new Error('Giờ kết thúc phải lớn hơn giờ bắt đầu.');
      err.statusCode = 400;
      throw err;
    }

    const duration = endMinutes - startMinutes;
    if (duration < 15) {
      const err = new Error('Mỗi lượt giặt cần tối thiểu 15 phút.');
      err.statusCode = 400;
      throw err;
    }

    if (duration > 240) {
      const err = new Error('Mỗi lượt đăng ký tối đa 4 tiếng để nhường máy cho người khác.');
      err.statusCode = 400;
      throw err;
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
    const ownerLabel = conflict.room
      ? `${conflict.display_name} (${conflict.room})`
      : conflict.display_name;
    return `Khung giờ này bị trùng với lịch của ${ownerLabel} (${conflict.start_time} – ${conflict.end_time}). Vui lòng chọn giờ khác!`;
  }

  function createBooking(userId, payload, now = new Date()) {
    const { week } = ensureCurrentWeek(now);
    const parsed = validateBookingPayload(payload, week);

    return withTransaction(() => {
      const conflict = statements.findConflict.get(
        week.weekStart,
        parsed.dayDate,
        parsed.endMinutes,
        parsed.startMinutes,
        null,
        null
      );

      if (conflict) {
        const err = new Error(formatConflictMessage(conflict));
        err.statusCode = 409;
        err.conflict = conflict;
        throw err;
      }

      const iso = now.toISOString();
      const info = statements.insertBooking.run(
        userId,
        week.weekStart,
        parsed.dayDate,
        parsed.startMinutes,
        parsed.endMinutes,
        parsed.startTime,
        parsed.endTime,
        parsed.note,
        iso,
        iso
      );

      return Number(info.lastInsertRowid);
    });
  }

  function updateBooking(userId, bookingId, payload, now = new Date()) {
    const { week } = ensureCurrentWeek(now);
    const parsed = validateBookingPayload(payload, week);

    return withTransaction(() => {
      const existing = statements.findBookingById.get(bookingId);
      if (!existing || existing.week_start !== week.weekStart) {
        const err = new Error('Không tìm thấy lịch giặt này trong tuần hiện tại.');
        err.statusCode = 404;
        throw err;
      }

      if (existing.user_id !== userId) {
        const err = new Error('Bạn chỉ có thể chỉnh sửa lịch giặt do chính bạn đăng ký.');
        err.statusCode = 403;
        throw err;
      }

      const conflict = statements.findConflict.get(
        week.weekStart,
        parsed.dayDate,
        parsed.endMinutes,
        parsed.startMinutes,
        bookingId,
        bookingId
      );

      if (conflict) {
        const err = new Error(formatConflictMessage(conflict));
        err.statusCode = 409;
        err.conflict = conflict;
        throw err;
      }

      statements.updateBooking.run(
        parsed.dayDate,
        parsed.startMinutes,
        parsed.endMinutes,
        parsed.startTime,
        parsed.endTime,
        parsed.note,
        now.toISOString(),
        bookingId,
        userId
      );

      return bookingId;
    });
  }

  function deleteBooking(userId, bookingId, now = new Date()) {
    const { week } = ensureCurrentWeek(now);
    return withTransaction(() => {
      const existing = statements.findBookingById.get(bookingId);
      if (!existing || existing.week_start !== week.weekStart) {
        const err = new Error('Không tìm thấy lịch giặt này.');
        err.statusCode = 404;
        throw err;
      }
      if (existing.user_id !== userId) {
        const err = new Error('Bạn chỉ có thể xóa lịch giặt do chính bạn đăng ký.');
        err.statusCode = 403;
        throw err;
      }
      statements.deleteBooking.run(bookingId, userId);
      return true;
    });
  }

  function getWeekSchedule(now = new Date()) {
    const { week, resetPerformed } = ensureCurrentWeek(now);
    const bookings = statements.listWeekBookings.all(week.weekStart);
    const lastResetRow = statements.getState.get('last_reset_at');
    return {
      week,
      resetPerformed,
      lastResetAt: lastResetRow ? lastResetRow.value : null,
      bookings,
    };
  }

  // Khởi chạy kiểm tra tuần ngay khi mở DB
  ensureCurrentWeek();

  return {
    db,
    statements,
    ensureCurrentWeek,
    pickAvatarColor,
    createBooking,
    updateBooking,
    deleteBooking,
    getWeekSchedule,
    close: () => db.close(),
  };
}

module.exports = { createDatabase };
