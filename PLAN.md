# Plan: Ô Gì Đây? (quiz realtime chạy local)

Trạng thái: **xong phần code của cả 6 giai đoạn; còn chờ thử trên điện thoại thật, VoiceOver và Firefox** · Cập nhật: 2026-12-17

## 1. Mục tiêu và phạm vi

Host chạy app trên máy tính và chiếu lên màn hình chung. Người chơi dùng điện thoại cùng Wi-Fi, quét QR hoặc nhập PIN để vào.

| Hạng mục | Quyết định |
|---|---|
| Người chơi | 50 người mỗi phòng, test tải ở mức 100 |
| Host | Một host, đăng nhập bằng mật khẩu |
| Loại câu hỏi | Trắc nghiệm 2-4 đáp án (một đáp án đúng), đúng/sai |
| Ngôn ngữ | Tiếng Việt |
| Internet | Không cần khi chạy; font, ảnh, âm thanh đều nằm trong app |

**Chưa làm trong MVP:** nhiều tài khoản, chơi qua internet, team mode, nhập file Excel (.xlsx), ảnh trong đáp án, AI tạo câu hỏi, thống kê nâng cao, khôi phục trận đang chơi khi server tắt.

## 2. Kiến trúc

```text
Máy host ── http://localhost:3000/host ──┐
                                         ├── Node 24: Hono + Socket.IO ── SQLite
Điện thoại ── http://<IP-LAN>:3000 ──────┘         │                      data/uploads
                                                   └── Trạng thái trận trong RAM
```

- Một process Node phục vụ trang web, API và realtime.
- Frontend có hai entry riêng: **player** (thật nhẹ) và **host** (đầy đủ tính năng).
- Trận đang chơi nằm trong RAM. Kết quả được ghi vào SQLite sau mỗi câu.

### Phiên bản

Đã đối chiếu yêu cầu engine và peer dependency trên npm ngày 2026-12-16.

| Gói | Phiên bản | Ghi chú |
|---|---|---|
| Node | 24 LTS | Máy đã có 24.23.0: `nvm use 24` |
| TypeScript | **6.0.3** | Không dùng 7.0.2: `svelte-check` yêu cầu 6.x hoặc từ 7.1 |
| Svelte / Vite | 5.61 / 8.4 | |
| Hono / node-server | 5.0 / 2.1 | |
| Socket.IO | 4.8 | Cả server và client |
| better-sqlite3 / Drizzle | 13.2 / 0.45 | |
| Zod | 4.6 | Schema dùng chung hai phía |
| Vitest / Playwright / axe | 5.1 / 1.66 / 4.14 | |

Server chạy TypeScript trực tiếp bằng Node 24, không cần bước build riêng.

### Cấu trúc thư mục

```text
src/
  shared/         schema Zod, type của event, hằng số
  server/
    main.ts       khởi động, cấu hình mạng
    http/         auth, quiz, upload, security headers
    realtime/     socket host và player
    game/         engine thuần: state machine, tính điểm
    db/           schema, migration, truy vấn
  client/
    player/       nhập PIN, chờ, trả lời, kết quả
    host/         thư viện quiz, trình soạn, màn hình chiếu
    ui/           component dùng chung
    styles/       tokens, base, motion
tests/            unit, integration, e2e, load
data/             SQLite và ảnh upload (không commit)
```

## 3. Luồng game

```text
lobby → intro (3s) → answering → reveal ─┬→ leaderboard → intro (câu tiếp)
                                         └→ podium → ended   (sau câu cuối)
```

Câu cuối vào thẳng podium để bảng xếp hạng không lộ trước người thắng.

Server là nguồn dữ liệu duy nhất. `game/` không phụ thuộc mạng hay database, và nhận đồng hồ từ bên ngoài để test được.

### Luật

