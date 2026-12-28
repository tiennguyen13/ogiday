import { expect, type Locator, type Page } from '@playwright/test';
import { expectAccessible, shot, signIn, test, watchProblems } from './host.ts';

const problems: string[] = [];
test.beforeEach(() => void (problems.length = 0));
test.afterEach(() => expect(problems).toEqual([]));

const heading = (page: Page) => page.getByRole('heading', { level: 1 });

async function openRoom(page: Page): Promise<{ pin: string; url: string }> {
  watchProblems(page, problems);
  await signIn(page);
  const addSample = page.getByRole('button', { name: 'Thêm bộ mẫu' });
  const open = page.getByRole('button', { name: 'Mở phòng với Khởi động' }).first();
  await expect(addSample.or(open)).toBeVisible();
  if (await addSample.isVisible()) await addSample.click();
  await open.click();
  await expect(heading(page)).toContainText('Mã PIN');
  const pin = (await page.locator('.pin').textContent()) ?? '';
  const address = await page.locator('.url').textContent();
  return { pin, url: `http://${address}/?pin=${pin}` };
}

/** Mỗi người chơi là một điện thoại riêng, vào qua địa chỉ LAN thật trong mã QR. */
async function joinAs(newPhone: () => Promise<Page>, url: string, name: string, logs = problems): Promise<Page> {
  const page = await newPhone();
  watchProblems(page, logs);
  await page.goto(url);
  await page.getByLabel('Tên của bạn').fill(name);
  await page.getByRole('button', { name: 'Vào chơi' }).tap();
  await expect(heading(page)).toHaveText('Vào phòng rồi!');
  return page;
}

/** Mở bảng cài đặt ở phòng chờ, chỉnh rồi áp dụng. */
async function configure(host: Page, change: (dialog: Locator) => Promise<void>): Promise<void> {
  await host.getByRole('button', { name: 'Cài đặt' }).click();
  const dialog = host.getByRole('dialog', { name: 'Cài đặt trận' });
  await change(dialog);
  await dialog.getByRole('button', { name: 'Áp dụng' }).click();
  await expect(dialog).toBeHidden();
}

