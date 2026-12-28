import { expect, type Page } from '@playwright/test';
import sharp from 'sharp';
import { DEFAULT_SETTINGS, type Question } from '../../src/shared/game.ts';
import { newQuestion } from '../../src/shared/quiz.ts';
import { expectAccessible, shot, signIn, test, watchProblems } from './host.ts';

const problems: string[] = [];
test.beforeEach(() => void (problems.length = 0));
test.afterEach(() => expect(problems).toEqual([]));

const heading = (page: Page) => page.getByRole('heading', { level: 1 });

function question(text: string, options: string[], imageId?: string): Question {
  const q = newQuestion();
  q.text = text;
  q.options = q.options.slice(0, options.length).map((o, i) => ({ ...o, text: options[i] ?? '' }));
  q.correctId = q.options[0]?.id ?? '';
  q.timeLimit = 120;
  q.image = imageId ? { id: imageId, alt: 'Ảnh thử' } : null;
  return q;
}

/** Tạo bộ câu hỏi qua API, mở phòng, và tắt tự chuyển câu để test không phụ thuộc thời gian. */
async function open(host: Page, title: string, questions: Question[]): Promise<string> {
  await host.evaluate(
    (quiz) => fetch('/api/host/quizzes', { method: 'POST', body: JSON.stringify(quiz) }),
    { title, questions },
  );
  await host.reload();
  await host.getByRole('button', { name: `Mở phòng với ${title}`, exact: true }).first().click();
  await host.getByRole('button', { name: 'Cài đặt' }).click();
  const dialog = host.getByRole('dialog', { name: 'Cài đặt trận' });
  await dialog.getByLabel('Tự chuyển câu').uncheck();
  await dialog.getByLabel('Thời gian trả lời').selectOption({ label: 'Theo từng câu hỏi' });
  await dialog.getByRole('button', { name: 'Áp dụng' }).click();
  await expect(dialog).toBeHidden();
  expect(DEFAULT_SETTINGS.introSeconds).toBe(3);
  const pin = await host.locator('.pin').textContent();
  return `http://${await host.locator('.url').textContent()}/?pin=${pin}`;
}

async function join(phone: Page, url: string, name: string): Promise<Page> {
  watchProblems(phone, problems);
  await phone.goto(url);
  await phone.getByLabel('Tên của bạn').fill(name);
  await phone.getByRole('button', { name: 'Vào chơi' }).click();
  await expect(heading(phone)).toHaveText('Vào phòng rồi!');
  return phone;
}

const main = (host: Page, name: string) => host.getByRole('contentinfo').getByRole('button', { name });

async function endGame(host: Page): Promise<void> {
  await main(host, 'Kết thúc trận').click();
  await host.getByRole('dialog').getByRole('button', { name: 'Kết thúc trận' }).click();
  await expect(heading(host)).toHaveText('Bộ câu hỏi');
}

const overflowX = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const overflowY = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);

