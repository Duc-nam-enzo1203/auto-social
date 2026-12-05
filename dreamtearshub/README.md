# MKT Manager

Quản lý KOC TikTok, đơn hàng ngoài, khiếu nại / tráo hàng và khách hàng cho đội Marketing. Next.js 16 + SQLite (Prisma).

## Cài đặt

Yêu cầu Node.js 20.19+ (khuyên dùng 22 hoặc 24).

```bash
npm install
npm run setup      # tạo database, tài khoản admin, phân loại KOC và ngày lễ / sale mặc định
npm run db:demo    # (tùy chọn) thêm dữ liệu demo: 2 tài khoản marketing, KOC, khách, đơn
npm run dev        # http://localhost:3000
```

Đăng nhập lần đầu: `admin` / `admin123` — đổi mật khẩu ngay ở mục **Đổi mật khẩu**.
Tài khoản demo: `lan.mkt`, `huy.mkt` / `mkt123`.

Chạy thật:

```bash
npm run build
npm start
```

## Cấu hình (`.env`)

| Biến | Ý nghĩa |
| --- | --- |
| `DATABASE_URL` | File SQLite, mặc định `file:./data/app.db` |
| `AUTH_SECRET` | Chuỗi ngẫu nhiên ≥ 32 ký tự để ký phiên đăng nhập |
| `CRON_SECRET` | Khóa cho `/api/cron/notify` |
| `INSECURE_COOKIE=1` | Chỉ đặt khi chạy `npm start` qua HTTP (không HTTPS) trong mạng nội bộ |
| `TZ` | Nên đặt `Asia/Ho_Chi_Minh` để ngày đơn / sinh nhật tính đúng múi giờ |

Toàn bộ dữ liệu (database + ảnh đại diện KOC) nằm trong thư mục `data/` — sao lưu thư mục này là đủ.

## Phân quyền

- **Admin**: toàn quyền, tạo tài khoản, phân quyền, khóa / xóa tài khoản (dữ liệu được chuyển cho tài khoản khác), cài đặt app và email, xem bảng xếp hạng tài khoản có nhiều khách nhất.
- **Marketing**: dùng đầy đủ KOC, đơn hàng, khách hàng; chỉ thấy khách, đơn và khiếu nại của chính mình. KOC và chiến dịch KOC dùng chung.

## Thông báo

App tự quét mỗi ngày một lần khi có người mở app: sinh nhật KOC / khách, ngày lễ, ngày sale và khách đạt chiến dịch. Nếu đã cấu hình SMTP ở **Cài đặt app**, tài khoản có email nhận thêm bản tổng hợp qua mail.

Để quét cả khi không ai mở app, gọi định kỳ (VD Task Scheduler / cron 7h sáng):

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/notify
```

## Tra cứu KOC

Nhập ID kênh, `@id` hoặc link TikTok (kể cả link rút gọn `vm.tiktok.com`) — app tự lấy tên, ảnh, follower, lượt thích, số video. Nếu TikTok chặn truy vấn, có thể nhập tay rồi bấm **Cập nhật từ TikTok** sau.

## Lệnh hữu ích

- `npm run db:studio` — xem / sửa trực tiếp database
- `npm run db:migrate` — áp dụng migration mới
