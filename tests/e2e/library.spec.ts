import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import sharp from 'sharp';
import { expectAccessible, shot, signIn, test, watchProblems } from './host.ts';

const problems: string[] = [];
test.beforeEach(async ({ page }) => {
  problems.length = 0;
  watchProblems(page, problems);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page);
});
test.afterEach(() => expect(problems).toEqual([]));

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const saved = (page: Page) => expect(page.getByText('Đã lưu', { exact: true })).toBeVisible();
const csv = (name: string, text: string) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });

test('soạn bộ câu hỏi có ảnh, chơi, rồi xem và xuất kết quả', async ({ page, newPhone }) => {
  test.setTimeout(90_000);
  await page.getByRole('button', { name: 'Tạo bộ câu hỏi' }).click();
  await page.getByLabel('Tên bộ câu hỏi').fill('Kiến thức công ty');
  await page.getByRole('button', { name: 'Thêm câu' }).click();
  const question = page.getByLabel('Câu hỏi', { exact: true });
  await expect(question).toBeFocused();
  await expectAccessible(page);
  const menu = page.getByRole('button', { name: 'Thao tác với câu hỏi', exact: true });
  await expect(page.getByRole('button', { name: 'Xóa câu' })).toBeHidden();
  await menu.click();
  await expect(page.getByRole('button', { name: 'Xóa câu' })).toBeVisible();
  await page.getByRole('button', { name: 'Xóa câu' }).press('Escape');
  await expect(page.getByRole('button', { name: 'Xóa câu' })).toBeHidden();
  await expect(menu).toBeFocused();
  await menu.press('Enter');
  await page.getByRole('button', { name: 'Xóa câu' }).press('Enter');
  await expect(page.getByRole('heading', { name: '0 câu', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Hoàn tác', exact: true }).click();
  await expect(question).toBeVisible();

  await question.fill('Logo này màu gì?');
  await page.getByLabel('Đáp án 1', { exact: true }).fill('Xanh');
  await page.getByLabel('Đáp án 2', { exact: true }).fill('Đỏ');
  await page.getByRole('button', { name: 'Bỏ đáp án 4' }).click();
  await expect(page.getByText('Đáp án 3 còn trống.')).toBeVisible();
  await page.getByRole('button', { name: 'Bỏ đáp án 3' }).click();

  // Phải thấy ngay khi mở câu, không cần cuộn.
  await page.evaluate(() => scrollTo(0, 0));
  await expect(page.getByLabel('Đáp án 1', { exact: true })).toBeInViewport({ ratio: 1 });
  await page.getByLabel('Nhân 2').check();

  // Câu chưa xong thì không mở phòng được.
  await page.getByRole('button', { name: 'Mở phòng' }).click();
  await expect(page.getByText('Còn 1 câu chưa xong')).toBeVisible();
  await page.getByLabel('Đáp án 2 là đáp án đúng').check();
  await expect(page.getByText('Câu này đã xong')).toBeVisible();
  await expect(page.getByText('Còn 1 câu chưa xong')).toBeHidden();

  const red = { create: { width: 800, height: 400, channels: 3, background: 'red' } } as const;
  const upload = page.getByLabel('Ảnh (không bắt buộc)');
  await upload.setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('giả') });
  await expect(page.getByText('Không đọc được ảnh')).toBeVisible();
  // Trình duyệt ghi lỗi 415 vào console; đây là phản hồi mong đợi.
  expect(problems.splice(0).every((p) => p.includes('415'))).toBe(true);
  const buffer = await sharp(red).png().toBuffer();
  await upload.setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer });
  await expect(page.getByText('Hãy mô tả ảnh trước khi mở phòng.')).toBeVisible();
  const decorative = page.getByLabel('Ảnh chỉ để trang trí');
  await decorative.check();
  await expect(page.getByText('Câu này đã xong')).toBeVisible();
  await expect(page.locator('img[alt=""]')).toBeVisible();
  await page.getByRole('button', { name: 'Hoàn tác', exact: true }).click();
  await expect(decorative).not.toBeChecked();
  await page.getByRole('button', { name: 'Làm lại', exact: true }).click();
  await expect(decorative).toBeChecked();
  await decorative.uncheck();
  await page.getByLabel('Mô tả ảnh').fill('Một hình chữ nhật');
  await saved(page);
  await expectAccessible(page);
  await shot(page, 'editor');

  await page.getByRole('button', { name: 'Xem trước' }).click();
  const preview = page.getByRole('dialog', { name: 'Xem trước câu 1' });
  await expect(preview.getByText('✓ Đúng')).toBeVisible();
  await expectAccessible(page);
  await shot(page, 'editor-preview');
  await preview.getByRole('button', { name: 'Đóng' }).click();

  // Mọi thứ vẫn còn sau khi tải lại trang.
  await page.reload();
  await expect(page.getByLabel('Tên bộ câu hỏi')).toHaveValue('Kiến thức công ty');
  await expect(page.getByLabel('Mô tả ảnh')).toHaveValue('Một hình chữ nhật');

  await page.getByRole('button', { name: 'Mở phòng' }).click();
  const url = `http://${await page.locator('.url').textContent()}`;
  const phone = await newPhone();
  watchProblems(phone, problems);
  await phone.goto(`${url}/?pin=${await page.locator('.pin').textContent()}`);
  await phone.getByLabel('Tên của bạn').fill('Lan');
  await phone.getByRole('button', { name: 'Vào chơi' }).click();
  await expect(phone.getByRole('heading', { level: 1 })).toHaveText('Vào phòng rồi!');
  await page.getByRole('button', { name: 'Bắt đầu' }).click();
  await expect(phone.getByRole('button', { name: 'Đỏ' })).toBeVisible();
  for (const screen of [page, phone]) {
    await expect(screen.getByText('×2 điểm')).toBeVisible();
    const image = screen.getByAltText('Một hình chữ nhật');
    await expect(image).toBeVisible();
    expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(800);
  }
  await shot(page, 'host-image');
  await shot(phone, 'player-image');
  await phone.getByRole('button', { name: 'Đỏ' }).click();
  await expect(heading(phone)).toHaveText('Trúng phóc!');
  await expect(phone.getByText(/^\+1\.\d{3} điểm$/)).toBeVisible();
  await page.getByRole('button', { name: 'Kết thúc trận' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Kết thúc trận' }).click();

  await page.getByRole('link', { name: 'Lịch sử' }).click();
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Kiến thức công ty' }).first().click();
  await expect(page.getByRole('row', { name: /Lan/ })).toContainText('1/1');
  await expect(page.getByText('100% trả lời đúng')).toBeVisible();
  await expectAccessible(page);
  await shot(page, 'history-game');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Tải CSV' }).click();
  const file = await readFile(await (await download).path(), 'utf8');
  expect(file).toContain('Câu 1 (x2): Logo này màu gì?');
  expect(file).toMatch(/1,Lan,\d+,1,Đỏ/);

  await page.getByRole('button', { name: 'Xóa trận' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Xóa trận' }).click();
  await expect(heading(page)).toHaveText('Lịch sử');
});

test('nhập CSV, báo dòng lỗi, rồi sắp xếp bằng nút và kéo thả', async ({ page }) => {
  await page.getByRole('button', { name: 'Nhập từ CSV' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nhập từ CSV' });
  const input = dialog.getByLabel('File câu hỏi');

  const template = page.waitForEvent('download');
  await dialog.getByRole('link', { name: 'Tải file mẫu' }).click();
  await input.setInputFiles(await (await template).path().then(async (path) => csv('mau.csv', await readFile(path, 'utf8'))));
  await expect(dialog.getByText('Đọc được 2 câu.')).toBeVisible();

  await input.setInputFiles(csv('cauhoi.xlsx', 'PK'));
  await expect(dialog.getByText('chưa phải CSV')).toBeVisible();

  const lines = ['Câu hỏi;Đáp án 1;Đáp án 2;Đáp án đúng', 'Một;A;B;1', 'Hai;A;B;9', 'Ba;A;B;2', 'Bốn;Đúng;Sai;2'];
  await input.setInputFiles(csv('Đố vui cuối năm.csv', lines.join('\r\n')));
  await expect(dialog.getByText('Đọc được 3 câu.')).toBeVisible();
  await expect(dialog.getByText('Dòng 3:')).toBeVisible();
  await expectAccessible(page);
  await shot(page, 'import');
  await dialog.getByRole('button', { name: 'Nhập 3 câu' }).click();
  await expect(page.getByLabel('Tên bộ câu hỏi')).toHaveValue('Đố vui cuối năm');

  const list = page.getByRole('region', { name: '3 câu' });
  const order = () => list.locator('.text').allTextContents();
  await expect.poll(order).toEqual(['1. Một', '2. Ba', '3. Bốn']);

  const down = list.getByRole('button', { name: 'Chuyển câu 1 xuống' });
  await down.press('Enter');
  await expect.poll(order).toEqual(['1. Ba', '2. Một', '3. Bốn']);
  await expect(page.getByText('Đã chuyển câu tới vị trí 2 trên 3.')).toBeAttached();
  // Focus theo câu vừa chuyển, nên bấm tiếp được.
  await page.keyboard.press('Enter');
  await expect.poll(order).toEqual(['1. Ba', '2. Bốn', '3. Một']);
  await expect(list.getByRole('button', { name: 'Chuyển câu 3 lên' })).toBeFocused();
  await page.waitForTimeout(250);

  const handle = (i: number) => list.locator('.handle').nth(i);
  const drag = async (from: number, to: number, release: () => Promise<void>) => {
    const a = await handle(from).boundingBox();
    const b = await handle(to).boundingBox();
    if (!a || !b) throw new Error('Không thấy tay cầm');
    // Playwright 1.66 trên WebKit thỉnh thoảng giao sự kiện chuột với tọa độ ngang sai (ví dụ
    // x=1755 thay vì 44), nên cú nhấn trượt khỏi tay cầm. Nhấn lại tới khi câu được nhấc lên.
    for (let attempt = 0; ; attempt++) {
      await page.mouse.move(a.x + 10, a.y + 10);
      await page.mouse.down();
      if ((await list.locator('li.lifted').count()) === 1 || attempt === 3) break;
      await page.mouse.up();
    }
    await page.mouse.move(b.x + 10, b.y + (to > from ? b.height - 2 : 2), { steps: 8 });
    await release();
  };
  await drag(0, 2, async () => {
    await shot(page, 'editor-drag');
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });
  await expect.poll(order).toEqual(['1. Ba', '2. Bốn', '3. Một']);
  await drag(0, 2, () => page.mouse.up());
  await expect.poll(order).toEqual(['1. Bốn', '2. Một', '3. Ba']);
  // Kéo mà bôi đen chữ thì Safari cuộn ngang cả trang, và lần kéo sau bấm trượt.
  expect(await page.evaluate(() => String(getSelection()))).toBe('');
  await page.waitForTimeout(250);
  await drag(2, 0, () => page.mouse.up());
  await expect.poll(order).toEqual(['1. Ba', '2. Bốn', '3. Một']);
  await saved(page);
  await page.reload();
  await expect.poll(order).toEqual(['1. Ba', '2. Bốn', '3. Một']);
});

test('giữ thao tác hoàn tác khi rời và mở lại editor trước phản hồi autosave', async ({ page }) => {
  await page.getByRole('button', { name: 'Tạo bộ câu hỏi' }).click();
  const title = page.getByLabel('Tên bộ câu hỏi');
  const original = 'Tên trước khi sửa';
  await title.fill(original);
  await saved(page);

  const started = Promise.withResolvers<undefined>();
  const respond = Promise.withResolvers<undefined>();
  const sent = page.waitForResponse((response) => response.request().method() === 'PUT' &&
    response.request().postDataJSON().title === 'Tên tạm');
  await page.route('**/api/host/quizzes/*', async (route) => {
    if (route.request().method() !== 'PUT' || route.request().postDataJSON().title !== 'Tên tạm') {
      return route.continue();
    }
    started.resolve(undefined);
    await respond.promise;
    await route.continue();
  });

  try {
    await title.fill('Tên tạm');
    await started.promise;
    await title.fill(original);
    await page.getByRole('link', { name: 'Bộ câu hỏi' }).click();
    await page.getByRole('link', { name: original, exact: true }).click();
  } finally {
    respond.resolve(undefined);
  }
  expect((await sent).ok()).toBe(true);
  await expect(title).toHaveValue(original);
  await saved(page);
  await page.reload();
  await expect(title).toHaveValue(original);
});

test('gõ thêm trong lúc đang lưu rồi rời editor ngay vẫn lưu bản cuối lên server', async ({ page }) => {
  await page.getByRole('button', { name: 'Tạo bộ câu hỏi' }).click();
  const title = page.getByLabel('Tên bộ câu hỏi');
  await title.fill('Tên đầu');
  await saved(page);

  const started = Promise.withResolvers<undefined>();
  const respond = Promise.withResolvers<undefined>();
  await page.route('**/api/host/quizzes/*', async (route) => {
    if (route.request().method() !== 'PUT' || route.request().postDataJSON().title !== 'Tên tạm') {
      return route.continue();
    }
    started.resolve(undefined);
    await respond.promise;
    await route.continue();
  });
  const final = page.waitForResponse(
    (response) => response.request().method() === 'PUT' && response.request().postDataJSON().title === 'Tên cuối',
    { timeout: 10_000 },
  );
  try {
    await title.fill('Tên tạm');
    await started.promise;
    await title.fill('Tên cuối');
    await page.getByRole('link', { name: 'Bộ câu hỏi' }).click();
  } finally {
    respond.resolve(undefined);
  }
  // Không mở lại editor: bản cuối phải tự lên server, để thư viện và trận đấu dùng đúng nội dung.
  expect((await final).ok()).toBe(true);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Tên cuối', exact: true })).toBeVisible();
});

test('phục hồi thao tác hoàn tác sau khi tải lại tab giữa hai lần lưu', async ({ page }) => {
  await page.getByRole('button', { name: 'Tạo bộ câu hỏi' }).click();
  const title = page.getByLabel('Tên bộ câu hỏi');
  const original = 'Tên trước khi tải lại';
  await title.fill(original);
  await saved(page);
  const quizUrl = page.url();

  const commit = Promise.withResolvers<boolean>();
  const respond = Promise.withResolvers<undefined>();
  await page.route('**/api/host/quizzes/*', async (route) => {
    if (route.request().method() !== 'PUT' || route.request().postDataJSON().title !== 'Tên đã gửi') {
      return route.continue();
    }
    const response = await route.fetch();
    commit.resolve(response.ok());
    await respond.promise;
    await route.fulfill({ response });
  });

  try {
    await title.fill('Tên đã gửi');
    expect(await commit.promise).toBe(true);
    await title.fill(original);
    await page.getByRole('link', { name: 'Bộ câu hỏi' }).click();
    await page.reload();
    await page.goto(quizUrl);
    await expect(title).toHaveValue(original);
    await saved(page);
  } finally {
    respond.resolve(undefined);
  }
});

test('giữ bản nháp qua điều hướng và lưu thành bộ mới khi sửa ở hai tab', async ({ page, context }) => {
  await page.getByRole('button', { name: 'Tạo bộ câu hỏi' }).click();
  const title = page.getByLabel('Tên bộ câu hỏi');
  await title.fill('Hai tab');
  await saved(page);

  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByLabel('Tên bộ câu hỏi').fill('Hai tab, bản mới');
  await saved(other);
  await title.fill('Hai tab, bản cũ');
  await expect(page.getByText('vừa được sửa ở tab khác')).toBeVisible();
  // Trình duyệt ghi lỗi 409 vào console; đây là phản hồi mong đợi.
  expect(problems.splice(0).every((p) => p.includes('409'))).toBe(true);
  await page.getByRole('link', { name: 'Bộ câu hỏi' }).click();
  await page.getByRole('link', { name: 'Hai tab, bản mới', exact: true }).click();
  await expect(title).toHaveValue('Hai tab, bản cũ');
  await expect(page.getByRole('button', { name: 'Lưu thành bộ mới' })).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.reload();
  await expect(title).toHaveValue('Hai tab, bản cũ');
  await page.getByRole('button', { name: 'Lưu thành bộ mới' }).click();
  await expect(title).toHaveValue('Hai tab, bản cũ (bản sao)');

  await page.getByRole('link', { name: 'Bộ câu hỏi' }).click();
  await expect(page.getByRole('link', { name: 'Hai tab, bản mới', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Soạn tiếp Hai tab, bản mới', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mở phòng với Hai tab, bản mới', exact: true })).toHaveCount(0);
  await page.getByLabel('Tìm bộ câu hỏi').fill('Hai tab, bản mới');
  await expect(page.getByRole('link', { name: 'Hai tab, bản cũ (bản sao)', exact: true })).toBeHidden();
  const more = page.getByRole('button', { name: 'Thao tác với Hai tab, bản mới', exact: true });
  // Mở bằng bàn phím, Esc đóng nhóm thao tác và focus vẫn ở nút mở.
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Nhân bản Hai tab, bản mới' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Nhân bản Hai tab, bản mới' })).toBeHidden();
  await expect(more).toBeFocused();
  await more.click();
  await page.getByRole('button', { name: 'Nhân bản Hai tab, bản mới' }).click();
  const copy = page.getByRole('link', { name: 'Hai tab, bản mới (bản sao)', exact: true });
  await expect(copy).toBeVisible();
  await expectAccessible(page);
  await shot(page, 'library');
  await page.getByLabel('Thao tác với Hai tab, bản mới (bản sao)', { exact: true }).click();
  await page.getByRole('button', { name: 'Xóa Hai tab, bản mới (bản sao)' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Xóa', exact: true }).click();
  await expect(copy).toBeHidden();
});
