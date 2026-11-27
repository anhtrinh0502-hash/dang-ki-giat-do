# 🧺 Website Quản Lý Lịch Giặt Đồ Chung (Phòng Trọ)

Ứng dụng web giúp các thành viên ở trọ chung đăng ký khung giờ sử dụng máy giặt trong tuần, tránh trùng lịch và tự động làm mới vào đầu mỗi tuần.

## ✨ Tính năng chính

- **Tài khoản & mật khẩu riêng**: Mỗi người tạo tài khoản (tên đăng nhập, mật khẩu, tên hiển thị, số phòng) và đăng nhập để sử dụng.
- **Chọn giờ bắt đầu – kết thúc linh hoạt**: Tự do chọn khung giờ bất kỳ trong ngày; hệ thống tự động chặn nếu trùng hoặc chồng lấn với giờ người khác đã đặt.
- **Chỉnh sửa & hủy lịch cá nhân**: Sau khi đăng nhập, bạn có thể đổi giờ, sửa ghi chú hoặc xóa các lượt giặt do chính mình đăng ký (không ai sửa/xóa được lịch của người khác).
- **Cập nhật trực tiếp (Real-time)**: Khi có người vừa đặt hoặc đổi lịch, màn hình của mọi người đang mở web sẽ tự cập nhật ngay.
- **Tự động reset mỗi tuần mới**: Đúng **00:00 Thứ Hai hàng tuần** (theo giờ Việt Nam `UTC+7`), toàn bộ lịch cũ tự động được xóa sạch để mọi người đăng ký lại từ đầu.

## 🚀 Cách chạy trên máy (hoặc chia sẻ qua Wi-Fi phòng trọ)

Yêu cầu: **Node.js >= 22.5** (khuyến nghị Node.js 24, sử dụng trực tiếp SQLite tích hợp sẵn của Node mà không cần cài thêm phần mềm ngoài).

```bash
npm start
```

- Mở trình duyệt tại: `http://localhost:3000`
- Nếu muốn mọi người cùng Wi-Fi phòng trọ truy cập bằng điện thoại, chỉ cần gửi đường link `http://192.168.x.x:3000` hiện sẵn trên cửa sổ terminal khi chạy lệnh `npm start`.

Chạy kiểm thử tự động:

```bash
npm test
```

## 📦 Đẩy code lên GitHub

1. Tạo một repository mới (trống) trên [GitHub](https://github.com/new).
2. Chạy lệnh sau trong thư mục dự án (thay bằng link repo của bạn):

```bash
git remote add origin https://github.com/<ten-tai-khoan>/<ten-repo>.git
git branch -M main
git push -u origin main
```

## ☁️ Đưa web lên mạng miễn phí (truy cập mọi nơi bằng 4G/Wi-Fi)

Dự án đã cấu hình sẵn file `render.yaml` và `.node-version`:

1. Đẩy code lên GitHub.
2. Đăng nhập [Render.com](https://render.com) hoặc [Railway.app](https://railway.app) bằng tài khoản GitHub.
3. Chọn **New +** → **Web Service** → chọn repository này → bấm **Deploy**.
4. Gửi đường link web vừa tạo cho nhóm chat phòng trọ để mọi người tạo tài khoản và đăng ký giờ giặt!