test('đổi hạng, podium và âm thanh', async ({ page: host, newPhone }) => {
  test.setTimeout(60_000);
  // Đếm số nốt được phát, vì không thể nghe trong test.
  await host.addInitScript(() => {
    const counter = { notes: 0 };
    Object.assign(window, { counter });
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when) {
      counter.notes += 1;
      start.call(this, when);
    };
  });
  const notes = () => host.evaluate(() => (window as unknown as { counter: { notes: number } }).counter.notes);
  watchProblems(host, problems);
  await host.setViewportSize({ width: 1920, height: 1080 });
  await signIn(host);
  // Câu 2 nhân đôi điểm để Minh chắc chắn vượt Lan. Nếu không, ai được nhiều điểm hơn chỉ tùy
  // vài mili giây giữa lần Lan bấm ở câu 1 và lần Minh bấm ở câu 2, nên mũi tên lúc có lúc không.
  const url = await open(host, 'Đổi hạng', [
    question('Một?', ['A', 'B']),
    { ...question('Hai?', ['A', 'B']), multiplier: 2 },
    question('Ba?', ['A', 'B']),
  ]);
  const [lan, minh, tu] = [
    await join(await newPhone(), url, 'Lan'),
    await join(await newPhone(), url, 'Minh'),
    await join(await newPhone(), url, 'Tú'),
  ];
  const pick = async (phone: Page, option: string) => {
    await phone.getByRole('button', { name: option, exact: true }).click();
  };

  await main(host, 'Bắt đầu').click();
  await pick(lan, 'A');
  await pick(minh, 'B');
  await pick(tu, 'B');
  await main(host, 'Xem bảng xếp hạng').click();
  const rows = host.getByRole('listitem');
  await expect(rows.first()).toContainText('Lan');
  await main(host, 'Câu tiếp theo').click();
  await main(host, 'Bỏ qua đếm ngược').click();
  await pick(minh, 'A');
  await pick(lan, 'B');
  await pick(tu, 'A');
  await main(host, 'Xem bảng xếp hạng').click();
  await shot(host, 'ranking-before');
  await expect(host.getByText(/▲/).first()).toBeVisible();
  await host.waitForTimeout(400);
  await expectAccessible(host);
  await shot(host, 'ranking-after');

  // Tắt tiếng thì không phát gì nữa, và lựa chọn được nhớ sau khi tải lại.
  if (await host.evaluate(() => 'OscillatorNode' in window)) expect(await notes()).toBeGreaterThan(5);
  await host.getByRole('button', { name: 'Tắt âm thanh' }).click();
  const muted = await notes();
  await main(host, 'Câu tiếp theo').click();
  await main(host, 'Bỏ qua đếm ngược').click();
  await main(host, 'Kết thúc câu này').click();
  expect(await notes()).toBe(muted);
  await host.reload();
  await host.getByRole('button', { name: 'Bật âm thanh' }).click();

  await main(host, 'Công bố kết quả').click();
  // Điện thoại không lộ thứ hạng trước màn hình chung.
  await expect(heading(minh)).toHaveText('Ai lên bục đây?');
  await expect(heading(minh)).toHaveText(/^Hạng \d\/3$/);
  await expect(host.locator('canvas')).toBeVisible();
  await host.waitForTimeout(500);
  await shot(host, 'podium');
  await expectAccessible(host);
  // Người chơi khóa máy lúc trao giải không làm nhạc phát lại.
  const played = await notes();
  await tu.context().close();
  await host.waitForTimeout(3500);
  expect(await notes()).toBe(played);

  // Tải lại sau khi đã công bố: host hiện ngay, không diễn lại; điện thoại không phải chờ.
  await host.reload();
  await host.mouse.click(5, 5);
  await expect(host.locator('.podium .place-1')).toBeVisible({ timeout: 1500 });
  expect(await host.locator('.podium .waiting, .podium .rising').count()).toBe(0);
  await expect(host.locator('canvas')).toHaveCount(0);
  expect(await notes()).toBe(0);
  await minh.reload();
  await expect(heading(minh)).toHaveText(/^Hạng \d\/3$/, { timeout: 1500 });
  await main(host, 'Đóng phòng').click();
});

test('giảm chuyển động: vẫn công bố cùng lúc với điện thoại, không hoạt hình hay pháo giấy', async ({ page: host, newPhone }) => {
  watchProblems(host, problems);
  await host.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(host);
  const url = await open(host, 'Ít động', [question('Một?', ['A', 'B'])]);
  const lan = await join(await newPhone(), url, 'Lan');
  await main(host, 'Bắt đầu').click();
  await lan.getByRole('button', { name: 'A', exact: true }).click();
  await main(host, 'Công bố kết quả').click();
  const winner = host.locator('.podium .place-1');
  await expect(winner).toBeHidden();
  await expect(heading(lan)).toHaveText('Ai lên bục đây?');
  await expect(winner).toBeVisible();
  await expect(winner).toContainText('Lan');
  expect(await host.evaluate(() => document.getAnimations().length)).toBe(0);
  await expect(heading(lan)).toHaveText('Hạng 1/1');
  await expect(lan.getByText('Bạn đã lên bục!')).toBeVisible();
  await expect(host.locator('canvas')).toHaveCount(0);
  await main(host, 'Đóng phòng').click();
});