- **Điểm:** trả lời đúng nhận `round(1000 × (1 − t / T / 2))`, tức từ 1000 xuống 500. Sai hoặc không trả lời được 0. Mỗi câu có hệ số x1, x2 hoặc x3 nhân vào điểm này.
- **Thời gian `t`:** tính theo lúc server nhận đáp án. Không tin giờ do client gửi.
- **Hết câu:** khi hết giờ, khi mọi người đang kết nối đã trả lời, hoặc khi host bỏ qua. Một người rớt mạng không tự làm câu kết thúc, để họ kịp quay lại.
- **Bù trễ:** nhận đáp án tới 300 ms sau khi hết giờ, tính như trả lời ở giây cuối.
- **Trả lời:** một lần mỗi câu. Gửi lại do mạng chập chờn không bị tính hai lần.
- **Cài đặt trận:** chỉnh ở phòng chờ: thời gian trả lời, đếm ngược trước câu, tự chuyển câu, bảng xếp hạng, trộn câu và đáp án. Chỉ giữ trong RAM, nhớ cho phòng sau tới khi server tắt.
- **Tự chuyển câu:** mặc định bật: đáp án 6 giây, bảng xếp hạng 5 giây. Host tạm dừng hoặc bấm để đi nhanh hơn. Podium luôn chờ host.
- **Podium:** người đồng hạng đứng chung một bục; 0 điểm thì không lên bục. Host và điện thoại công bố theo cùng giờ server.
- **Đồng điểm:** tổng thời gian trả lời đúng ngắn hơn xếp trên.
- **Mất kết nối:** người chơi giữ nguyên điểm và vào lại bằng token phiên.
- **Host mất kết nối:** câu hiện tại chạy hết giờ, sau đó trận chờ host quay lại, kể cả khi bật tự chuyển câu.

### Event Socket.IO

| Hướng | Event | Nội dung |
|---|---|---|
| Player → server | `join` | PIN, nickname; trả về token phiên |
| Player → server | `answer` | ID câu, ID đáp án; có ack |
| Host → server | `command` | create, settings, advance, pause, lock, kick, end |
| Server → client | `state` | Toàn bộ trạng thái theo vai trò; gửi cho host tối đa 10 lần/giây |
| Server → player | `bye` | Phòng hết hạn, bị mời ra, hoặc đã mở ở nơi khác |
| Cả hai | `clock` | Đồng bộ giờ và kiểm tra kết nối còn sống |

Host dùng namespace `/host`, người chơi dùng `/play`. Chỉ chạy WebSocket. Token vào lại phòng gửi khi bắt tay. `advance` kèm số bước hiện tại để bấm đúp không nhảy hai màn hình.

Khi kết nối lại, client nhận một snapshot đầy đủ thay vì phát lại các event cũ. Snapshot trong `intro` và `answering` **không chứa đáp án đúng**.

### Dữ liệu

- `quizzes`: câu hỏi và đáp án nằm trong một cột JSON, vì luôn đọc và lưu nguyên bộ; có `revision` để hai tab không ghi đè nhau
- `games`, `game_players`, `game_answers`: ghi sau mỗi câu
- Ảnh là file WebP trong `data/uploads`; ảnh không còn dùng được dọn khi khởi động
- `host_credentials`, `host_sessions`

Mỗi trận lưu một bản sao của quiz, nên sửa quiz sau đó không làm sai lịch sử.

## 4. Thiết kế giao diện

### Hướng hình ảnh: "In lụa hội chợ"

Nền giấy sáng, viền mực đậm, mảng màu phẳng, bóng đổ cứng và hình khối lớn. Phong cách này đọc rõ trên máy chiếu trong phòng sáng và có nét riêng, không giống Kahoot. Tên app: **Ô Gì Đây?** (repo `ogiday`); "ô" vừa là ô đáp án, vừa là tiếng ngạc nhiên. Logo sẽ chọn sau.

### Màu đáp án

Mỗi đáp án luôn có **màu + hình + chữ**.

| Token | OKLCH | Hình | Tương phản với chữ mực |
|---|---|---|---|
| `--coral` | `0.72 0.16 30` | Ngọn lửa | 6.2:1 |
| `--sun` | `0.86 0.16 90` | Mặt trời | 10.8:1 |
| `--mint` | `0.79 0.13 165` | Chiếc lá | 9.0:1 |
| `--sky` | `0.76 0.11 240` | Giọt nước | 7.8:1 |
| `--paper` | `0.97 0.012 85` | Nền | 15.2:1 |
| `--ink` | `0.24 0.04 275` | Chữ, viền | |

