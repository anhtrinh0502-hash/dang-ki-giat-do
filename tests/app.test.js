const test = require('node:test');
const assert = require('node:assert/strict');
const { createAppServer } = require('../src/server');

async function startTestServer(initialIso = '2026-11-25T02:00:00.000Z') {
  // 2026-11-25T09:00:00+07:00 (Thứ Tư của tuần 23/11/2026 - 29/11/2026)
  let currentNow = new Date(initialIso);
  const app = createAppServer({
    dbPath: ':memory:',
    nowFn: () => currentNow,
  });

  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  function createClient() {
    let cookie = '';
    return {
      async request(pathname, { method = 'GET', body } = {}) {
        const headers = {};
        if (cookie) headers.Cookie = cookie;
        if (body !== undefined) headers['Content-Type'] = 'application/json';

        const res = await fetch(`${baseUrl}${pathname}`, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });

        const setCookie = res.headers.get('set-cookie');
        if (setCookie) {
          cookie = setCookie.split(';')[0];
        }

        const data = await res.json().catch(() => ({}));
        return { status: res.status, data };
      },
    };
  }

  return {
    baseUrl,
    createClient,
    setNow: (iso) => {
      currentNow = new Date(iso);
    },
    close: () => new Promise((resolve) => app.server.close(resolve)),
  };
}