test('một host và ba điện thoại chơi hết trận', async ({ page: host, newPhone }) => {
  test.setTimeout(90_000);
  await host.setViewportSize({ width: 1440, height: 900 });
  const { pin, url } = await openRoom(host);
  await configure(host, (dialog) => dialog.getByLabel('Tự chuyển câu').uncheck());
  const main = (name: string) => host.getByRole('contentinfo').getByRole('button', { name });

  const lan = await joinAs(newPhone, url, 'Lan');
  const minh = await joinAs(newPhone, url, 'Minh');
  const huong = await joinAs(newPhone, url, 'Hương');
  await expect(host.getByRole('heading', { name: '3 người đã vào' })).toBeVisible();
  await expectAccessible(host);
  await expectAccessible(lan);
  await shot(host, 'host-lobby');

  // Câu 1: Lan đúng, Minh sai, Hương đúng.
  await main('Bắt đầu').click();
  await expect(heading(lan)).toHaveText('Hành tinh nào gần Mặt Trời nhất?');
  await expect(lan.getByRole('button', { name: 'Sao Thủy' })).toBeVisible();
  await expect(heading(lan)).toBeFocused();
  await lan.waitForTimeout(500);
  await shot(host, 'host-answering');
  await shot(lan, 'player-answering');
  await expectAccessible(host);
  await expectAccessible(lan);
  await lan.getByRole('button', { name: 'Sao Thủy' }).tap();
  await expect(lan.getByText('Đã chốt!')).toBeVisible();
  await expect(lan.getByRole('button', { name: 'Sao Kim' })).toBeDisabled();
  await shot(lan, 'player-locked');
  await expect(host.getByText('1/3')).toBeVisible();
  await minh.getByRole('button', { name: 'Sao Kim' }).tap();
  await huong.getByRole('button', { name: 'Sao Thủy' }).tap();

  await expect(heading(lan)).toHaveText('Trúng phóc!');
  await expect(heading(minh)).toHaveText('Trật lất!');
  await expect(minh.getByText('Đáp án đúng:', { exact: false })).toContainText('Sao Thủy');
  await expect(host.getByText('✓ Đúng')).toBeVisible();
  await expectAccessible(host);
  await expectAccessible(lan);
  await expectAccessible(minh);
  await shot(host, 'host-reveal');
  await shot(lan, 'player-correct');
  await shot(minh, 'player-wrong');

  await main('Xem bảng xếp hạng').click();
  await expect(heading(host)).toHaveText('Bảng xếp hạng');
  await expect(heading(minh)).toHaveText('Hạng 3/3');
  await expectAccessible(host);
  await shot(host, 'host-leaderboard');

  // Câu 2: Lan rời trang giữa câu rồi quay lại, vẫn giữ điểm và trả lời được.
  await main('Câu tiếp theo').click();
  await expect(lan.getByRole('button', { name: 'Đúng' })).toBeVisible();
  await lan.goto('about:blank');
  await lan.goto(url);
  await lan.getByRole('button', { name: 'Đúng' }).tap();
  // Host tải lại trang giữa câu cũng không mất trận.
  await host.reload();
  await expect(heading(host)).toHaveText('Bạch tuộc có ba trái tim.');
  await minh.getByRole('button', { name: 'Đúng' }).tap();
  await huong.getByRole('button', { name: 'Sai' }).tap();
  await expect(heading(lan)).toHaveText('Trúng phóc!');

  // Ba câu còn lại: host tự kết thúc câu.
  for (let number = 3; number <= 5; number++) {
    await main('Xem bảng xếp hạng').click();
    await main('Câu tiếp theo').click();
    await main('Bỏ qua đếm ngược').click();
    await main('Kết thúc câu này').click();
  }
  await expect(heading(lan)).toHaveText('Chưa kịp chốt!');
  await main('Công bố kết quả').click();
  await expect(heading(host)).toHaveText('Lên bục nào!');
  await expect(host.getByRole('listitem').first()).toContainText('Lan');
  await expect(heading(lan)).toHaveText('Hạng 1/3');
  await expectAccessible(host);
  await shot(host, 'host-podium');

  await main('Đóng phòng').click();
  await expect(heading(host)).toHaveText('Bộ câu hỏi');
  await lan.getByRole('button', { name: 'Vào phòng khác' }).tap();
  await expect(lan.getByLabel('Mã PIN')).toBeVisible();
  expect(pin).toMatch(/^\d{6}$/);
});

