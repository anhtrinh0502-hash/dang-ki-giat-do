(() => {
  const state = {
    user: null,
    week: null,
    bookings: [],
    editingBookingId: null,
    eventSource: null,
    countdownTimer: null,
  };

  // DOM Elements
  const authScreen = document.getElementById('auth-screen');
  const appScreen = document.getElementById('app-screen');
  const tabLogin = document.getElementById('tab-login');
  const tabRegister = document.getElementById('tab-register');
  const loginForm = document.getElementById('login-form');
  const registerForm = document.getElementById('register-form');
  const authAlert = document.getElementById('auth-alert');

  const userAvatar = document.getElementById('user-avatar');
  const userName = document.getElementById('user-name');
  const userRoom = document.getElementById('user-room');
  const logoutBtn = document.getElementById('logout-btn');
  const weekRangeText = document.getElementById('week-range-text');
  const resetCountdown = document.getElementById('reset-countdown');
  const machineStatusBadge = document.getElementById('machine-status-badge');

  const formTitle = document.getElementById('form-title');
  const cancelEditBtn = document.getElementById('cancel-edit-btn');
  const editingBanner = document.getElementById('editing-banner');
  const formAlert = document.getElementById('form-alert');
  const bookingForm = document.getElementById('booking-form');
  const daySelect = document.getElementById('booking-day');
  const startInput = document.getElementById('booking-start');
  const endInput = document.getElementById('booking-end');
  const noteInput = document.getElementById('booking-note');
  const bookingSubmit = document.getElementById('booking-submit');
  const liveConflictHint = document.getElementById('live-conflict-hint');

  const myCountBadge = document.getElementById('my-count-badge');
  const myBookingsList = document.getElementById('my-bookings-list');
  const daysContainer = document.getElementById('days-container');
  const refreshBtn = document.getElementById('refresh-btn');
  const toastEl = document.getElementById('toast');

  let toastTimeout = null;
  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      toastEl.classList.add('hidden');
    }, 3200);
  }

  function showAlert(el, message, type = 'error') {
    if (!message) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.textContent = message;
    el.className = `alert ${type === 'success' ? 'alert-success' : 'alert-error'}`;
  }

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'Yêu cầu không thành công.');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function parseMinutes(str) {
    if (!str) return null;
    if (str === '24:00') return 1440;
    const m = /^(\d{2}):(\d{2})$/.exec(str);
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  }

  function minutesToHHMM(mins) {
    const clamped = Math.max(0, Math.min(1439, mins));
    const h = String(Math.floor(clamped / 60)).padStart(2, '0');
    const m = String(clamped % 60).padStart(2, '0');
    return `${h}:${m}`;
  }

  function formatDuration(mins) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h > 0 && m > 0) return `${h}h ${m}p`;
    if (h > 0) return `${h} tiếng`;
    return `${m} phút`;
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str ?? '';
    return div.innerHTML;
  }

  function getInitial(name) {
    return (name || '?').trim().charAt(0).toUpperCase();
  }

  // Chuyển tab Đăng nhập / Tạo tài khoản
  function switchAuthTab(mode) {
    showAlert(authAlert, '');
    if (mode === 'login') {
      tabLogin.classList.add('active');
      tabLogin.setAttribute('aria-selected', 'true');
      tabRegister.classList.remove('active');
      tabRegister.setAttribute('aria-selected', 'false');
      loginForm.classList.remove('hidden');
      registerForm.classList.add('hidden');
    } else {
      tabRegister.classList.add('active');
      tabRegister.setAttribute('aria-selected', 'true');
      tabLogin.classList.remove('active');
      tabLogin.setAttribute('aria-selected', 'false');
      registerForm.classList.remove('hidden');
      loginForm.classList.add('hidden');
    }
  }

  tabLogin.addEventListener('click', () => switchAuthTab('login'));
  tabRegister.addEventListener('click', () => switchAuthTab('register'));

  // Xử lý Đăng nhập
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAlert(authAlert, '');
    const btn = document.getElementById('login-submit');
    btn.disabled = true;
    try {
      const username = document.getElementById('login-username').value.trim();
      const password = document.getElementById('login-password').value;
      const { user } = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      loginForm.reset();
      await enterApp(user);
    } catch (err) {
      showAlert(authAlert, err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // Xử lý Đăng ký tài khoản
  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAlert(authAlert, '');
    const username = document.getElementById('reg-username').value.trim();
    const displayName = document.getElementById('reg-display-name').value.trim();
    const room = document.getElementById('reg-room').value.trim();
    const password = document.getElementById('reg-password').value;
    const confirmPassword = document.getElementById('reg-confirm').value;

    if (password !== confirmPassword) {
      showAlert(authAlert, 'Mật khẩu nhập lại không khớp.');
      return;
    }

    const btn = document.getElementById('register-submit');
    btn.disabled = true;
    try {
      const { user } = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ username, displayName, room, password }),
      });
      registerForm.reset();
      showToast('Tạo tài khoản thành công!');
      await enterApp(user);
    } catch (err) {
      showAlert(authAlert, err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // Đăng xuất
  logoutBtn.addEventListener('click', async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch (_) {}
    leaveApp();
  });

  function leaveApp() {
    state.user = null;
    state.editingBookingId = null;
    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
    }
    if (state.countdownTimer) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
    }
    appScreen.classList.add('hidden');
    authScreen.classList.remove('hidden');
  }

  async function enterApp(user) {
    state.user = user;
    authScreen.classList.add('hidden');
    appScreen.classList.remove('hidden');

    userAvatar.textContent = getInitial(user.display_name);
    userAvatar.style.backgroundColor = user.avatar_color || '#2563eb';
    userName.textContent = user.display_name;
    userRoom.textContent = user.room ? user.room : `@${user.username}`;

    await loadSchedule({ setDefaults: true });
    connectRealtimeEvents();
    startCountdownLoop();
  }

  function connectRealtimeEvents() {
    if (state.eventSource) {
      state.eventSource.close();
    }
    const es = new EventSource('/api/events');
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type && msg.type !== 'connected') {
          loadSchedule({ setDefaults: false });
          if (msg.type === 'week_reset') {
            cancelEditMode();
            showToast('Đã bước sang tuần mới! Lịch cũ đã được xóa tự động.');
          }
        }
      } catch (_) {}
    };
    state.eventSource = es;
  }

  function startCountdownLoop() {
    if (state.countdownTimer) clearInterval(state.countdownTimer);

    const tick = () => {
      if (!state.week?.nextResetAt) return;
      const diff = new Date(state.week.nextResetAt).getTime() - Date.now();
      if (diff <= 0) {
        resetCountdown.textContent = 'Đang làm mới tuần...';
        loadSchedule({ setDefaults: true });
        return;
      }
      const totalSec = Math.floor(diff / 1000);
      const days = Math.floor(totalSec / 86400);
      const hours = String(Math.floor((totalSec % 86400) / 3600)).padStart(2, '0');
      const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
      const secs = String(totalSec % 60).padStart(2, '0');
      resetCountdown.textContent =
        days > 0 ? `${days} ngày ${hours}:${mins}:${secs}` : `${hours}:${mins}:${secs}`;
    };

    tick();
    state.countdownTimer = setInterval(tick, 1000);
  }

  // Tải lịch tuần từ server
  async function loadSchedule({ setDefaults = false } = {}) {
    try {
      const data = await apiFetch('/api/schedule');
      applyScheduleData(data, { setDefaults });
    } catch (err) {
      if (err.status === 401) {
        leaveApp();
      }
    }
  }

  function suggestDefaultTimes(dayDate) {
    // Gợi ý khung giờ trống gần nhất (mặc định làm tròn 15 phút kế tiếp, dài 1 tiếng)
    let baseStart = 8 * 60;
    if (state.week && dayDate === state.week.today) {
      const roundedNow = Math.ceil((state.week.currentMinutes + 5) / 15) * 15;
      if (roundedNow < 23 * 60) {
        baseStart = roundedNow;
      }
    }

    const dayBookings = state.bookings
      .filter((b) => b.day_date === dayDate)
      .sort((a, b) => a.start_minutes - b.start_minutes);

    let candidateStart = baseStart;
    for (const b of dayBookings) {
      if (candidateStart + 60 <= b.start_minutes) {
        break;
      }
      if (candidateStart < b.end_minutes) {
        candidateStart = b.end_minutes;
      }
    }

    if (candidateStart >= 23 * 60) {
      candidateStart = 7 * 60;
    }
    const candidateEnd = Math.min(1439, candidateStart + 60);
    return {
      start: minutesToHHMM(candidateStart),
      end: minutesToHHMM(candidateEnd),
    };
  }

  function applyScheduleData(data, { setDefaults = false } = {}) {
    const previousDay = daySelect.value;
    state.week = data.week;
    state.bookings = data.bookings || [];

    weekRangeText.textContent = `Tuần hiện tại: ${state.week.weekLabel}`;

    // Kiểm tra xem hiện tại máy giặt đang có người dùng hay đang trống
    const activeNow = state.bookings.find(
      (b) =>
        b.day_date === state.week.today &&
        b.start_minutes <= state.week.currentMinutes &&
        b.end_minutes > state.week.currentMinutes
    );

    if (activeNow) {
      const who = activeNow.room
        ? `${activeNow.display_name} (${activeNow.room})`
        : activeNow.display_name;
      machineStatusBadge.textContent = `Đang giặt: ${who} tới ${activeNow.end_time}`;
      machineStatusBadge.className = 'status-pill status-busy';
    } else {
      machineStatusBadge.textContent = 'Hiện tại máy đang trống';
      machineStatusBadge.className = 'status-pill status-free';
    }

    // Cập nhật danh sách ngày trong select
    daySelect.innerHTML = state.week.days
      .map((d) => {
        const suffix = d.isToday ? ' (Hôm nay)' : '';
        return `<option value="${d.date}">${d.label} — ${d.shortDate}${suffix}</option>`;
      })
      .join('');

    const validDates = new Set(state.week.days.map((d) => d.date));
    if (previousDay && validDates.has(previousDay)) {
      daySelect.value = previousDay;
    } else {
      daySelect.value = state.week.today;
    }

    if (setDefaults && !state.editingBookingId) {
      const suggested = suggestDefaultTimes(daySelect.value);
      startInput.value = suggested.start;
      endInput.value = suggested.end;
    }

    // Nếu lượt đang chỉnh sửa không còn tồn tại thì thoát chế độ sửa
    if (
      state.editingBookingId &&
      !state.bookings.some((b) => b.id === state.editingBookingId)
    ) {
      cancelEditMode();
    }

    renderMyBookings();
    renderWeekBoard();
    checkLiveConflict();
  }

  // Kiểm tra xung đột trực tiếp ngay khi người dùng chọn giờ
  function checkLiveConflict() {
    const dayDate = daySelect.value;
    const startMins = parseMinutes(startInput.value);
    const endMins = parseMinutes(endInput.value);

    if (startMins === null || endMins === null) {
      liveConflictHint.classList.add('hidden');
      return;
    }

    if (startMins >= endMins) {
      liveConflictHint.textContent = '⚠️ Giờ kết thúc phải lớn hơn giờ bắt đầu.';
      liveConflictHint.className = 'hint-box hint-conflict';
      return;
    }

    if (endMins - startMins < 15) {
      liveConflictHint.textContent = '⚠️ Mỗi lượt giặt cần tối thiểu 15 phút.';
      liveConflictHint.className = 'hint-box hint-conflict';
      return;
    }

    if (endMins - startMins > 240) {
      liveConflictHint.textContent = '⚠️ Tối đa 4 tiếng mỗi lượt để nhường máy cho phòng khác.';
      liveConflictHint.className = 'hint-box hint-conflict';
      return;
    }

    const conflict = state.bookings.find(
      (b) =>
        b.day_date === dayDate &&
        b.id !== state.editingBookingId &&
        b.start_minutes < endMins &&
        b.end_minutes > startMins
    );

    if (conflict) {
      const who = conflict.room
        ? `${conflict.display_name} (${conflict.room})`
        : conflict.display_name;
      liveConflictHint.textContent = `⛔ Trùng giờ với ${who} (${conflict.start_time} – ${conflict.end_time}). Không thể chọn khung giờ này!`;
      liveConflictHint.className = 'hint-box hint-conflict';
    } else {
      liveConflictHint.textContent = `✅ Khung giờ trống (${formatDuration(endMins - startMins)}), bạn có thể đăng ký.`;
      liveConflictHint.className = 'hint-box hint-ok';
    }
  }

  daySelect.addEventListener('change', checkLiveConflict);
  startInput.addEventListener('input', checkLiveConflict);
  endInput.addEventListener('input', checkLiveConflict);

  // Các nút cộng nhanh thời lượng (+45p, +1h, +1.5h, +2h)
  document.querySelectorAll('.pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const addMins = Number(btn.dataset.minutes);
      let startMins = parseMinutes(startInput.value);
      if (startMins === null) {
        startMins = 8 * 60;
        startInput.value = '08:00';
      }
      const endMins = Math.min(1439, startMins + addMins);
      endInput.value = minutesToHHMM(endMins);
      checkLiveConflict();
    });
  });

  // Chế độ chỉnh sửa lịch đã đặt
  function startEditBooking(booking) {
    state.editingBookingId = booking.id;
    formTitle.textContent = 'Chỉnh sửa lịch đã đăng ký';
    cancelEditBtn.classList.remove('hidden');
    editingBanner.classList.remove('hidden');
    bookingSubmit.textContent = 'Lưu thay đổi';
    showAlert(formAlert, '');

    daySelect.value = booking.day_date;
    startInput.value = booking.start_time;
    endInput.value = booking.end_time === '24:00' ? '23:59' : booking.end_time;
    noteInput.value = booking.note || '';

    renderMyBookings();
    checkLiveConflict();
    document.getElementById('booking-panel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function cancelEditMode() {
    state.editingBookingId = null;
    formTitle.textContent = 'Đăng ký giờ giặt mới';
    cancelEditBtn.classList.add('hidden');
    editingBanner.classList.add('hidden');
    bookingSubmit.textContent = 'Đăng ký khung giờ này';
    noteInput.value = '';
    showAlert(formAlert, '');
    renderMyBookings();
    checkLiveConflict();
  }

  cancelEditBtn.addEventListener('click', cancelEditMode);

  // Xóa lượt đăng ký
  async function handleDeleteBooking(booking) {
    const dayObj = state.week?.days.find((d) => d.date === booking.day_date);
    const dayLabel = dayObj ? `${dayObj.label} (${dayObj.shortDate})` : booking.day_date;
    const confirmed = window.confirm(
      `Bạn muốn hủy lịch giặt ${booking.start_time} – ${booking.end_time} ngày ${dayLabel}?`
    );
    if (!confirmed) return;

    try {
      const data = await apiFetch(`/api/bookings/${booking.id}`, { method: 'DELETE' });
      if (state.editingBookingId === booking.id) {
        cancelEditMode();
      }
      applyScheduleData(data);
      showToast('Đã xóa lịch giặt của bạn.');
    } catch (err) {
      showToast(err.message);
    }
  }

  // Submit đăng ký mới hoặc lưu chỉnh sửa
  bookingForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAlert(formAlert, '');
    bookingSubmit.disabled = true;

    const payload = {
      dayDate: daySelect.value,
      startTime: startInput.value,
      endTime: endInput.value,
      note: noteInput.value.trim(),
    };

    try {
      const isEditing = Boolean(state.editingBookingId);
      const url = isEditing ? `/api/bookings/${state.editingBookingId}` : '/api/bookings';
      const method = isEditing ? 'PUT' : 'POST';

      const data = await apiFetch(url, {
        method,
        body: JSON.stringify(payload),
      });

      if (isEditing) {
        cancelEditMode();
        showToast('Đã cập nhật lịch giặt thành công!');
      } else {
        noteInput.value = '';
        showToast('Đăng ký giờ giặt thành công!');
      }

      applyScheduleData(data, { setDefaults: !isEditing });
    } catch (err) {
      showAlert(formAlert, err.message, 'error');
      await loadSchedule({ setDefaults: false });
    } finally {
      bookingSubmit.disabled = false;
    }
  });

  // Render danh sách lịch của riêng người dùng hiện tại
  function renderMyBookings() {
    if (!state.user || !state.week) return;
    const mine = state.bookings.filter((b) => b.user_id === state.user.id);
    myCountBadge.textContent = `${mine.length} lượt`;

    if (mine.length === 0) {
      myBookingsList.innerHTML =
        '<p class="empty-day">Bạn chưa đăng ký khung giờ nào trong tuần này.</p>';
      return;
    }

    myBookingsList.innerHTML = mine
      .map((b) => {
        const dayObj = state.week.days.find((d) => d.date === b.day_date);
        const dayText = dayObj ? `${dayObj.label} (${dayObj.shortDate})` : b.day_date;
        const editingClass = state.editingBookingId === b.id ? 'is-editing' : '';
        const noteText = b.note ? ` • ${escapeHtml(b.note)}` : '';
        return `
          <div class="my-item ${editingClass}">
            <div class="my-item-info">
              <strong>${escapeHtml(dayText)}</strong>
              <span>${escapeHtml(b.start_time)} – ${escapeHtml(b.end_time)}${noteText}</span>
            </div>
            <div class="my-item-actions">
              <button type="button" class="btn btn-outline btn-xs" data-edit-id="${b.id}">Sửa</button>
              <button type="button" class="btn btn-danger-ghost btn-xs" data-del-id="${b.id}">Xóa</button>
            </div>
          </div>
        `;
      })
      .join('');

    myBookingsList.querySelectorAll('[data-edit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = state.bookings.find((b) => b.id === Number(btn.dataset.editId));
        if (found) startEditBooking(found);
      });
    });

    myBookingsList.querySelectorAll('[data-del-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = state.bookings.find((b) => b.id === Number(btn.dataset.delId));
        if (found) handleDeleteBooking(found);
      });
    });
  }

  // Render bảng lịch cả tuần (Thứ 2 -> Chủ Nhật)
  function renderWeekBoard() {
    if (!state.week) return;

    daysContainer.innerHTML = state.week.days
      .map((day) => {
        const dayBookings = state.bookings.filter((b) => b.day_date === day.date);

        const segmentsHtml = dayBookings
          .map((b) => {
            const leftPct = ((b.start_minutes / 1440) * 100).toFixed(2);
            const widthPct = (((b.end_minutes - b.start_minutes) / 1440) * 100).toFixed(2);
            const isMine = b.user_id === state.user?.id;
            const bg = isMine ? '#2563eb' : b.avatar_color || '#64748b';
            return `<div class="timeline-segment" style="left:${leftPct}%;width:${widthPct}%;background:${bg}" title="${escapeHtml(b.start_time)}–${escapeHtml(b.end_time)}: ${escapeHtml(b.display_name)}"></div>`;
          })
          .join('');

        const slotsHtml =
          dayBookings.length === 0
            ? '<p class="empty-day">Chưa có ai đăng ký — Còn trống cả ngày.</p>'
            : dayBookings
                .map((b) => {
                  const isMine = b.user_id === state.user?.id;
                  const durationText = formatDuration(b.end_minutes - b.start_minutes);
                  const roomText = b.room ? `<span class="slot-room">(${escapeHtml(b.room)})</span>` : '';
                  const mineBadge = isMine ? '<span class="mine-tag">Của bạn</span>' : '';
                  const noteHtml = b.note
                    ? `<span class="slot-note">“${escapeHtml(b.note)}”</span>`
                    : '';

                  const actionsHtml = isMine
                    ? `
                      <div class="slot-actions">
                        <button type="button" class="btn btn-outline btn-xs" data-board-edit="${b.id}">Chỉnh sửa</button>
                        <button type="button" class="btn btn-danger-ghost btn-xs" data-board-del="${b.id}">Xóa</button>
                      </div>
                    `
                    : `<span class="locked-label">🔒 Đã đặt</span>`;

                  return `
                    <div class="slot-row ${isMine ? 'mine' : ''}">
                      <div class="slot-left">
                        <div class="slot-time-box">
                          <span class="slot-time">${escapeHtml(b.start_time)} – ${escapeHtml(b.end_time)}</span>
                          <span class="slot-duration">${durationText}</span>
                        </div>
                        <div class="slot-user">
                          <span class="avatar-xs" style="background:${escapeHtml(b.avatar_color || '#2563eb')}">${escapeHtml(getInitial(b.display_name))}</span>
                          <span class="slot-owner-name">${escapeHtml(b.display_name)}</span>
                          ${roomText}
                          ${mineBadge}
                        </div>
                        ${noteHtml}
                      </div>
                      ${actionsHtml}
                    </div>
                  `;
                })
                .join('');

        return `
          <article class="day-card ${day.isToday ? 'is-today' : ''}">
            <div class="day-header">
              <div class="day-title-group">
                <span class="day-name">${escapeHtml(day.label)}</span>
                <span class="day-date">${escapeHtml(day.shortDate)}</span>
                ${day.isToday ? '<span class="today-badge">Hôm nay</span>' : ''}
              </div>
              <button type="button" class="btn btn-ghost btn-xs" data-pick-day="${day.date}">
                + Chọn ngày này
              </button>
            </div>

            <div class="timeline-bar" aria-hidden="true">${segmentsHtml}</div>
            <div class="timeline-ticks" aria-hidden="true">
              <span>00:00</span>
              <span>06:00</span>
              <span>12:00</span>
              <span>18:00</span>
              <span>24:00</span>
            </div>

            <div class="slots-list">${slotsHtml}</div>
          </article>
        `;
      })
      .join('');

    daysContainer.querySelectorAll('[data-pick-day]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pickedDate = btn.dataset.pickDay;
        if (state.editingBookingId) {
          cancelEditMode();
        }
        daySelect.value = pickedDate;
        const suggested = suggestDefaultTimes(pickedDate);
        startInput.value = suggested.start;
        endInput.value = suggested.end;
        checkLiveConflict();
        document.getElementById('booking-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
        startInput.focus();
      });
    });

    daysContainer.querySelectorAll('[data-board-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = state.bookings.find((b) => b.id === Number(btn.dataset.boardEdit));
        if (found) startEditBooking(found);
      });
    });

    daysContainer.querySelectorAll('[data-board-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = state.bookings.find((b) => b.id === Number(btn.dataset.boardDel));
        if (found) handleDeleteBooking(found);
      });
    });
  }

  refreshBtn.addEventListener('click', () => {
    loadSchedule({ setDefaults: false });
    showToast('Đã cập nhật lịch mới nhất.');
  });

  // Khởi động ứng dụng: kiểm tra phiên đăng nhập
  async function init() {
    try {
      const { user } = await apiFetch('/api/auth/me');
      if (user) {
        await enterApp(user);
        return;
      }
    } catch (_) {}
    authScreen.classList.remove('hidden');
  }

  init();
})();