Bốn màu đáp án chỉ đạt 1.4-2.4:1 so với nền giấy, vì vậy ô đáp án **bắt buộc có viền mực**. Trạng thái đúng/sai có màu riêng (`0.45 0.11 155` và `0.48 0.17 27`) và luôn kèm biểu tượng cùng chữ.

### Chữ và bố cục

- Font tự host, có đủ dấu tiếng Việt: **Bricolage Grotesque** cho tiêu đề, **Be Vietnam Pro** cho nội dung.
- Cỡ chữ co giãn bằng `clamp()` và container query. Cỡ lớn nhất không quá 2,5 lần cỡ nhỏ nhất để vẫn zoom được.
- Điện thoại: đáp án chiếm phần lớn màn hình, nằm trong tầm ngón cái, chừa safe area.
- Máy chiếu: ưu tiên đọc được từ cuối phòng, có chế độ toàn màn hình.

### Màn hình

| Player | Host |
|---|---|
| Nhập PIN và nickname | Thiết lập mật khẩu, đăng nhập |
| Phòng chờ | Thư viện quiz |
| Chuẩn bị câu hỏi | Trình soạn quiz |
| Trả lời | Phòng chờ: QR, PIN, danh sách người chơi |
| Đã gửi đáp án | Câu hỏi, đồng hồ, số người đã trả lời |
| Đúng/sai, điểm, hạng | Phân bố đáp án, bảng xếp hạng |
| Kết quả chung cuộc | Podium |

Mỗi màn hình có đủ trạng thái loading, lỗi, trống và mất kết nối.

### Chuyển động

| Khoảnh khắc | Kỹ thuật |
|---|---|
| Đổi màn hình trên host | View Transitions |
| Bảng xếp hạng đổi chỗ | Di chuyển node DOM sẵn có + View Transitions |
| Chạm đáp án | Nút lún xuống ngay, không chờ server |
| Đồng hồ | Animation `transform`, đồng bộ theo giờ server |
| Podium | Canvas cho pháo giấy |

- Không chạy View Transition cấp trang khi ô đáp án xuất hiện trên điện thoại, vì nó **chặn thao tác chạm** trong lúc chạy.
- Với `prefers-reduced-motion`, bỏ di chuyển và pháo giấy, giữ đổi màu.
- Không nháy quá 3 lần/giây. Âm thanh có nút tắt.

## 5. Tiêu chuẩn

### Modern Web Guidance

Cài skill vào project ở giai đoạn 1 và tra guide trước khi làm từng phần:

| Phần | Guide |
|---|---|
| Nền tảng | `html`, `css`, `accessibility`, `performance`, `security` |
| Màn hình game | `same-document-transitions`, `dynamic-sort`, `motion`, `fluid-scaling` |
| Trình soạn | `forms`, `drag-and-drop`, `validate-input-after-interaction` |
| Hộp thoại | `animate-to-from-top-layer`, `light-dismiss-a-dialog` |

API chưa được hỗ trợ rộng, như `moveBefore()`, phải có fallback. Hỗ trợ hai phiên bản chính gần nhất của Chrome, Edge, Firefox và Safari.

### Accessibility: WCAG 2.2 AA

- Chơi và soạn quiz được hoàn toàn bằng bàn phím; kéo thả có thêm nút lên/xuống.
- Đổi màn hình thì focus chuyển tới tiêu đề mới.
- Trình đọc màn hình thông báo câu mới và kết quả, không đọc từng giây đồng hồ.
- Host chỉnh được thời gian mỗi câu, hoặc tắt giới hạn giờ. Khi tắt, mỗi câu đúng được 1000 điểm.

### Hiệu năng

| Chỉ số | Mục tiêu |
|---|---|
| JS trang player (gzip) | ≤ 100 KB |
| Phản hồi khi chạm | ≤ 100 ms |
| LCP trên điện thoại tầm trung, Wi-Fi | ≤ 1,5 s |
| Animation | 60fps |
| Server xử lý một đáp án (p95, 100 người) | ≤ 50 ms |

## 6. Bảo mật

