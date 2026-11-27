const VN_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Ho_Chi_Minh (UTC+7, không có DST)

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

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Chuyển một thời điểm thực tế sang các thành phần ngày giờ theo múi giờ Việt Nam (UTC+7).
 */
function toVietnamParts(now = new Date()) {
  const shifted = new Date(now.getTime() + VN_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    dayOfWeek: shifted.getUTCDay(), // 0 = CN, 1 = T2, ..., 6 = T7
    hours: shifted.getUTCHours(),
    minutes: shifted.getUTCMinutes(),
    seconds: shifted.getUTCSeconds(),
  };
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

/**
 * Tính thông tin tuần hiện tại (bắt đầu từ 00:00 Thứ Hai đến 24:00 Chủ Nhật theo giờ VN).
 */
function getWeekInfo(now = new Date()) {
  const vn = toVietnamParts(now);
  // Đổi sang chỉ số từ Thứ Hai = 0 ... Chủ Nhật = 6
  const mondayOffset = vn.dayOfWeek === 0 ? -6 : 1 - vn.dayOfWeek;
  const monday = addDaysUTC(vn.year, vn.month, vn.day, mondayOffset);
  const sunday = addDaysUTC(monday.year, monday.month, monday.day, 6);
  const nextMonday = addDaysUTC(monday.year, monday.month, monday.day, 7);

  // Thời điểm 00:00:00 Thứ Hai tuần kế tiếp theo giờ Việt Nam (quy ra UTC ms)
  const nextResetUtcMs =
    Date.UTC(nextMonday.year, nextMonday.month - 1, nextMonday.day, 0, 0, 0) - VN_OFFSET_MS;

  const todayYMD = formatYMD(vn.year, vn.month, vn.day);
  const currentMinutes = vn.hours * 60 + vn.minutes;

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

/**
 * Chuyển chuỗi "HH:MM" sang tổng số phút trong ngày.
 * Cho phép "24:00" hoặc "23:59" cho giờ kết thúc.
 */
function parseTimeToMinutes(timeStr, { allowEndOfDay = false } = {}) {
  if (typeof timeStr !== 'string') return null;
  const trimmed = timeStr.trim();
  if (allowEndOfDay && trimmed === '24:00') {
    return 1440;
  }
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

module.exports = {
  getWeekInfo,
  parseTimeToMinutes,
  minutesToTimeString,
};
