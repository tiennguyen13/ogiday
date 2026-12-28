# Ô Gì Đây?

Quiz realtime chạy trên máy của bạn. Người chơi vào bằng điện thoại cùng Wi-Fi. Lộ trình nằm trong [PLAN.md](PLAN.md).

**Hiện có:** soạn bộ câu hỏi có ảnh hoặc nhập từ CSV, chơi bằng điện thoại, xem lịch sử và xuất kết quả.

## Chạy

Cần [Node 24](https://nodejs.org). Không cần công cụ biên dịch nào khác. Nếu thích Docker, xem [phần dưới](#chạy-bằng-docker).

```sh
git clone https://github.com/tiennguyen13/ogiday.git
cd ogiday
nvm install        # bỏ qua nếu `node -v` đã là v24
corepack enable    # một lần, để có lệnh pnpm
pnpm install
pnpm start
```

Mở http://localhost:3000/host và đặt mật khẩu. Tạo bộ câu hỏi (hoặc bấm **Thêm bộ mẫu**), bấm **Mở phòng**, rồi cho mọi người quét mã QR bằng điện thoại cùng Wi-Fi.

Hai nút ở góc dưới bên trái để bật/tắt âm thanh và mở toàn màn hình. Âm thanh chỉ phát từ máy host.

Trước khi bắt đầu, bấm **Cài đặt** để chỉnh thời gian, đếm ngược, tự chuyển câu và trộn câu hỏi.

## Nhập câu hỏi từ CSV

Bấm **Nhập từ CSV** → **Tải file mẫu**. Mỗi dòng là một câu:

| Cột | Ghi gì |
|---|---|
| Câu hỏi | Tối đa 200 ký tự |
| Đáp án 1-4 | Ít nhất hai đáp án, tối đa 100 ký tự mỗi đáp án. Chỉ ghi "Đúng" và "Sai" thì thành câu đúng/sai |
| Đáp án đúng | Số thứ tự 1-4, chữ A-D, hoặc chép lại đáp án |
| Thời gian | Số giây từ 5 đến 240. Để trống là 20, ghi 0 là không giới hạn |
| Hệ số | 1, 2 hoặc 3 để nhân điểm câu đó. Để trống là 1 |

Trong Excel, hãy lưu với loại **CSV UTF-8** để không lỗi tiếng Việt. Nếu Excel mở file mà dồn hết vào một cột, dùng **Data → From Text/CSV**.

## Dữ liệu

Ảnh có nội dung cần mô tả để người dùng trình đọc màn hình vẫn chơi được. Nếu ảnh chỉ để minh họa và không cần thiết để trả lời, chọn **Ảnh chỉ để trang trí** trong trình soạn.

Mọi thứ nằm trong thư mục `data/`: `quiz.sqlite` và ảnh trong `uploads/`.

```sh
pnpm backup                                # tạo backups/2026-12-31-094500, chạy được khi server đang mở
pnpm restore backups/2026-12-31-094500     # phải tắt server trước
```

- `backup` chỉ chép ảnh mà bộ câu hỏi hoặc lịch sử tham chiếu. `restore` nâng cấp bản sao lưu trong thư mục tạm, kiểm tra dữ liệu câu hỏi và giải mã các ảnh WebP được tham chiếu. Trước khi thay dữ liệu, lệnh giữ bản chụp của cơ sở dữ liệu đích và các ảnh còn trên máy, kể cả khi hiện trạng đã thiếu ảnh. Nếu một ID ảnh trên máy đích có nội dung khác, lệnh dừng để giữ nguyên ảnh hiện có.
- Muốn chuyển sang máy khác thì chép thư mục sao lưu sang rồi chạy `pnpm restore`.
- Bản sao lưu có câu hỏi, tên người chơi và mật khẩu đã băm. Đừng để ở nơi công khai.
- Muốn lưu ra ổ khác: `pnpm backup /Volumes/USB`.

## Chạy bằng Docker

Chạy trực tiếp bằng Node đơn giản hơn. Dùng Docker khi không muốn cài Node. Máy cần trống khoảng 512 MB RAM: server thường dùng dưới 100 MB, nhưng mỗi lần đăng nhập cần thêm khoảng 130 MB trong chốc lát.

```sh
cp .env.example .env     # rồi ghi IP của máy này vào PUBLIC_HOST
docker compose up -d --build
```

Trang host ở **http://localhost:3001/host**, khác cổng với bản chạy bằng Node. Cổng này chỉ mở được từ chính máy chạy Docker; điện thoại dùng cổng 3000.

Docker không tự biết IP của máy. Đổi Wi-Fi thì sửa `PUBLIC_HOST` rồi chạy lại `docker compose up -d`.

Dữ liệu nằm trong volume `data`. `docker compose down` giữ lại dữ liệu, còn `docker compose down -v` **xóa hết**.

```sh
# Sao lưu, rồi chép ra thư mục backups/ trên máy
docker compose exec app node scripts/backup.ts
docker compose cp app:/data/backups .

# Khôi phục một bản đang có trong volume
docker compose stop
docker compose run --rm app node scripts/restore.ts /data/backups/2026-12-31-094500
docker compose up -d

# Quên mật khẩu
docker compose exec app node scripts/reset-password.ts
```

## Lệnh

| Lệnh | Việc |
|---|---|
| `pnpm start` | Build và chạy |
| `pnpm dev` | Phát triển trên máy này: http://localhost:5173/host (điện thoại cần dùng `pnpm start`), bộ giao diện ở `/kit.html` |
| `pnpm check` / `pnpm lint` | Kiểm tra type / code |
| `pnpm test` | Test luật chơi và server |
| `pnpm test:e2e` | Test trình duyệt, cổng 3210 (đổi bằng `E2E_PORT`); lần đầu chạy `pnpm exec playwright install chromium firefox webkit`. Thêm `BROWSER=firefox` hoặc `BROWSER=webkit` để đổi trình duyệt |
| `pnpm test:load` | Test tải 100 người, gồm cả phòng rớt mạng rồi vào lại. Đổi số người bằng `PLAYERS=200` |
| `pnpm backup` / `pnpm restore` | Sao lưu / khôi phục, xem [Dữ liệu](#dữ-liệu) |
| `pnpm db:generate` | Tạo migration sau khi sửa schema |
| `pnpm reset-password` | Xóa mật khẩu chủ phòng khi quên |

## Cấu hình (biến môi trường)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `PORT` | `3000` | Cổng |
| `DATA_DIR` | `data` | Nơi lưu SQLite và ảnh |
| `BACKUP_DIR` | `backups` | Nơi `pnpm backup` ghi vào |
| `PUBLIC_HOST` | IP tự dò | Địa chỉ ghi vào mã QR, cách nhau bằng dấu phẩy |
| `ADMIN_PORT` | | Cổng riêng cho trang host, dành cho Docker. Ai vào được cổng này đều được coi là đang ngồi ở máy host, nên đừng mở nó ra mạng |
| `EXTRA_HOSTS` | | Tên máy bổ sung được phép, cách nhau bằng dấu phẩy |
| `ALLOW_LAN_HOST` | | Đặt `1` để mở trang host từ máy khác. Mật khẩu sẽ đi qua Wi-Fi không mã hóa |

## Không vào được từ điện thoại?

- Cho phép Node nhận kết nối khi macOS hỏi, hoặc trong System Settings → Network → Firewall.
- Máy có nhiều mạng (VPN, Docker): đổi địa chỉ ngay dưới mã PIN ở phòng chờ.
- Wi-Fi khách thường chặn các thiết bị thấy nhau. Hãy thử mạng khác hoặc hotspot.