| Rủi ro | Cách xử lý |
|---|---|
| Người chơi vào trang quản trị | Trang và API host mặc định chỉ mở từ `localhost`, và vẫn cần mật khẩu |
| Xem trước đáp án | Không gửi đáp án đúng trước `reveal` |
| Giả người chơi khác | Token ngẫu nhiên 256 bit, server chỉ lưu hash |
| Đoán PIN | PIN 6 số, giới hạn số lần thử, host khóa được phòng |
| Website khác gọi vào app | Kiểm tra `Origin` và danh sách `Host` hợp lệ (chống DNS rebinding) |
| XSS | Không dùng `{@html}`, CSP chặt, thử Trusted Types |
| Upload độc hại | Giới hạn 5 MB, kiểm tra nội dung, mã hóa lại sang WebP, không nhận SVG |
| Spam event | Zod cho mọi event, giới hạn kích thước và tần suất |
| Lộ mật khẩu | Hash bằng `scrypt`, cookie `HttpOnly` + `SameSite=Strict` |

**Rà soát giai đoạn 6** (2026-12-17):

- `pnpm audit` không có lỗ hổng. Test thêm gói tin Socket.IO dị dạng, kể cả event `error` và `disconnect` giả.
- Đăng xuất hay hết phiên thì tab host khác bị ngắt ở lần gửi trạng thái kế tiếp, không nhận thêm thông tin phòng.
- Docker: mọi kết nối mang địa chỉ NAT, nên trang host dùng cổng riêng `ADMIN_PORT`, chỉ publish ra `127.0.0.1`. Có test giả lập NAT: gọi bằng IP LAN nhưng ghi Host là `localhost` vẫn bị chặn ở cổng người chơi.
- Docker: cả phòng có thể chung một địa chỉ, nên giới hạn sai PIN nâng từ 10 lên 60 lần mỗi phút. Dò hết một triệu mã vẫn mất nhiều ngày.
- Container chạy bằng user thường, file hệ thống chỉ đọc, bỏ mọi capability.
- Bản sao lưu bỏ phiên đăng nhập, quyền file `0600`, thư mục `0700`.

**Giới hạn đã biết:**

- Người trong Wi-Fi có thể mở hàng nghìn kết nối hoặc chiếm chỗ bằng tên giả. Host khóa phòng và mời ra được, nhưng chưa giới hạn số kết nối theo địa chỉ, vì trong Docker cả phòng chung một địa chỉ.
- Cookie host gửi cho mọi app khác chạy trên `localhost` của máy, vì cookie không phân biệt cổng.
- Điện thoại kết nối bằng HTTP, nên người cùng Wi-Fi có thể nghe lén nickname, token và đáp án. Mật khẩu host không đi qua Wi-Fi khi dùng `localhost`. HTTPS là tùy chọn sau MVP vì điện thoại phải tin cậy chứng chỉ.

## 7. Các giai đoạn

### Giai đoạn 1: Nền tảng
- [x] pnpm, TypeScript, lint, test, `.nvmrc`
- [x] Khởi tạo git
- [x] Cài Modern Web Guidance
- [x] Hono, Vite, SQLite, migration
- [x] Mật khẩu host, session, security headers
- [x] Design tokens, font, component cơ bản

**Xong khi:** một lệnh chạy được app; đăng nhập được ở `localhost`; IP LAN không mở được trang host.

### Giai đoạn 2: Game engine
- [x] State machine, tính điểm, xếp hạng
- [x] Snapshot riêng cho host và player
- [x] Unit test cho luật và trường hợp biên

**Xong khi:** test chạy hết một trận không cần mạng, và chứng minh snapshot không lộ đáp án.

### Giai đoạn 3: Chơi realtime
- [x] Tạo phòng, PIN, QR, chọn địa chỉ LAN
- [x] Toàn bộ màn hình player và host, dùng quiz mẫu
- [x] Đồng bộ giờ, kết nối lại, kick, khóa phòng
- [ ] Chơi thử trên ba điện thoại thật

**Xong khi:** một host và ba điện thoại thật chơi hết trận; tắt Wi-Fi giữa chừng rồi vào lại vẫn giữ điểm.

**Đây là mốc đầu tiên chơi thử được.**

### Giai đoạn 4: Quản lý quiz
- [x] Bảng quiz và trận đấu; ghi kết quả sau mỗi câu
- [x] Tạo, sửa, xóa, nhân bản quiz
- [x] Sắp xếp câu hỏi, upload ảnh, tự lưu
- [x] Nhập câu hỏi từ CSV, có file mẫu và báo lỗi từng dòng
- [x] Xem trước, lịch sử trận và xuất CSV