test('tự chuyển câu theo cài đặt, tạm dừng và chạy tiếp', async ({ page: host, newPhone }) => {
  test.setTimeout(60_000);
  await host.addInitScript(() => {
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    document.startViewTransition = (update) => {
      document.documentElement.dataset.pageTransition = 'true';
      return start(update);
    };
  });
  await host.setViewportSize({ width: 1280, height: 720 });
  const { url } = await openRoom(host);
  const an = await joinAs(newPhone, url, 'An');
  await configure(host, async (dialog) => {
    await dialog.getByLabel('Thời gian trả lời').selectOption({ label: '60 giây' });
    await dialog.getByLabel('Tự chuyển câu').check();
    await dialog.getByRole('group', { name: 'Hiện đáp án trong' }).getByLabel('3 giây').press('Space');
    await dialog.getByRole('group', { name: 'Hiện bảng xếp hạng' }).getByLabel('3 giây').press('Space');
    await expectAccessible(host);
    await shot(host, 'host-settings');
  });

  // Hủy thì không lưu thay đổi.
  await host.getByRole('button', { name: 'Cài đặt' }).click();
  const dialog = host.getByRole('dialog', { name: 'Cài đặt trận' });
  await expect(dialog.getByLabel('Thời gian trả lời')).toHaveValue('60');
  await dialog.getByLabel('Tự chuyển câu').uncheck();
  await dialog.getByRole('button', { name: 'Hủy' }).click();

  await host.getByRole('button', { name: 'Bắt đầu' }).click();
  await expect(host.getByRole('timer')).toBeVisible();
  await expect(an.getByRole('timer')).toBeVisible();
  const titleY = () => host.locator('main h1').evaluate((title) => title.getBoundingClientRect().top);
  const introY = await titleY();
  const end = host.getByRole('dialog', { name: 'Kết thúc trận?' });
  const keepPlaying = end.getByRole('button', { name: 'Chơi tiếp' });
  const openEnd = () => host.getByRole('contentinfo').getByRole('button', { name: 'Kết thúc trận' }).click();
  await openEnd();
  await expect(keepPlaying).toBeFocused();
  await expect(host.locator('footer')).toContainText('Bỏ qua đếm ngược');
  await expect(host.locator('main')).toContainText('đã chốt', { timeout: 8000 });
  expect(await titleY()).toBeCloseTo(introY, 0);
  await expect(keepPlaying).toBeFocused();
  expect(await keepPlaying.evaluate((button) => {
    const rect = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  })).toBe(true);
  await expect(host.locator('html[data-page-transition]')).toHaveCount(0);
  await keepPlaying.click();
  await expect(end).toBeHidden();
  await an.getByRole('button', { name: 'Sao Thủy' }).tap();
  await expect(an.getByText('Chờ câu tiếp theo…')).toBeVisible();
  await expect.poll(titleY).toBeCloseTo(introY, 0);

  await host.getByRole('button', { name: 'Tạm dừng' }).press('Enter');
  await expect(host.getByRole('button', { name: 'Tiếp tục tự chuyển' })).toBeFocused();
  await host.waitForTimeout(3500);
  await expect(heading(an)).toHaveText('Trúng phóc!');
  await host.getByRole('button', { name: 'Tiếp tục tự chuyển' }).click();
  await expect(host.getByRole('button', { name: 'Tạm dừng' })).toBeVisible();
  await shot(host, 'host-auto');

  // Trận vẫn tự chuyển bên dưới, nhưng không chụp snapshot khi hộp thoại đang mở.
  await openEnd();
  await expect(keepPlaying).toBeFocused();
  await expect(host.locator('main h1')).toHaveText('Bảng xếp hạng');
  await expect(host.locator('main h1')).toHaveText('Bạch tuộc có ba trái tim.');
  await expect(an.getByRole('button', { name: 'Đúng' })).toBeVisible({ timeout: 8000 });
  await expect(keepPlaying).toBeFocused();
  await expect(host.locator('html[data-page-transition]')).toHaveCount(0);
  await keepPlaying.click();
  await expect(end).toBeHidden();

  await host.getByRole('button', { name: 'Kết thúc trận' }).click();
  await host.getByRole('dialog').getByRole('button', { name: 'Kết thúc trận' }).click();
  await expect(heading(host)).toHaveText('Bộ câu hỏi');
});