test('nội dung dài nhất vẫn gọn trên máy chiếu, laptop, điện thoại nhỏ và khi zoom', async ({
  page: host,
  newPhone,
}) => {
  test.setTimeout(60_000);
  watchProblems(host, problems);
  await signIn(host);
  const buffer = await sharp({ create: { width: 900, height: 1200, channels: 3, background: 'teal' } })
    .png()
    .toBuffer();
  const imageId = await host.evaluate(async (bytes) => {
    const res = await fetch('/api/host/media', { method: 'POST', body: new Uint8Array(bytes) });
    return ((await res.json()) as { id: string }).id;
  }, [...buffer]);
  const words = (length: number, seed: string) => `${seed} ${'nghiêng ngả '.repeat(30)}`.slice(0, length - 1) + '?';
  const long = question(words(200, 'Vì sao'), ['Một', 'Hai', 'Ba', 'Bốn'].map((s) => words(100, s)), imageId);
  const typical = question('Công trình này nằm ở thành phố nào?', ['Huế', 'Hà Nội', 'Đà Nẵng', 'Cần Thơ'], imageId);
  const url = await open(host, 'Dài', [typical, long]);
  const small = await join(await newPhone(), url, 'Lan');
  await small.setViewportSize({ width: 320, height: 568 });
  await main(host, 'Bắt đầu').click();
  await main(host, 'Bỏ qua đếm ngược').click();

  // Câu bình thường có ảnh: không phải cuộn.
  await expect(small.getByRole('button', { name: 'Huế' })).toBeVisible();
  await host.waitForTimeout(400);
  for (const size of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }]) {
    await host.setViewportSize(size);
    expect(await overflowY(host), `host ${size.width}`).toBeLessThanOrEqual(0);
    await shot(host, `fit-host-${size.width}`);
  }
  await shot(small, 'fit-phone');
  await expect(small.getByRole('button', { name: 'Cần Thơ' })).toBeInViewport({ ratio: 1 });

  await main(host, 'Kết thúc câu này').click();
  await main(host, 'Xem bảng xếp hạng').click();
  await main(host, 'Câu tiếp theo').click();
  await main(host, 'Bỏ qua đếm ngược').click();
  await expect(small.getByRole('button', { name: /^Một/ })).toBeVisible();
  await host.waitForTimeout(400);
  // Câu dài nhất: được cuộn dọc, nhưng không tràn ngang và nút điều khiển luôn thấy.
  for (const size of [
    { width: 1920, height: 1080 },
    { width: 1280, height: 720 },
    { width: 640, height: 360 }, // 1280x720 zoom 200%
  ]) {
    await host.setViewportSize(size);
    expect(await overflowX(host), `host ${size.width}`).toBeLessThanOrEqual(0);
    if (size.height > 480) {
      await expect(main(host, 'Kết thúc câu này')).toBeInViewport({ ratio: 1 });
    } else {
      // Zoom lớn thì thanh điều khiển nằm cuối trang, không che nội dung.
      await expect(main(host, 'Kết thúc câu này')).not.toBeInViewport();
    }
    await shot(host, `long-host-${size.width}`);
  }
  expect(await overflowX(small)).toBeLessThanOrEqual(0);
  const tile = small.getByRole('button', { name: /^Một/ });
  const icon = await tile.locator('svg').boundingBox();
  const text = await tile.locator('span').last().boundingBox();
  expect((icon?.x ?? 0) + (icon?.width ?? 0)).toBeLessThanOrEqual(text?.x ?? 0);
  await shot(small, 'long-phone');
  await expectAccessible(small);
  await small.getByRole('button', { name: /^Bốn/ }).scrollIntoViewIfNeeded();
  await expect(small.getByRole('timer')).toBeInViewport({ ratio: 1 });
  await host.setViewportSize({ width: 1280, height: 720 });
  await endGame(host);
});