**Xong khi:** tạo quiz có ảnh từ đầu rồi chơi được; thao tác được hoàn toàn bằng bàn phím.

### Giai đoạn 5: Hoàn thiện trải nghiệm
- [x] Chuyển cảnh, xếp hạng đổi chỗ, podium, pháo giấy, âm thanh, rung trên Android
- [x] Toàn màn hình, giữ màn hình host luôn sáng
- [x] Kiểm tra cỡ máy chiếu, laptop, điện thoại nhỏ, zoom 200%
- [x] Giảm chuyển động, kiểm tra axe
- [ ] Thử VoiceOver; đo 60fps và LCP trên điện thoại thật

**Xong khi:** đạt mục tiêu ở mục 5, axe không báo lỗi, đã thử VoiceOver.

### Giai đoạn 6: Kiểm tra và đóng gói
- [x] E2E trên Chromium và WebKit
- [ ] E2E trên Firefox: xem ghi chú bên dưới
- [x] Test tải 100 người, gồm kết nối lại đồng loạt
- [x] Rà soát bảo mật
- [x] Docker, backup/restore, README

**Xong khi:** mọi test đạt; người mới cài và mở được phòng chỉ với README.

Kết quả `pnpm test:load` trên MacBook, server và người chơi chung một máy:

| Đo | 100 người (p95) | 200 người (p95) | Mục tiêu |
|---|---|---|---|
| Xác nhận đáp án, mọi người gửi cùng lúc | 5,6 ms | 14,4 ms | ≤ 50 ms |
| Câu hỏi tới mọi máy | 2,9 ms | 7,6 ms | |
| Cả phòng rớt mạng rồi vào lại | 20 ms | 37 ms | |
| Cùng tải trang người chơi | 207 ms | 387 ms | |

Không ai mất điểm hay đáp án sau khi rớt mạng; lịch sử khớp điểm trên màn hình. Server dùng khoảng 500 MB RAM (phần lớn là lúc băm mật khẩu) và 2 giây CPU cho cả trận.

Đã thử như người mới: chép repo ra thư mục trống, làm theo README, chạy được ngay. `better-sqlite3` dùng bản dựng sẵn, không cần Python hay công cụ C++.

**Ghi chú E2E:**

- WebKit được chạy lại một lần nếu lỗi. Playwright 1.66 thỉnh thoảng giao chuột cho WebKit với tọa độ ngang sai (đo được x=1755 khi gửi x=44), làm khoảng 1/100 lần chạy bấm trượt. Khi tìm lỗi này đã sửa thêm: kéo câu hỏi không còn bôi đen chữ.
- Firefox: 13/14 test đạt ở lần chạy đầu. Test chơi trận lỗi chập chờn khoảng 1/5 lần: điện thoại hiện "Đã chốt" ngay, nhưng server nhận đáp án trễ 0,7-8 giây, nên màn host chưa kịp hiện "1/3". Đã loại trừ: trang bị hãm timer, axe mở trang phụ, chu kỳ ping. Chưa rõ do app hay do Firefox khi Playwright điều khiển. Cần thử bằng Firefox thật trên Android.
- Test lỗi giữa trận để lại phòng mở, làm các test sau trong cùng lượt chạy lỗi theo.

## 8. Rủi ro

| Rủi ro | Cách giảm |
|---|---|
| Wi-Fi công ty/khách chặn các thiết bị thấy nhau | Kiểm tra sớm ở giai đoạn 3; dự phòng bằng hotspot |
| macOS firewall chặn kết nối | Hướng dẫn trong README |
| Máy có nhiều IP (VPN, Docker), QR trỏ sai | Host chọn địa chỉ và thử trước |
| Docker không tự biết IP LAN của máy | Cấu hình qua biến môi trường; khuyên chạy trực tiếp bằng Node |
| Điện thoại tự khóa màn hình | Tự kết nối lại khi mở máy |
| CSP hoặc Trusted Types xung đột với Svelte | Bật từ giai đoạn 1 để phát hiện sớm |