test('mời ra, khóa phòng, sai PIN và kết thúc sớm', async ({ page: host, newPhone }) => {
  const { url } = await openRoom(host);
  const an = await joinAs(newPhone, url, 'An');

  await host.getByRole('button', { name: 'Mời An ra' }).click();
  await expect(an.getByText('Chủ phòng đã mời bạn ra.')).toBeVisible();
  await expect(host.getByRole('heading', { name: 'Đang chờ người chơi…' })).toBeVisible();

  await host.getByRole('button', { name: 'Bắt đầu' }).click();
  await expect(host.getByText('Cần ít nhất một người chơi.')).toBeVisible();

  await host.getByRole('button', { name: 'Khóa phòng' }).click();
  await expect(host.getByRole('button', { name: 'Đang khóa phòng' })).toBeVisible();
  const join = an.getByRole('button', { name: 'Vào chơi' });
  // Đã ra khỏi phòng thì không cần giữ kết nối, nên không báo mất kết nối.
  await expect(an.getByText('Mất kết nối')).toBeHidden();
  await join.tap();
  await expect(an.getByText('Phòng đã khóa')).toBeVisible();

  await expect(an.getByRole('button', { name: 'Đổi mã PIN' })).toBeVisible();
  await expect(an.getByLabel('Mã PIN')).toBeHidden();
  await shot(an, 'player-qr');
  await an.getByRole('button', { name: 'Đổi mã PIN' }).tap();
  await expect(an.getByLabel('Mã PIN')).toBeFocused();
  await an.getByLabel('Mã PIN').fill('12');
  await join.tap();
  await expect(an.getByText('Mã PIN gồm 6 chữ số.')).toBeVisible();
  await expect(an.getByLabel('Mã PIN')).toBeFocused();
  await expectAccessible(an);
  await shot(an, 'player-join');

  await host.getByRole('button', { name: 'Kết thúc trận' }).click();
  const dialog = host.getByRole('dialog', { name: 'Kết thúc trận?' });
  await expectAccessible(host);
  await host.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await host.getByRole('button', { name: 'Kết thúc trận' }).click();
  await dialog.getByRole('button', { name: 'Kết thúc trận' }).click();
  await expect(heading(host)).toHaveText('Bộ câu hỏi');
});

test('phòng đã đóng thì tải lại trang không điền sẵn PIN cũ', async ({ page: host, newPhone }) => {
  const { pin, url } = await openRoom(host);
  const an = await joinAs(newPhone, url, 'An');
  await expect(an).toHaveURL(new RegExp(`[?&]pin=${pin}`));
  // Bình mất mạng trước khi nhận trạng thái kết thúc, nên chỉ biết qua token hết hạn.
  const offlineLogs: string[] = [];
  const binh = await joinAs(newPhone, url, 'Bình', offlineLogs);
  await binh.context().setOffline(true);

  await host.getByRole('button', { name: 'Kết thúc trận' }).click();
  await host.getByRole('dialog').getByRole('button', { name: 'Kết thúc trận' }).click();
  await expect(heading(host)).toHaveText('Bộ câu hỏi');

  await expect(heading(an)).toHaveText('Hạng 1/2');
  await expect(an).not.toHaveURL(/[?&]pin=/);
  await an.reload();
  await expect(an.getByRole('button', { name: 'Đổi mã PIN' })).toBeHidden();
  await expect(an.getByLabel('Mã PIN')).toHaveValue('');
  await binh.context().setOffline(false);
  await binh.reload();
  await expect(binh).not.toHaveURL(/[?&]pin=/);
  await expect(binh.getByLabel('Mã PIN')).toHaveValue('');
  // Khi mất mạng, Chromium báo ERR_INTERNET_DISCONNECTED còn Firefox báo không mở được websocket.
  const offlineNoise = /net::ERR_INTERNET_DISCONNECTED|can.t establish a connection to the server at ws:/;
  expect(offlineLogs.filter((message) => !offlineNoise.test(message))).toEqual([]);
});

