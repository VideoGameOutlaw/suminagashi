import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { encodeDocument, freshDocument } from '../src/core/codec.ts';
import type { Operation } from '../src/core/types.ts';

const small: Operation[] = [
  { kind: 'drop', x: 500, y: 350, radius: 900, color: 3 },
  { kind: 'drop', x: 420, y: 330, radius: 120, color: 1 },
  { kind: 'drop', x: 560, y: 380, radius: 90, color: 4 },
  { kind: 'comb', x: 500, y: 350, angle: 0, count: 15, spacing: 60, shift: 120, reach: 20 },
];
const link = (operations: Operation[] = small): string => `/#m=${encodeDocument({ ...freshDocument(), operations })}`;

const errors: string[] = [];
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
});
test.afterEach(() => expect(errors).toEqual([]));

const count = async (page: Page): Promise<number> =>
  Number(/\d+/.exec((await page.locator('#operation-count').textContent()) ?? '')?.[0] ?? -1);
const settled = (page: Page): Promise<void> =>
  expect(page.locator('#bath')).toHaveAttribute('data-settled', 'true', { timeout: 120_000 });

/** Mean colour over a coarse grid of the bath. */
const grid = (page: Page): Promise<number[]> =>
  page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('#bath');
    const probe = document.createElement('canvas');
    probe.width = 48;
    probe.height = 34;
    const context = probe.getContext('2d');
    if (!canvas || !context) return [];
    context.imageSmoothingQuality = 'high';
    context.drawImage(canvas, 0, 0, 48, 34);
    return [...context.getImageData(0, 0, 48, 34).data].filter((_, i) => i % 4 !== 3);
  });

async function at(page: Page, u: number, v: number): Promise<{ x: number; y: number }> {
  const box = await page.locator('#bath').boundingBox();
  if (!box) throw new Error('The bath has no box');
  return { x: box.x + box.width * u, y: box.y + box.height * v };
}

async function stroke(page: Page): Promise<void> {
  const a = await at(page, 0.35, 0.35);
  const b = await at(page, 0.6, 0.55);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}

test('a first visit shows a full sheet of ink, with no notices', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#status')).toContainText('is ready', { timeout: 60_000 });
  await settled(page);
  expect(await count(page)).toBeGreaterThan(150);
  const pixels = await grid(page);
  const spread = Math.max(...pixels) - Math.min(...pixels);
  expect(spread).toBeGreaterThan(100);
  await expect(page.locator('#render-note')).toBeHidden();
  await expect(page.locator('#toast')).not.toHaveClass(/visible/);
});

test('the opening plays, and a click hands over the finished sheet', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await expect(page.locator('#status')).toContainText('Making Bouquet');
  await expect(page.locator('#undo-button')).toBeDisabled();
  await page.locator('#skip-button').click();
  await expect(page.locator('#status')).toContainText('is ready');
  await expect(page.locator('#undo-button')).toBeEnabled();
});

test('every tool leaves a mark; undo and redo walk the log', async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto(link());
  await page.locator('#new-button').click();
  await expect.poll(() => count(page)).toBe(0);
  const tools = ['drop', 'sprinkle', 'stylus', 'tine', 'comb', 'circular', 'vortex', 'wave', 'ripple', 'breath'];
  for (const [index, tool] of tools.entries()) {
    await page.locator(`[data-tool="${tool}"]`).click();
    await stroke(page);
    await expect.poll(() => count(page), { message: tool }).toBe(index + 1);
  }
  for (let left = tools.length - 1; left >= 0; left -= 1) {
    await page.locator('#undo-button').click();
    await expect.poll(() => count(page)).toBe(left);
  }
  await expect(page.locator('#undo-button')).toBeDisabled();
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => count(page)).toBe(1);
});

test('the bath follows a drag before it is released', async ({ page }) => {
  await page.goto(link());
  await settled(page);
  const before = await grid(page);
  await page.locator('[data-tool="vortex"]').click();
  const a = await at(page, 0.5, 0.5);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 60, a.y, { steps: 3 });
  await page.mouse.move(a.x, a.y + 60, { steps: 5 });
  await expect.poll(async () => {
    const now = await grid(page);
    return now.reduce((sum, value, i) => sum + Math.abs(value - (before[i] ?? 0)), 0) / now.length;
  }).toBeGreaterThan(1);
  expect(await count(page)).toBe(small.length);
  await page.mouse.up();
  await expect.poll(() => count(page)).toBe(small.length + 1);
});

