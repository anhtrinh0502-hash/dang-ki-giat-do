(() => {
  const HOUR_HEIGHT = 50; // px cho mỗi 60 phút trên Thời Khóa Biểu

  const state = {
    user: null,
    week: null,
    bookings: [],
    editingBookingId: null,
    viewStartHour: 0,
    forceFull24h: true, // Mặc định hiển thị đầy đủ thang 24 giờ (00:00 - 24:00)
    didInitialScroll: false,
    syncTimer: null,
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

  // Bộ chọn 24 giờ (00..23 / 24 : 00..55)
  const startHourSelect = document.getElementById('start-hour');
  const startMinSelect = document.getElementById('start-minute');
  const endHourSelect = document.getElementById('end-hour');
  const endMinSelect = document.getElementById('end-minute');

  const noteInput = document.getElementById('booking-note');
  const bookingSubmit = document.getElementById('booking-submit');
  const liveConflictHint = document.getElementById('live-conflict-hint');

  const myCountBadge = document.getElementById('my-count-badge');
  const myBookingsList = document.getElementById('my-bookings-list');

  const ttScroll = document.getElementById('timetable-scroll');
  const ttHeader = document.getElementById('tt-header');
  const ttBody = document.getElementById('tt-body');
  const modeDaytimeBtn = document.getElementById('mode-daytime');
  const modeFull24Btn = document.getElementById('mode-full24');
  const refreshBtn = document.getElementById('refresh-btn');
  const toastEl = document.getElementById('toast');

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  // Khởi tạo danh sách chọn Giờ (00..23 / 24) và Phút (00, 05, ..., 55) chuẩn 24h
  function init24HourPickers() {
    let startHoursHtml = '';
    for (let h = 0; h <= 23; h++) {
      startHoursHtml += `<option value="${pad2(h)}">${pad2(h)}</option>`;
    }
    startHourSelect.innerHTML = startHoursHtml;

    let endHoursHtml = '';
    for (let h = 0; h <= 24; h++) {
      endHoursHtml += `<option value="${pad2(h)}">${pad2(h)}</option>`;
    }
    endHourSelect.innerHTML = endHoursHtml;

    let minsHtml = '';
    for (let m = 0; m < 60; m += 5) {
      minsHtml += `<option value="${pad2(m)}">${pad2(m)}</option>`;
    }
    startMinSelect.innerHTML = minsHtml;
    endMinSelect.innerHTML = minsHtml;
  }

  function syncEndMinuteLock() {
    if (endHourSelect.value === '24') {
      endMinSelect.value = '00';
      endMinSelect.disabled = true;
    } else {
      endMinSelect.disabled = false;
    }
  }

  function ensureMinuteOption(selectEl, mmStr) {
    if (![...selectEl.options].some((o) => o.value === mmStr)) {
      const opt = document.createElement('option');
      opt.value = mmStr;
      opt.textContent = mmStr;
      selectEl.appendChild(opt);
    }
  }

  function getStartTimeStr() {
    return `${startHourSelect.value}:${startMinSelect.value}`;
  }

  function getEndTimeStr() {
    if (endHourSelect.value === '24') return '24:00';
    return `${endHourSelect.value}:${endMinSelect.value}`;
  }

  function setStartTimeStr(hhmm) {
    const [hh = '08', mm = '00'] = (hhmm || '08:00').split(':');
    startHourSelect.value = hh === '24' ? '23' : hh;
    ensureMinuteOption(startMinSelect, mm);
    startMinSelect.value = mm;
  }

  function setEndTimeStr(hhmm) {
    if (hhmm === '24:00') {
      endHourSelect.value = '24';
      endMinSelect.value = '00';
      syncEndMinuteLock();
      return;
    }
    const [hh = '09', mm = '00'] = (hhmm || '09:00').split(':');
    endHourSelect.value = hh;
    ensureMinuteOption(endMinSelect, mm);
    endMinSelect.value = mm;
    syncEndMinuteLock();
  }

  init24HourPickers();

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

  function minutesToHHMM(mins, { allow24 = false } = {}) {
    if (allow24 && mins >= 1440) return '24:00';
    const clamped = Math.max(0, Math.min(1435, mins));
    const h = pad2(Math.floor(clamped / 60));
    const m = pad2(clamped % 60);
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

  // Đăng nhập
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

  // Đăng ký tài khoản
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
    state.didInitialScroll = false;
    if (state.syncTimer) {
      clearInterval(state.syncTimer);
      state.syncTimer = null;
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
    startAutoSync();
    startCountdownLoop();
  }

  function startAutoSync() {
    if (state.syncTimer) clearInterval(state.syncTimer);
    state.syncTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && state.user) {
        loadSchedule({ setDefaults: false });
      }
    }, 15000);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.user) {
      loadSchedule({ setDefaults: false });
    }
  });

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
      const hours = pad2(Math.floor((totalSec % 86400) / 3600));
      const mins = pad2(Math.floor((totalSec % 3600) / 60));
      const secs = pad2(totalSec % 60);
      resetCountdown.textContent =
        days > 0 ? `${days} ngày ${hours}:${mins}:${secs}` : `${hours}:${mins}:${secs}`;
    };

    tick();
    state.countdownTimer = setInterval(tick, 1000);
  }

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
    let baseStart = 8 * 60;
    if (state.week && dayDate === state.week.today) {
      const roundedNow = Math.ceil((state.week.currentMinutes + 5) / 15) * 15;
      if (roundedNow >= 0 && roundedNow < 23 * 60) {
        baseStart = roundedNow;
      }
    }

    const dayBookings = state.bookings
      .filter((b) => b.day_date === dayDate)
      .sort((a, b) => a.start_minutes - b.start_minutes);

    let candidateStart = baseStart;
    for (const b of dayBookings) {
      if (candidateStart + 60 <= b.start_minutes) break;
      if (candidateStart < b.end_minutes) candidateStart = b.end_minutes;
    }

    if (candidateStart >= 24 * 60 - 15) candidateStart = 7 * 60;
    const candidateEnd = Math.min(1440, candidateStart + 60);
    return {
      start: minutesToHHMM(candidateStart, { allow24: false }),
      end: minutesToHHMM(candidateEnd, { allow24: true }),
    };
  }

  function computeEffectiveStartHour() {
    if (state.forceFull24h) return 0;
    let minHour = 6;
    for (const b of state.bookings) {
      const h = Math.floor(b.start_minutes / 60);
      if (h < minHour) minHour = h;
    }
    const formStart = parseMinutes(getStartTimeStr());
    if (formStart !== null) {
      const fh = Math.floor(formStart / 60);
      if (fh < minHour) minHour = fh;
    }
    return minHour;
  }

  function applyScheduleData(data, { setDefaults = false } = {}) {
    const previousDay = daySelect.value;
    state.week = data.week;
    state.bookings = data.bookings || [];

    weekRangeText.textContent = `Tuần hiện tại: ${state.week.weekLabel}`;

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

    daySelect.innerHTML = state.week.days
      .map((d) => {
        const suffix = d.isToday ? ' (Hôm nay)' : '';
        return `<option value="${d.date}">${d.label} — ${d.shortDate}${suffix}</option>`;
      })
      .join('');

    const validDates = new Set(state.week.days.map((d) => d.date));
    daySelect.value =
      previousDay && validDates.has(previousDay) ? previousDay : state.week.today;

    if (setDefaults && !state.editingBookingId) {
      const suggested = suggestDefaultTimes(daySelect.value);
      setStartTimeStr(suggested.start);
      setEndTimeStr(suggested.end);
    }

    if (
      state.editingBookingId &&
      !state.bookings.some((b) => b.id === state.editingBookingId)
    ) {
      cancelEditMode();
    }

    renderMyBookings();
    checkLiveConflict({ skipTimetableRender: true });
    renderTimetable();

    // Khi mới mở trang ở chế độ 24h, tự cuộn mượt tới 06:00 sáng (vẫn kéo lên xem 00:00-05:00 dễ dàng)
    if (!state.didInitialScroll && state.forceFull24h && ttScroll) {
      state.didInitialScroll = true;
      ttScroll.scrollTop = 6 * HOUR_HEIGHT;
    }
  }

  function findFormConflict(dayDate, startMins, endMins) {
    return state.bookings.find(
      (b) =>
        b.day_date === dayDate &&
        b.id !== state.editingBookingId &&
        b.start_minutes < endMins &&
        b.end_minutes > startMins
    );
  }

  function checkLiveConflict({ skipTimetableRender = false } = {}) {
    syncEndMinuteLock();
    const dayDate = daySelect.value;
    const startMins = parseMinutes(getStartTimeStr());
    const endMins = parseMinutes(getEndTimeStr());

    if (startMins === null || endMins === null) {
      liveConflictHint.classList.add('hidden');
      if (!skipTimetableRender) renderTimetable();
      return;
    }

    if (startMins >= endMins) {
      liveConflictHint.textContent = '⚠️ Giờ kết thúc phải lớn hơn giờ bắt đầu.';
      liveConflictHint.className = 'hint-box hint-conflict';
      if (!skipTimetableRender) renderTimetable();
      return;
    }

    if (endMins - startMins < 15) {
      liveConflictHint.textContent = '⚠️ Mỗi lượt giặt cần tối thiểu 15 phút.';
      liveConflictHint.className = 'hint-box hint-conflict';
      if (!skipTimetableRender) renderTimetable();
      return;
    }

    if (endMins - startMins > 240) {
      liveConflictHint.textContent = '⚠️ Tối đa 4 tiếng mỗi lượt để nhường máy cho phòng khác.';
      liveConflictHint.className = 'hint-box hint-conflict';
      if (!skipTimetableRender) renderTimetable();
      return;
    }

    const conflict = findFormConflict(dayDate, startMins, endMins);
    if (conflict) {
      const who = conflict.room
        ? `${conflict.display_name} (${conflict.room})`
        : conflict.display_name;
      liveConflictHint.textContent = `⛔ Trùng giờ với ${who} (${conflict.start_time} – ${conflict.end_time}). Không thể chọn khung giờ này!`;
      liveConflictHint.className = 'hint-box hint-conflict';
    } else {
      liveConflictHint.textContent = `✅ Khung giờ ${getStartTimeStr()} – ${getEndTimeStr()} (${formatDuration(endMins - startMins)}) còn trống.`;
      liveConflictHint.className = 'hint-box hint-ok';
    }

    if (!skipTimetableRender) {
      renderTimetable();
    }
  }

  daySelect.addEventListener('change', () => checkLiveConflict());
  startHourSelect.addEventListener('change', () => checkLiveConflict());
  startMinSelect.addEventListener('change', () => checkLiveConflict());
  endHourSelect.addEventListener('change', () => checkLiveConflict());
  endMinSelect.addEventListener('change', () => checkLiveConflict());

  document.querySelectorAll('.pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const addMins = Number(btn.dataset.minutes);
      let startMins = parseMinutes(getStartTimeStr());
      if (startMins === null) {
        startMins = 8 * 60;
        setStartTimeStr('08:00');
      }
      const endMins = Math.min(1440, startMins + addMins);
      setEndTimeStr(minutesToHHMM(endMins, { allow24: true }));
      checkLiveConflict();
    });
  });

  // Nút chuyển chế độ xem Thang 24h (00:00-24:00) vs Gọn (06:00-24:00)
  modeFull24Btn.addEventListener('click', () => {
    state.forceFull24h = true;
    modeFull24Btn.classList.add('active');
    modeDaytimeBtn.classList.remove('active');
    renderTimetable();
  });

  modeDaytimeBtn.addEventListener('click', () => {
    state.forceFull24h = false;
    modeDaytimeBtn.classList.add('active');
    modeFull24Btn.classList.remove('active');
    renderTimetable();
  });

  function startEditBooking(booking) {
    state.editingBookingId = booking.id;
    formTitle.textContent = 'Chỉnh sửa lịch đã đăng ký';
    cancelEditBtn.classList.remove('hidden');
    editingBanner.classList.remove('hidden');
    bookingSubmit.textContent = 'Lưu thay đổi';
    showAlert(formAlert, '');

    daySelect.value = booking.day_date;
    setStartTimeStr(booking.start_time);
    setEndTimeStr(booking.end_time);
    noteInput.value = booking.note || '';

    renderMyBookings();
    checkLiveConflict();
    if (window.innerWidth <= 1024) {
      document.getElementById('booking-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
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

  async function handleDeleteBooking(booking) {
    const dayObj = state.week?.days.find((d) => d.date === booking.day_date);
    const dayLabel = dayObj ? `${dayObj.label} (${dayObj.shortDate})` : booking.day_date;
    const confirmed = window.confirm(
      `Bạn muốn xóa lịch giặt ${booking.start_time} – ${booking.end_time} ngày ${dayLabel}?`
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

  bookingForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAlert(formAlert, '');
    bookingSubmit.disabled = true;

    const payload = {
      dayDate: daySelect.value,
      startTime: getStartTimeStr(),
      endTime: getEndTimeStr(),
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

  // Khi người dùng bấm vào một ô giờ trống trên Thời Khóa Biểu
  function handlePickSlot(dayDate, startMins) {
    const hitExisting = state.bookings.find(
      (b) =>
        b.day_date === dayDate &&
        b.id !== state.editingBookingId &&
        b.start_minutes <= startMins &&
        b.end_minutes > startMins
    );
    if (hitExisting) {
      const who = hitExisting.room
        ? `${hitExisting.display_name} (${hitExisting.room})`
        : hitExisting.display_name;
      showToast(`Khung giờ ${hitExisting.start_time}–${hitExisting.end_time} đã có ${who} đặt!`);
      return;
    }

    const nextBooking = state.bookings
      .filter(
        (b) =>
          b.day_date === dayDate &&
          b.id !== state.editingBookingId &&
          b.start_minutes > startMins
      )
      .sort((a, b) => a.start_minutes - b.start_minutes)[0];

    let endMins = Math.min(1440, startMins + 60);
    if (nextBooking && nextBooking.start_minutes < endMins) {
      endMins = nextBooking.start_minutes;
    }

    if (endMins - startMins < 15) {
      showToast('Khoảng trống còn lại dưới 15 phút, vui lòng chọn ô giờ khác.');
      return;
    }

    const startStr = minutesToHHMM(startMins, { allow24: false });
    const endStr = minutesToHHMM(endMins, { allow24: true });
    daySelect.value = dayDate;
    setStartTimeStr(startStr);
    setEndTimeStr(endStr);
    showAlert(formAlert, '');
    checkLiveConflict();

    const dayObj = state.week?.days.find((d) => d.date === dayDate);
    const label = dayObj ? dayObj.shortLabel : dayDate;
    showToast(`Đã chọn ${label}: ${startStr} – ${endStr}. Bấm "Đăng ký" để lưu!`);

    if (window.innerWidth <= 1024) {
      document.getElementById('booking-panel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  // Render Bảng Thời Khóa Biểu 7 cột (Thứ 2 -> Chủ Nhật) theo thang 24 giờ (00:00 -> 24:00)
  function renderTimetable() {
    if (!state.week) return;

    const startHour = computeEffectiveStartHour();
    state.viewStartHour = startHour;
    const startOffsetMins = startHour * 60;

    ttHeader.innerHTML =
      `<div class="tt-corner">24h</div>` +
      state.week.days
        .map(
          (day) => `
          <div class="tt-day-head ${day.isToday ? 'is-today' : ''}" data-head-day="${day.date}" title="Bấm để chọn ${escapeHtml(day.label)}">
            <span class="tt-day-name">${escapeHtml(day.label)}</span>
            <div class="tt-day-date-row">
              <span>${escapeHtml(day.shortDate)}</span>
              ${day.isToday ? '<span class="tt-today-dot">Hôm nay</span>' : ''}
            </div>
          </div>
        `
        )
        .join('');

    let timeLabelsHtml = '';
    for (let h = startHour; h < 24; h++) {
      timeLabelsHtml += `<div class="tt-hour-label">${pad2(h)}:00</div>`;
    }
    const timeColHtml = `<div class="tt-time-col">${timeLabelsHtml}</div>`;

    const startStr = getStartTimeStr();
    const endStr = getEndTimeStr();
    const previewDay = daySelect.value;
    const previewStart = parseMinutes(startStr);
    const previewEnd = parseMinutes(endStr);
    const hasValidPreview =
      previewDay &&
      previewStart !== null &&
      previewEnd !== null &&
      previewEnd > previewStart &&
      previewEnd > startOffsetMins;
    const previewConflict = hasValidPreview
      ? Boolean(findFormConflict(previewDay, previewStart, previewEnd))
      : false;

    const dayColsHtml = state.week.days
      .map((day) => {
        let cellsHtml = '';
        for (let h = startHour; h < 24; h++) {
          const m0 = h * 60;
          const m30 = h * 60 + 30;
          cellsHtml += `
            <div class="tt-hour-cell">
              <div class="tt-half-slot" data-slot-day="${day.date}" data-slot-mins="${m0}" title="Đăng ký từ ${pad2(h)}:00 (${escapeHtml(day.shortLabel)})"></div>
              <div class="tt-half-slot" data-slot-day="${day.date}" data-slot-mins="${m30}" title="Đăng ký từ ${pad2(h)}:30 (${escapeHtml(day.shortLabel)})"></div>
            </div>
          `;
        }

        let previewHtml = '';
        if (hasValidPreview && previewDay === day.date) {
          const clampedStart = Math.max(startOffsetMins, previewStart);
          const topPx = (((clampedStart - startOffsetMins) / 60) * HOUR_HEIGHT).toFixed(1);
          const heightPx = Math.max(
            18,
            ((previewEnd - clampedStart) / 60) * HOUR_HEIGHT
          ).toFixed(1);
          const labelPrefix = state.editingBookingId ? 'Đang sửa' : 'Đang chọn';
          previewHtml = `
            <div class="tt-preview-block ${previewConflict ? 'is-conflict' : ''}" style="top:${topPx}px;height:${heightPx}px">
              ${labelPrefix}: ${escapeHtml(startStr)}–${escapeHtml(endStr)}
            </div>
          `;
        }

        const dayBookings = state.bookings.filter(
          (b) => b.day_date === day.date && b.end_minutes > startOffsetMins
        );

        const eventsHtml = dayBookings
          .map((b) => {
            const visibleStart = Math.max(startOffsetMins, b.start_minutes);
            const topPx = (((visibleStart - startOffsetMins) / 60) * HOUR_HEIGHT).toFixed(1);
            const rawHeight = ((b.end_minutes - visibleStart) / 60) * HOUR_HEIGHT - 2;
            const heightPx = Math.max(22, rawHeight).toFixed(1);

            const isMine = b.user_id === state.user?.id;
            const isEditingThis = state.editingBookingId === b.id;
            const bg = isMine ? '#2563eb' : b.avatar_color || '#0891b2';
            const ownerLabel = b.room
              ? `${b.display_name} (${b.room})`
              : b.display_name;
            const tooltip = `${b.start_time} – ${b.end_time} | ${ownerLabel}${b.note ? ` | Ghi chú: ${b.note}` : ''}${isMine ? ' (Bấm để chỉnh sửa)' : ' (Đã khóa)'}`;

            return `
              <div
                class="tt-event ${isMine ? 'is-mine' : 'is-other'} ${isEditingThis ? 'is-editing' : ''}"
                style="top:${topPx}px;height:${heightPx}px;background:${escapeHtml(bg)}"
                data-event-id="${b.id}"
                title="${escapeHtml(tooltip)}"
              >
                <div class="tt-event-top">
                  <span class="tt-event-time">${escapeHtml(b.start_time)}–${escapeHtml(b.end_time)}</span>
                  ${
                    isMine
                      ? `<button type="button" class="tt-event-del" data-event-del="${b.id}" title="Xóa lịch này">×</button>`
                      : `<span aria-hidden="true" style="font-size:0.68rem">🔒</span>`
                  }
                </div>
                <div class="tt-event-owner">${escapeHtml(ownerLabel)}</div>
                ${b.note && rawHeight >= 46 ? `<div class="tt-event-note">${escapeHtml(b.note)}</div>` : ''}
              </div>
            `;
          })
          .join('');

        let nowLineHtml = '';
        if (day.isToday && state.week.currentMinutes >= startOffsetMins) {
          const nowTopPx = (
            ((state.week.currentMinutes - startOffsetMins) / 60) *
            HOUR_HEIGHT
          ).toFixed(1);
          nowLineHtml = `<div class="tt-now-line" style="top:${nowTopPx}px" title="Thời gian hiện tại"></div>`;
        }

        return `
          <div class="tt-day-col ${day.isToday ? 'is-today' : ''}">
            ${cellsHtml}
            ${previewHtml}
            ${eventsHtml}
            ${nowLineHtml}
          </div>
        `;
      })
      .join('');

    ttBody.innerHTML = timeColHtml + dayColsHtml;

    ttHeader.querySelectorAll('[data-head-day]').forEach((headEl) => {
      headEl.addEventListener('click', () => {
        const pickedDate = headEl.dataset.headDay;
        if (state.editingBookingId) cancelEditMode();
        daySelect.value = pickedDate;
        const suggested = suggestDefaultTimes(pickedDate);
        setStartTimeStr(suggested.start);
        setEndTimeStr(suggested.end);
        checkLiveConflict();
      });
    });

    ttBody.querySelectorAll('[data-slot-day]').forEach((slotEl) => {
      slotEl.addEventListener('click', () => {
        const pickedDate = slotEl.dataset.slotDay;
        const startMins = Number(slotEl.dataset.slotMins);
        handlePickSlot(pickedDate, startMins);
      });
    });

    ttBody.querySelectorAll('[data-event-del]').forEach((delBtn) => {
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = Number(delBtn.dataset.eventDel);
        const found = state.bookings.find((b) => b.id === id);
        if (found) handleDeleteBooking(found);
      });
    });

    ttBody.querySelectorAll('[data-event-id]').forEach((evEl) => {
      evEl.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = Number(evEl.dataset.eventId);
        const found = state.bookings.find((b) => b.id === id);
        if (!found) return;

        if (found.user_id === state.user?.id) {
          startEditBooking(found);
          showToast('Đang chỉnh sửa lịch của bạn — đổi giờ bên trái rồi bấm Lưu!');
        } else {
          const who = found.room
            ? `${found.display_name} (${found.room})`
            : found.display_name;
          showToast(
            `🔒 Khung giờ ${found.start_time}–${found.end_time} đã được ${who} đăng ký.`
          );
        }
      });
    });
  }

  refreshBtn.addEventListener('click', () => {
    loadSchedule({ setDefaults: false });
    showToast('Đã cập nhật thời khóa biểu mới nhất.');
  });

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
