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
async function joinAs(newPhone: () => Promise<Page>, url: string, name: string): Promise<Page> {
  const page = await newPhone();
  watchProblems(page, problems);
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
  await expect(minh.getByText('Sao Thủy')).toBeVisible();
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
  await host.setViewportSize({ width: 1280, height: 720 });
  const { url } = await openRoom(host);
  const an = await joinAs(newPhone, url, 'An');
  await configure(host, async (dialog) => {
    await dialog.getByLabel('Thời gian trả lời').selectOption({ label: '60 giây' });
    await dialog.getByLabel('Tự chuyển câu').check();
    await dialog.getByRole('group', { name: 'Hiện đáp án trong' }).getByLabel('3 giây').check();
    await dialog.getByRole('group', { name: 'Hiện bảng xếp hạng' }).getByLabel('3 giây').check();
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
  await shot(host, 'host-intro');
  await an.getByRole('button', { name: 'Sao Thủy' }).tap();
  await expect(an.getByText('Chờ câu tiếp theo…')).toBeVisible();

  await host.getByRole('button', { name: 'Tạm dừng' }).press('Enter');
  await expect(host.getByRole('button', { name: 'Tiếp tục tự chuyển' })).toBeFocused();
  await host.waitForTimeout(3500);
  await expect(heading(an)).toHaveText('Trúng phóc!');
  await host.getByRole('button', { name: 'Tiếp tục tự chuyển' }).click();
  await expect(host.getByRole('button', { name: 'Tạm dừng' })).toBeVisible();
  await shot(host, 'host-auto');

  // Từ đây không ai bấm gì.
  await expect(heading(host)).toHaveText('Bảng xếp hạng');
  await expect(heading(host)).toHaveText('Bạch tuộc có ba trái tim.');
  await expect(an.getByRole('button', { name: 'Đúng' })).toBeVisible();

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
  await Promise.all([playing.goto(url), other.goto(url)]);
  await playing.getByLabel('Tên của bạn').fill('An');
  await playing.getByRole('button', { name: 'Vào chơi' }).click();
  await expect(heading(playing)).toHaveText('Vào phòng rồi!');

  await other.getByLabel('Mã PIN').fill(pin === '000000' ? '000001' : '000000');
  await other.getByLabel('Tên của bạn').fill('Bình');
  await other.getByRole('button', { name: 'Vào chơi' }).click();
  await expect(other.getByText('Không tìm thấy phòng với mã PIN này.')).toBeVisible();
  await playing.reload();
  await expect(heading(playing)).toHaveText('Vào phòng rồi!');
  await expect(host.getByRole('heading', { name: '1 người đã vào' })).toBeVisible();
  await expect(host.getByText('An', { exact: true })).toBeVisible();
});

test('server nhận lệnh vào phòng nhưng phản hồi bị mất: tải lại trang vẫn giữ đúng chỗ', async ({
  page: host,
  newPhone,
}) => {
  const { url } = await openRoom(host);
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
  await page.goto(url);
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
  await expect(host.getByRole('heading', { name: '1 người đã vào' })).toBeVisible();
  await expect(host.getByText('Vy')).toBeVisible();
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