test('laptop xếp đáp án như màn chiếu và chọn được bằng phím số', async ({
  page: host,
  newPhone,
  browserName,
}) => {
  const { url } = await openRoom(host);
  const laptop = await newPhone({ desktop: true });
  watchProblems(laptop, problems);
  await laptop.goto(url);
  await laptop.getByLabel('Tên của bạn').fill('An');
  await laptop.getByRole('button', { name: 'Vào chơi' }).click();
  await expect(heading(laptop)).toHaveText('Vào phòng rồi!');
  // Một điện thoại chưa trả lời, để câu hỏi còn mở sau khi laptop chốt.
  const phone = await joinAs(newPhone, url, 'Bình');
  await host.getByRole('button', { name: 'Bắt đầu' }).click();

  const kim = laptop.getByRole('button', { name: 'Sao Kim' });
  const thuy = laptop.getByRole('button', { name: 'Sao Thủy' });
  await expect(kim).toBeVisible();
  const [first, second] = [await kim.boundingBox(), await thuy.boundingBox()];
  if (!first || !second) throw new Error('Thiếu ô đáp án');
  // Hai đáp án đầu nằm cùng một hàng, như trên màn chiếu.
  expect(Math.abs(first.y - second.y)).toBeLessThan(2);
  expect(second.x).toBeGreaterThan(first.x + first.width / 2);
  await expect(thuy).toHaveAttribute('aria-keyshortcuts', '2');
  await expect(laptop.locator('kbd').first()).toBeVisible();
  // Firefox không giả lập được điện thoại thật nên vẫn báo có chuột.
  if (browserName !== 'firefox') await expect(phone.getByRole('button', { name: 'Sao Kim' }).locator('kbd')).toBeHidden();
  await expectAccessible(laptop);
  await shot(laptop, 'player-desktop');

  // Phím số dùng được ngay khi vào câu, dù focus đang ở tiêu đề.
  await expect(heading(laptop)).toBeFocused();
  await laptop.keyboard.press('2');
  await expect(thuy).toHaveAttribute('aria-pressed', 'true');
  await expect(laptop.getByText('Đã chốt! Chờ mọi người…')).toBeVisible();
  await expect(kim).toBeDisabled();
  // Đã chốt thì phím khác không đổi được đáp án.
  await laptop.keyboard.press('1');
  await expect(thuy).toHaveAttribute('aria-pressed', 'true');
  await expect(kim).toHaveAttribute('aria-pressed', 'false');
  await expect(host.getByText('1/2')).toBeVisible();

  // Công bố: laptop xem lại cả câu như màn chiếu, kèm kết quả của riêng mình.
  await phone.getByRole('button', { name: 'Sao Kim' }).tap();
  await expect(heading(laptop)).toHaveText('Trúng phóc!');
  const answers = laptop.getByRole('list', { name: 'Đáp án' });
  await expect(answers.getByRole('listitem').filter({ hasText: 'Sao Thủy' })).toContainText('✓ Đúng');
  await expect(answers.getByRole('listitem')).toHaveCount(4);
  await expectAccessible(laptop);
  // Điện thoại vẫn chỉ có thẻ kết quả gọn.
  await expect(heading(phone)).toHaveText('Trật lất!');
  await expect(phone.getByRole('list', { name: 'Đáp án' })).toBeHidden();
});

test('token hết hạn không xóa PIN từ QR của phòng đang mở', async ({ page: host, newPhone }) => {
  const { pin, url } = await openRoom(host);
  const phone = await newPhone();
  await phone.addInitScript(() => localStorage.setItem('ogiday.token', '9'.repeat(64)));
  await phone.goto(url);
  await expect(phone.getByText('Phòng trước đã đóng.', { exact: true })).toBeVisible();
  await expect(phone).toHaveURL(new RegExp(`[?&]pin=${pin}`));
  await expect(phone.getByRole('button', { name: 'Đổi mã PIN' })).toBeVisible();
  await phone.getByLabel('Tên của bạn').fill('Lan');
  await phone.getByRole('button', { name: 'Vào chơi' }).click();
  await expect(heading(phone)).toHaveText('Vào phòng rồi!');
});

