# 🧺 Website Quản Lý Lịch Giặt Đồ Chung (Phòng Trọ)

Ứng dụng web giúp các thành viên ở trọ chung đăng ký khung giờ sử dụng máy giặt trong tuần, tránh trùng lịch và tự động làm mới vào đầu mỗi tuần.

🌐 **Link truy cập trực tuyến 24/7:** https://lich-giat-do.anhtrinh0502.workers.dev

## ✨ Tính năng chính

- **Tài khoản & mật khẩu riêng**: Mỗi người tạo tài khoản (tên đăng nhập, mật khẩu, tên hiển thị, số phòng) và đăng nhập để sử dụng.
- **Chọn giờ bắt đầu – kết thúc linh hoạt**: Tự do chọn khung giờ bất kỳ trong ngày; hệ thống tự động chặn nguyên tử (atomic) nếu trùng hoặc chồng lấn với giờ người khác đã đặt.
- **Chỉnh sửa & hủy lịch cá nhân**: Sau khi đăng nhập, bạn có thể đổi giờ, sửa ghi chú hoặc xóa các lượt giặt do chính mình đăng ký (không ai sửa/xóa được lịch của người khác).
- **Tự động đồng bộ**: Màn hình tự động cập nhật lịch mới nhất của cả phòng trọ.
- **Tự động reset mỗi tuần mới**: Đúng **00:00 Thứ Hai hàng tuần** (giờ Việt Nam `UTC+7`), hệ thống tự động xóa sạch lịch tuần cũ bằng Cron Trigger để mọi người đăng ký lại từ đầu.

## ☁️ Hạ tầng Cloud (Chạy online 24/7 kể cả khi tắt máy tính)

- **Backend & Hosting**: Cloudflare Workers (`lich-giat-do`)
- **Cơ sở dữ liệu**: Cloudflare D1 SQLite (`lich-giat-do-db`)
- **Lịch tự động xóa đầu tuần**: Cloudflare Cron Trigger (`0 17 * * SUN` UTC = `00:00` Thứ Hai giờ VN)

Khi chỉnh sửa code sau này và muốn cập nhật lên bản online:

```bash
npm run deploy
```

## 💻 Chạy thử trên máy cá nhân (Local)

Yêu cầu: **Node.js >= 22.5** (khuyến nghị Node.js 24).

```bash
npm start
```

Chạy kiểm thử tự động:

```bash
npm test
```

## 📦 Đẩy code lên GitHub

1. Tạo một repository mới (trống) trên [GitHub](https://github.com/new).
2. Chạy lệnh sau trong thư mục dự án (thay bằng link repo của bạn):

```bash
git remote add origin https://github.com/anhtrinh0502-hash/dang-ki-giat-do.git
git branch -M main
git push -u origin main
```
