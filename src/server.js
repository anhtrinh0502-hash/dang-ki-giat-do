const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createDatabase } = require('./db');
const { createAuthService } = require('./auth');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error('Dữ liệu gửi lên quá lớn.');
        err.statusCode = 413;
        req.destroy();
        reject(err);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(raw));
      } catch (_) {
        const err = new Error('Dữ liệu JSON không hợp lệ.');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', reject);
  });
}

function createAppServer({ dbPath, nowFn = () => new Date() } = {}) {
  const store = createDatabase(dbPath);
  const auth = createAuthService(store);
  const publicDir = path.join(__dirname, '..', 'public');
  const sseClients = new Set();

  // Khởi chạy kiểm tra tuần ban đầu theo nowFn
  store.ensureCurrentWeek(nowFn());

  function broadcastScheduleUpdate(reason = 'updated') {
    if (sseClients.size === 0) return;
    const payload = `data: ${JSON.stringify({ type: reason, ts: Date.now() })}\n\n`;
    for (const clientRes of sseClients) {
      try {
        clientRes.write(payload);
      } catch (_) {
        sseClients.delete(clientRes);
      }
    }
  }

  // Kiểm tra định kỳ mỗi 30 giây để tự động xóa lịch ngay khi bước qua 00:00 Thứ Hai
  const resetTimer = setInterval(() => {
    try {
      const { resetPerformed } = store.ensureCurrentWeek(nowFn());
      if (resetPerformed) {
        broadcastScheduleUpdate('week_reset');
      }
    } catch (err) {
      console.error('Lỗi kiểm tra reset tuần:', err);
    }
  }, 30 * 1000);
  resetTimer.unref();

  function requireAuth(req, res) {
    const user = auth.getUserFromRequest(req);
    if (!user) {
      sendJson(res, 401, { error: 'Vui lòng đăng nhập để tiếp tục.' });
      return null;
    }
    return user;
  }

  function serveStatic(req, res, pathname) {
    const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const safePath = path.normalize(path.join(publicDir, relativePath));

    if (!safePath.startsWith(publicDir)) {
      sendJson(res, 403, { error: 'Truy cập bị từ chối.' });
      return;
    }

    fs.stat(safePath, (err, stats) => {
      if (err || !stats.isFile()) {
        // SPA fallback về index.html cho các đường dẫn giao diện
        const indexPath = path.join(publicDir, 'index.html');
        fs.readFile(indexPath, (readErr, content) => {
          if (readErr) {
            sendJson(res, 404, { error: 'Không tìm thấy trang.' });
            return;
          }
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(content);
        });
        return;
      }

      const ext = path.extname(safePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
      });
      fs.createReadStream(safePath).pipe(res);
    });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = urlObj.pathname;
      const method = req.method.toUpperCase();

      // Health check
      if (pathname === '/api/health' && method === 'GET') {
        const { week } = store.ensureCurrentWeek(nowFn());
        sendJson(res, 200, { ok: true, weekStart: week.weekStart });
        return;
      }

      // Đăng ký tài khoản
      if (pathname === '/api/auth/register' && method === 'POST') {
        const body = await readJsonBody(req);
        const user = auth.registerUser(body);
        const { rawToken } = auth.createSession(user.id);
        sendJson(
          res,
          201,
          { user },
          { 'Set-Cookie': auth.makeSessionCookie(rawToken) }
        );
        return;
      }

      // Đăng nhập
      if (pathname === '/api/auth/login' && method === 'POST') {
        const body = await readJsonBody(req);
        const user = auth.loginUser(body);
        const { rawToken } = auth.createSession(user.id);
        sendJson(
          res,
          200,
          { user },
          { 'Set-Cookie': auth.makeSessionCookie(rawToken) }
        );
        return;
      }

      // Đăng xuất
      if (pathname === '/api/auth/logout' && method === 'POST') {
        auth.destroySessionFromRequest(req);
        sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': auth.makeLogoutCookie() }
        );
        return;
      }

      // Thông tin phiên đăng nhập hiện tại
      if (pathname === '/api/auth/me' && method === 'GET') {
        const user = auth.getUserFromRequest(req);
        if (!user) {
          sendJson(res, 401, { user: null });
          return;
        }
        const { tokenHash, ...publicUser } = user;
        sendJson(res, 200, { user: publicUser });
        return;
      }

      // Luồng sự kiện thời gian thực (SSE) để tự cập nhật lịch khi có người đặt/sửa/xóa
      if (pathname === '/api/events' && method === 'GET') {
        const user = requireAuth(req, res);
        if (!user) return;

        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);
        sseClients.add(res);

        const keepAlive = setInterval(() => {
          try {
            res.write(': ping\n\n');
          } catch (_) {
            clearInterval(keepAlive);
            sseClients.delete(res);
          }
        }, 25000);
        keepAlive.unref();

        req.on('close', () => {
          clearInterval(keepAlive);
          sseClients.delete(res);
        });
        return;
      }

      // Lấy lịch giặt của tuần hiện tại
      if (pathname === '/api/schedule' && method === 'GET') {
        const user = requireAuth(req, res);
        if (!user) return;

        const data = store.getWeekSchedule(nowFn());
        sendJson(res, 200, data);
        return;
      }

      // Tạo lượt đăng ký mới
      if (pathname === '/api/bookings' && method === 'POST') {
        const user = requireAuth(req, res);
        if (!user) return;

        const body = await readJsonBody(req);
        const bookingId = store.createBooking(user.id, body, nowFn());
        const schedule = store.getWeekSchedule(nowFn());
        broadcastScheduleUpdate('booking_created');
        sendJson(res, 201, { bookingId, ...schedule });
        return;
      }

      // Sửa hoặc xóa lượt đăng ký theo ID
      const bookingMatch = /^\/api\/bookings\/(\d+)$/.exec(pathname);
      if (bookingMatch) {
        const user = requireAuth(req, res);
        if (!user) return;
        const bookingId = Number(bookingMatch[1]);

        if (method === 'PUT') {
          const body = await readJsonBody(req);
          store.updateBooking(user.id, bookingId, body, nowFn());
          const schedule = store.getWeekSchedule(nowFn());
          broadcastScheduleUpdate('booking_updated');
          sendJson(res, 200, { bookingId, ...schedule });
          return;
        }

        if (method === 'DELETE') {
          store.deleteBooking(user.id, bookingId, nowFn());
          const schedule = store.getWeekSchedule(nowFn());
          broadcastScheduleUpdate('booking_deleted');
          sendJson(res, 200, { ok: true, ...schedule });
          return;
        }
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'API không tồn tại.' });
        return;
      }

      serveStatic(req, res, pathname);
    } catch (err) {
      const status = err.statusCode || 500;
      if (status >= 500) {
        console.error('Server error:', err);
      }
      sendJson(res, status, {
        error: err.message || 'Đã xảy ra lỗi hệ thống.',
      });
    }
  });

  server.on('close', () => {
    clearInterval(resetTimer);
    for (const clientRes of sseClients) {
      try {
        clientRes.end();
      } catch (_) {}
    }
    sseClients.clear();
    store.close();
  });

  return { server, store, auth };
}

function getLocalLanUrls(port) {
  const interfaces = os.networkInterfaces();
  const urls = [];
  for (const list of Object.values(interfaces)) {
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  const { server } = createAppServer();

  server.listen(port, host, () => {
    console.log('==================================================');
    console.log('🧺 Website Quản Lý Lịch Giặt Đồ Chung đã sẵn sàng!');
    console.log(`👉 Truy cập trên máy này: http://localhost:${port}`);
    for (const lanUrl of getLocalLanUrls(port)) {
      console.log(`📱 Truy cập cùng Wi-Fi phòng trọ: ${lanUrl}`);
    }
    console.log('🔄 Tự động xóa lịch cũ vào 00:00 Thứ Hai hàng tuần');
    console.log('==================================================');
  });
}

module.exports = { createAppServer };