test('mất mạng lúc chọn đáp án thì tự gửi khi có mạng lại', async ({ page: host, newPhone }) => {
  test.setTimeout(60_000);
  const { url } = await openRoom(host);

  // Chuyển tiếp WebSocket qua test để cắt được kết nối như khi mất Wi-Fi.
  const page = await newPhone({ desktop: true });
  let offline = false;
  let cut: () => Promise<void> = async () => undefined;
  await page.routeWebSocket(/socket\.io/, async (ws) => {
    if (offline) return ws.close();
    const server = ws.connectToServer();
    cut = async () => {
      await server.close();
      await ws.close();
    };
  });
  await page.goto(url);
  await page.getByLabel('Tên của bạn').fill('Tú');
  await page.getByRole('button', { name: 'Vào chơi' }).click();
  await expect(heading(page)).toHaveText('Vào phòng rồi!');
  await host.getByRole('button', { name: 'Bắt đầu' }).click();
  const answer = page.getByRole('button', { name: 'Sao Thủy' });
  await expect(answer).toBeVisible();

  offline = true;
  await cut();
  await expect(page.getByText('Mất kết nối')).toBeVisible();
  await answer.click();
  await expect(page.getByText('Sẽ gửi đáp án ngay khi có mạng.')).toBeVisible();
  await expect(host.getByText('0/1')).toBeVisible();

  offline = false;
  await expect(heading(page)).toHaveText('Trúng phóc!');
  await host.getByRole('button', { name: 'Kết thúc trận' }).click();
  await host.getByRole('dialog').getByRole('button', { name: 'Kết thúc trận' }).click();
  await expect(heading(page)).toHaveText('Hạng 1/1');
});

test('tab nhập sai PIN không làm mất chỗ của tab đang chơi', async ({ page: host, newPhone }) => {
  const { pin, url } = await openRoom(host);
  const playing = await newPhone({ desktop: true });
  const other = await playing.context().newPage();
  const staleLink = new URL(url);
  const wrongPin = pin === '000000' ? '000001' : '000000';
  staleLink.searchParams.set('pin', wrongPin);
  await Promise.all([playing.goto(url), other.goto(staleLink.href)]);
  await playing.getByLabel('Tên của bạn').fill('An');
  await playing.getByRole('button', { name: 'Vào chơi' }).click();
  await expect(heading(playing)).toHaveText('Vào phòng rồi!');

  // PIN cũ từ link: server báo không có phòng thì mở lại ô PIN, báo lỗi ngay tại đó.
  await expect(other.getByLabel('Mã PIN')).toBeHidden();
  await other.getByLabel('Tên của bạn').fill('Bình');
  await other.getByRole('button', { name: 'Vào chơi' }).click();
  await expect(other.getByLabel('Mã PIN')).toBeFocused();
  await expect(other.getByLabel('Mã PIN')).toHaveValue(wrongPin);
  await expect(other.getByLabel('Mã PIN')).toHaveAccessibleDescription(/Không tìm thấy phòng với mã PIN này\./);
  await playing.reload();
  await expect(heading(playing)).toHaveText('Vào phòng rồi!');
  await expect(host.getByRole('heading', { name: '1 người đã vào' })).toBeVisible();
  await expect(host.getByText('An', { exact: true })).toBeVisible();

  await other.getByLabel('Mã PIN').fill(pin);
  await other.getByRole('button', { name: 'Vào chơi' }).click();
  await expect(heading(other)).toHaveText('Vào phòng rồi!');
  await host.getByRole('button', { name: 'Mời Bình ra' }).click();
  await expect(other.getByText('Chủ phòng đã mời bạn ra.')).toBeVisible();
  await expect(other.locator('.room-pin strong')).toHaveText(pin);
});