test('the keyboard can marble and lift a print', async ({ page }) => {
  await page.goto(link());
  await page.locator('#bath').focus();
  await page.keyboard.press('5');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect.poll(() => count(page)).toBe(small.length + 1);
  await page.keyboard.press('p');
  await expect(page.locator('#print-button')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#print-button')).toHaveAttribute('aria-pressed', 'false');
});

test('a shared link reopens the same sheet', async ({ page }) => {
  await page.goto(link());
  await stroke(page);
  await expect.poll(() => count(page)).toBe(small.length + 1);
  await settled(page);
  const before = await grid(page);
  const url = page.url();
  await page.goto('about:blank');
  await page.goto(url);
  await expect.poll(() => count(page)).toBe(small.length + 1);
  await settled(page);
  const after = await grid(page);
  expect(Math.max(...after.map((value, i) => Math.abs(value - (before[i] ?? 0))))).toBeLessThan(10);
});

test('a broken link falls back to the opening', async ({ page }) => {
  await page.goto('/#m=not-a-marbling');
  await expect(page.locator('#toast')).toContainText('could not be read');
  await expect.poll(() => count(page)).toBeGreaterThan(150);
});

test('the traced bath and the outlines agree pixel for pixel at the scale of the grid', async ({ page }) => {
  await page.goto(link());
  await settled(page);
  expect(await page.locator('#bath').getAttribute('data-renderer')).toContain('per pixel');
  const traced = await grid(page);
  await page.addInitScript(`{
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      return type === 'webgl2' ? null : original.call(this, type, ...rest);
    };
  }`);
  await page.reload();
  await settled(page);
  expect(await page.locator('#bath').getAttribute('data-renderer')).toContain('outlines');
  await expect(page.locator('#render-note')).toBeHidden();
  const drawn = await grid(page);
  const mean = drawn.reduce((sum, value, i) => sum + Math.abs(value - (traced[i] ?? 0)), 0) / drawn.length;
  expect(mean).toBeLessThan(2.5);
});

test('SVG, PNG at each size, and WebM all download', async ({ page }) => {
  // Eleven million pixels traced in software.
  test.setTimeout(900_000);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(link());
  const save = async (selector: string): Promise<Buffer> => {
    const pending = page.waitForEvent('download', { timeout: 400_000 });
    await page.locator(selector).click();
    const file = await (await pending).path();
    await expect(page.locator(selector)).toBeEnabled({ timeout: 60_000 });
    return readFile(file);
  };
  const svg = (await save('#svg-button')).toString();
  expect(svg.match(/<path /g)?.length).toBe(3);
  for (const scale of [1, 2, 4]) {
    await page.locator('#png-scale').selectOption(String(scale));
    const png = await save('#png-button');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1000 * scale, 700 * scale]);
  }
  const webm = await save('#record-button');
  expect(webm.subarray(0, 4).toString('hex')).toBe('1a45dfa3');
  expect(webm.length).toBeGreaterThan(5000);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

  test('touch, the drawer and the layout work at 360 pixels', async ({ page }) => {
    await page.goto(link());
    const size = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
    expect(size[0]).toBeLessThanOrEqual(360);
    expect(size[1]).toBeLessThanOrEqual(740);
    await page.locator('#bath').tap({ position: { x: 200, y: 200 } });
    await expect.poll(() => count(page)).toBe(small.length + 1);
    await page.locator('#swatches [data-colour="2"]').tap();
    await expect(page.locator('#swatches [data-colour="2"]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#drawer-handle').tap();
    await expect(page.locator('#inspector')).toHaveClass(/open/);
    await page.locator('[data-recipe="suminagashi"]').tap();
    await expect(page.locator('#inspector')).not.toHaveClass(/open/);
    await expect(page.locator('#recipe-label')).toHaveText('Suminagashi rings');
  });
});

test.describe('desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('tray, bath and panel sit side by side without overflow', async ({ page }) => {
    await page.goto(link());
    const box = async (selector: string) => {
      const found = await page.locator(selector).boundingBox();
      if (!found) throw new Error(selector);
      return found;
    };
    const tray = await box('.tool-tray');
    const bath = await box('.bath-area');
    const panel = await box('.inspector');
    expect(tray.x + tray.width).toBeLessThanOrEqual(bath.x + 1);
    expect(bath.x + bath.width).toBeLessThanOrEqual(panel.x + 1);
    expect(bath.width).toBeGreaterThan(1000);
  });
});