test('lịch sử trận nhiều câu: bảng tự cuộn, trang không tràn, menu thẳng hàng', async ({ page: host, newPhone }) => {
  test.setTimeout(60_000);
  watchProblems(host, problems);
  await host.setViewportSize({ width: 1464, height: 738 });
  await signIn(host);
  const answers = ['Một đáp án khá dài', 'Đáp án còn lại'];
  const url = await open(host, 'Nhiều câu', Array.from({ length: 9 }, (_, i) => question(`Câu thử ${i + 1}?`, answers)));
  await join(await newPhone(), url, 'W'.repeat(20));
  await main(host, 'Bắt đầu').click();
  for (let i = 1; i <= 8; i++) {
    await main(host, 'Bỏ qua đếm ngược').click();
    await main(host, 'Kết thúc câu này').click();
    if (i === 8) break;
    await main(host, 'Xem bảng xếp hạng').click();
    await main(host, 'Câu tiếp theo').click();
  }
  await endGame(host);
  await host.getByRole('link', { name: 'Lịch sử' }).click();
  await expect(host.getByText('8/9 câu, dừng sớm')).toBeVisible();
  await host.getByRole('link', { name: 'Nhiều câu' }).click();
  await expect(heading(host)).toHaveText('Nhiều câu');
  await expect(host).toHaveTitle('Kết quả trận | Ô Gì Đây?');
  const left = (selector: string) => host.locator(selector).first().evaluate((e) => e.getBoundingClientRect().left);
  expect(await left('.brand')).toBeCloseTo(await left('main h1'), 0);
  for (const width of [1464, 768, 390]) {
    await host.setViewportSize({ width, height: 738 });
    expect(await overflowX(host), `rộng ${width}`).toBeLessThanOrEqual(0);
  }
  const table = host.getByRole('region', { name: 'Xếp hạng và đáp án từng người' });
  expect(await table.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  await expectAccessible(host);
  // Menu là đường quay về danh sách.
  await host.getByRole('link', { name: 'Lịch sử' }).click();
  await expect(heading(host)).toHaveText('Lịch sử');
});

test('điện thoại lệch giờ, và cả phòng 0 điểm', async ({ page: host, newPhone }) => {
  watchProblems(host, problems);
  await signIn(host);
  const url = await open(host, 'Lệch giờ', [question('Một?', ['A', 'B'])]);
  const phone = await newPhone();
  // Đồng hồ điện thoại chạy nhanh 10 phút.
  await phone.addInitScript(() => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + 600_000;
  });
  await join(phone, url, 'Lan');
  await main(host, 'Bắt đầu').click();
  await main(host, 'Bỏ qua đếm ngược').click();
  await expect(phone.getByRole('button', { name: 'A', exact: true })).toBeVisible();
  await phone.reload();
  const bar = phone.locator('.bar');
  await expect(bar).toBeVisible();
  const full = await bar.evaluate((e) => e.getBoundingClientRect().width / (e.parentElement?.clientWidth ?? 1));
  expect(full).toBeGreaterThan(0.8);

  await phone.getByRole('button', { name: 'B', exact: true }).click();
  await main(host, 'Công bố kết quả').click();
  await expect(host.getByText('chưa ai ghi được điểm')).toBeVisible();
  await expect(heading(phone)).toHaveText('Ai lên bục đây?');
  await expect(heading(phone)).toHaveText('Hạng 1/1');
  await expect(phone.getByText('Bạn đã lên bục!')).toBeHidden();
  await main(host, 'Đóng phòng').click();
});