test('Luồng tài khoản, chống trùng giờ, chỉnh sửa lịch cá nhân và tự động reset sang tuần mới', async () => {
  const ctx = await startTestServer();
  try {
    const anon = ctx.createClient();
    const clientA = ctx.createClient();
    const clientB = ctx.createClient();

    // 1. Chưa đăng nhập thì không xem hay đặt lịch được
    const unauthSchedule = await anon.request('/api/schedule');
    assert.equal(unauthSchedule.status, 401);

    // 2. Đăng ký 2 tài khoản cho 2 người cùng trọ
    const regA = await clientA.request('/api/auth/register', {
      method: 'POST',
      body: {
        username: 'minh201',
        displayName: 'Minh',
        room: 'P.201',
        password: 'password123',
      },
    });
    assert.equal(regA.status, 201);
    assert.equal(regA.data.user.username, 'minh201');

    const regB = await clientB.request('/api/auth/register', {
      method: 'POST',
      body: {
        username: 'lan202',
        displayName: 'Lan',
        room: 'P.202',
        password: 'password456',
      },
    });
    assert.equal(regB.status, 201);

    // Không cho trùng username
    const dupReg = await anon.request('/api/auth/register', {
      method: 'POST',
      body: {
        username: 'MINH201',
        displayName: 'Minh Khác',
        password: 'password123',
      },
    });
    assert.equal(dupReg.status, 409);

    // 3. Kiểm tra đăng xuất & đăng nhập lại bằng tài khoản mật khẩu
    await clientA.request('/api/auth/logout', { method: 'POST' });
    const afterLogout = await clientA.request('/api/auth/me');
    assert.equal(afterLogout.status, 401);

    const wrongLogin = await clientA.request('/api/auth/login', {
      method: 'POST',
      body: { username: 'minh201', password: 'wrongpassword' },
    });
    assert.equal(wrongLogin.status, 401);

    const okLogin = await clientA.request('/api/auth/login', {
      method: 'POST',
      body: { username: 'minh201', password: 'password123' },
    });
    assert.equal(okLogin.status, 200);

    // 4. Minh đăng ký khung giờ 08:00 - 09:30 ngày Thứ Tư (2026-11-25)
    const bookA = await clientA.request('/api/bookings', {
      method: 'POST',
      body: {
        dayDate: '2026-11-25',
        startTime: '08:00',
        endTime: '09:30',
        note: 'Giặt đồ đi làm',
      },
    });
    assert.equal(bookA.status, 201);
    const bookingAId = bookA.data.bookingId;
    assert.equal(bookA.data.bookings.length, 1);

    // 5. Lan chọn giờ bị chồng lấn (09:00 - 10:30) -> bị chặn 409
    const conflictB1 = await clientB.request('/api/bookings', {
      method: 'POST',
      body: {
        dayDate: '2026-11-25',
        startTime: '09:00',
        endTime: '10:30',
      },
    });
    assert.equal(conflictB1.status, 409);

    // Lan chọn giờ nằm gọn bên trong (08:15 - 09:00) -> bị chặn 409
    const conflictB2 = await clientB.request('/api/bookings', {
      method: 'POST',
      body: {
        dayDate: '2026-11-25',
        startTime: '08:15',
        endTime: '09:00',
      },
    });
    assert.equal(conflictB2.status, 409);

    // 6. Lan chọn giờ nối tiếp ngay sau khi Minh giặt xong (09:30 - 11:00) -> hợp lệ!
    const bookB = await clientB.request('/api/bookings', {
      method: 'POST',
      body: {
        dayDate: '2026-11-25',
        startTime: '09:30',
        endTime: '11:00',
        note: 'Giặt chăn',
      },
    });
    assert.equal(bookB.status, 201);
    assert.equal(bookB.data.bookings.length, 2);

    // 7. Phân quyền chỉnh sửa: Lan không được sửa hoặc xóa lịch của Minh
    const forbidEdit = await clientB.request(`/api/bookings/${bookingAId}`, {
      method: 'PUT',
      body: {
        dayDate: '2026-11-25',
        startTime: '07:00',
        endTime: '08:00',
      },
    });
    assert.equal(forbidEdit.status, 403);

    const forbidDel = await clientB.request(`/api/bookings/${bookingAId}`, {
      method: 'DELETE',
    });
    assert.equal(forbidDel.status, 403);

    // 8. Minh tự chỉnh sửa lịch của chính mình:
    // Nếu kéo dài sang 10:00 (đè lên lịch 09:30 của Lan) -> bị chặn 409
    const editConflict = await clientA.request(`/api/bookings/${bookingAId}`, {
      method: 'PUT',
      body: {
        dayDate: '2026-11-25',
        startTime: '08:00',
        endTime: '10:00',
      },
    });
    assert.equal(editConflict.status, 409);

    // Đổi sang 07:30 - 09:15 -> thành công!
    const editOk = await clientA.request(`/api/bookings/${bookingAId}`, {
      method: 'PUT',
      body: {
        dayDate: '2026-11-25',
        startTime: '07:30',
        endTime: '09:15',
        note: 'Giặt sớm hơn',
      },
    });
    assert.equal(editOk.status, 200);
    const updatedSlot = editOk.data.bookings.find((b) => b.id === bookingAId);
    assert.equal(updatedSlot.start_time, '07:30');
    assert.equal(updatedSlot.end_time, '09:15');
    assert.equal(updatedSlot.note, 'Giặt sớm hơn');

    // 9. Kiểm tra tự động reset khi sang tuần mới (00:00 Thứ Hai ngày 30/11/2026 giờ VN = 2026-11-29T17:00:00Z)
    ctx.setNow('2026-11-29T17:00:05.000Z');

    const newWeekSchedule = await clientA.request('/api/schedule');
    assert.equal(newWeekSchedule.status, 200);
    assert.equal(newWeekSchedule.data.week.weekStart, '2026-11-30');
    assert.equal(newWeekSchedule.data.bookings.length, 0); // Đã tự động xóa sạch lịch tuần cũ!

    // Mọi người đăng ký lại từ đầu ở tuần mới bình thường
    const rebookNewWeek = await clientA.request('/api/bookings', {
      method: 'POST',
      body: {
        dayDate: '2026-11-30',
        startTime: '08:00',
        endTime: '09:30',
      },
    });
    assert.equal(rebookNewWeek.status, 201);
    assert.equal(rebookNewWeek.data.bookings.length, 1);
  } finally {
    await ctx.close();
  }
});