test('server nhận lệnh vào phòng nhưng phản hồi bị mất: tải lại trang vẫn giữ đúng chỗ', async ({
  page: host,
  newPhone,
}) => {
  const { pin, url } = await openRoom(host);
  const staleLink = new URL(url);
  const stalePin = pin === '000000' ? '000001' : '000000';
  staleLink.searchParams.set('pin', stalePin);
  const page = await newPhone({ desktop: true });
  // Bỏ cả ACK lẫn trạng thái phòng, để điện thoại không biết mình đã vào. Chỉ token lưu trước khi
  // gửi mới giúp vào lại đúng chỗ.
  let blocking = true;
  let droppedAck = false;
  await page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer();
    let joinAck: string | undefined;
    ws.onMessage((message) => {
      const packet = /^42\/play,(\d+)\["join",/.exec(String(message));
      if (packet) joinAck = `43/play,${packet[1]}[`;
      server.send(message);
    });
    server.onMessage((message) => {
      const text = String(message);
      if (blocking && joinAck && text.startsWith(joinAck)) {
        droppedAck = true;
        return;
      }
      if (blocking && text.startsWith('42/play,["state",')) return;
      ws.send(message);
    });
  });
  await page.goto(staleLink.href);
  await page.getByRole('button', { name: 'Đổi mã PIN' }).click();
  await page.getByLabel('Mã PIN').fill(pin);
  await page.getByLabel('Tên của bạn').fill('Vy');
  await page.getByRole('button', { name: 'Vào chơi' }).click();
  await expect(host.getByRole('heading', { name: '1 người đã vào' })).toBeVisible();
  // Điện thoại chờ ACK 5 giây; chừa thêm thời gian cho timer và vẽ lại khi máy chạy test bận.
  await expect(page.getByText('Không kết nối được. Hãy kiểm tra Wi-Fi rồi thử lại.')).toBeVisible({
    timeout: 10_000,
  });
  expect(droppedAck).toBe(true);

  blocking = false;
  await page.reload();
  await expect(heading(page)).toHaveText('Vào phòng rồi!');
  await expect(page).toHaveURL(new RegExp(`[?&]pin=${pin}$`));
  await expect(host.getByRole('heading', { name: '1 người đã vào' })).toBeVisible();
  await expect(host.getByText('Vy')).toBeVisible();
  await host.getByRole('button', { name: 'Mời Vy ra' }).click();
  await expect(page.locator('.room-pin strong')).toHaveText(pin);
  await expect(page.getByLabel('Tên của bạn')).toHaveValue('Vy');
});

test('gói đáp án bị mất thì chờ xác nhận và chỉ gửi lại từng lượt', async ({ page: host, newPhone }) => {
  test.setTimeout(60_000);
  const { url } = await openRoom(host);

  // Kết nối vẫn mở và vẫn nhận tin từ server, chỉ có gói đáp án gửi đi là bị bỏ.
  const page = await newPhone({ desktop: true });
  let dropAnswers = false;
  let sent = 0;
  await page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      if (String(message).includes('"answer"')) {
        sent += 1;
        if (dropAnswers) return;
      }
      server.send(message);
    });
  });
  await page.goto(url);
  await page.getByLabel('Tên của bạn').fill('Vy');
  await page.getByRole('button', { name: 'Vào chơi' }).click();
  await expect(heading(page)).toHaveText('Vào phòng rồi!');
  await host.getByRole('button', { name: 'Bắt đầu' }).click();
  const answer = page.getByRole('button', { name: 'Sao Thủy' });
  await expect(answer).toBeVisible();

  dropAnswers = true;
  await answer.click();
  await expect(page.getByText('Đang gửi…')).toBeVisible();
  await expect(page.getByText('Đã chốt!')).toBeHidden();
  // Hết hạn chờ xác nhận thì nói thật là chưa gửi được, và tự gửi lại.
  await expect(page.getByText('Chưa gửi được, đang tự gửi lại…')).toBeVisible({
    timeout: 10_000,
  });
  await expect(host.getByText('0/1')).toBeVisible();
  await expect(answer).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Sao Kim' })).toBeDisabled();

  // Sau khi nối lại, đã có một lần gửi đang chờ ACK. Chạm thêm không được gửi chồng.
  await expect.poll(() => sent).toBe(2);
  await answer.click({ clickCount: 3 });
  dropAnswers = false;
  await expect(heading(page)).toHaveText('Trúng phóc!', { timeout: 10_000 });
  expect(sent).toBe(3);
});
