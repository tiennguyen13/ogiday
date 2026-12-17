# Ô Gì Đây?

Quiz realtime chạy trên máy của bạn. Người chơi vào bằng điện thoại cùng Wi-Fi. Lộ trình nằm trong [PLAN.md](PLAN.md).

**Hiện có:** soạn bộ câu hỏi có ảnh hoặc nhập từ CSV, chơi bằng điện thoại, xem lịch sử và xuất kết quả.

## Chạy

Cần Node 24.

```sh
nvm use            # đọc .nvmrc
corepack enable    # một lần, để có lệnh pnpm trong Node 24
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

Mọi thứ nằm trong thư mục `data/`: `quiz.sqlite` và ảnh trong `uploads/`. Muốn sao lưu thì tắt server rồi chép cả thư mục.

## Lệnh

| Lệnh | Việc |
|---|---|
| `pnpm start` | Build và chạy |
| `pnpm dev` | Phát triển trên máy này: http://localhost:5173/host (điện thoại cần dùng `pnpm start`), bộ giao diện ở `/kit.html` |
| `pnpm check` / `pnpm lint` | Kiểm tra type / code |
| `pnpm test` | Test luật chơi và server |
| `pnpm test:e2e` | Test trình duyệt; lần đầu chạy `pnpm exec playwright install chromium webkit`. Thêm `BROWSER=webkit` để thử nhân Safari |
| `pnpm db:generate` | Tạo migration sau khi sửa schema |
| `pnpm reset-password` | Xóa mật khẩu chủ phòng khi quên |

## Cấu hình (biến môi trường)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `PORT` | `3000` | Cổng |
| `DATA_DIR` | `data` | Nơi lưu SQLite |
| `EXTRA_HOSTS` | | Tên máy bổ sung được phép, cách nhau bằng dấu phẩy |
| `ALLOW_LAN_HOST` | | Đặt `1` để mở trang host từ máy khác. Mật khẩu sẽ đi qua Wi-Fi không mã hóa |

## Không vào được từ điện thoại?

- Cho phép Node nhận kết nối khi macOS hỏi, hoặc trong System Settings → Network → Firewall.
- Máy có nhiều mạng (VPN, Docker): đổi địa chỉ ngay dưới mã PIN ở phòng chờ.
- Wi-Fi khách thường chặn các thiết bị thấy nhau. Hãy thử mạng khác hoặc hotspot.
