// Saves the pictures in docs/ from a production build: `npm run shots`.
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';

const PORT = 5216;
const URL = `http://127.0.0.1:${PORT}/`;
const only = process.argv.slice(2);
const want = (name) => only.length === 0 || only.includes(name);

await mkdir('docs', { recursive: true });
await build({ logLevel: 'warn' });
const server = await preview({ preview: { port: PORT, strictPort: true, host: '127.0.0.1' }, logLevel: 'warn' });
const browser = await chromium.launch({ args: process.env.ANGLE ? [`--use-angle=${process.env.ANGLE}`, '--ignore-gpu-blocklist', '--disable-gpu-compositing', '--disable-accelerated-2d-canvas'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function open(options) {
  const context = await browser.newContext({ reducedMotion: 'reduce', ...options });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.error('PAGE ERROR', error.message));
  page.on('console', (message) => message.type() === 'error' && console.error('CONSOLE', message.text()));
  await page.goto(URL);
  await page.waitForFunction(() => /ready/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 120_000 });
  return page;
}

const settle = (page) =>
  page.waitForFunction(() => document.querySelector('#bath')?.dataset.settled === 'true', null, { timeout: 240_000, polling: 400 });

try {
  if (want('hero') || want('print')) {
    const page = await open({ viewport: { width: 1440, height: 900 } });
    await settle(page);
    if (want('hero')) await page.screenshot({ timeout: 180_000, path: 'docs/hero.png' });
    if (want('print')) {
      await page.click('#print-button');
      await settle(page);
      await page.screenshot({ timeout: 180_000, path: 'docs/print.png' });
    }
    await page.context().close();
  }
  if (want('mobile')) {
    const page = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await settle(page);
    await page.screenshot({ timeout: 180_000, path: 'docs/mobile.png' });
    await page.context().close();
  }
  if (want('opening')) {
    const page = await open({ viewport: { width: 1000, height: 700 } });
    await page.context().close();
    const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
    const live = await context.newPage();
    await live.goto(URL);
    for (let i = 0; i < 12; i += 1) {
      await live.waitForTimeout(Number(process.env.STEP ?? 3000));
      await live.screenshot({ path: `${process.env.OUT ?? 'test-results'}/opening-${String(i).padStart(2, '0')}.png` });
    }
    await context.close();
  }
  if (want('recipes')) {
    const page = await open({ viewport: { width: 900, height: 600 } });
    const cells = [];
    const save = async (label) => {
      const pending = page.waitForEvent('download', { timeout: 300_000 });
      await page.click('#png-button');
      const path = await (await pending).path();
      cells.push({ label, data: (await readFile(path)).toString('base64') });
      await page.waitForFunction(() => document.querySelector('#png-button')?.disabled === false);
    };
    for (const id of ['stone', 'gel-git', 'nonpareil', 'bouquet', 'french-curl', 'waved-gel-git', 'suminagashi']) {
      await page.click(`[data-recipe="${id}"]`);
      await page.waitForFunction(() => /ready/.test(document.querySelector('#status')?.textContent ?? ''));
      await save((await page.textContent(`[data-recipe="${id}"] span`)) ?? id);
    }
    // The first surprise is composed at load; make the second one repeatable.
    await page.evaluate(() => { Math.random = () => 0.4617; });
    await page.click('#surprise-button');
    await page.click('#surprise-button');
    await page.waitForFunction(() => /ready/.test(document.querySelector('#status')?.textContent ?? ''));
    await save(`Surprise: ${await page.textContent('#recipe-label')}`);
    const sheet = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await sheet.setContent(`<style>
      body { margin: 0; width: 1440px; height: 900px; background: #f2eee5; color: #172b32; font: 17px "Iowan Old Style", Palatino, Georgia, serif; }
      main { box-sizing: border-box; height: 100%; padding: 18px; display: grid; grid: 1fr 1fr / repeat(4, 1fr); gap: 14px 14px; }
      figure { margin: 0; display: grid; grid-template-rows: minmax(0, 1fr) 26px; }
      img { width: 100%; height: 100%; object-fit: cover; }
      figcaption { padding-top: 5px; }
    </style><main>${cells.map(({ label, data }) => `<figure><img src="data:image/png;base64,${data}"><figcaption>${label}</figcaption></figure>`).join('')}</main>`);
    await sheet.waitForTimeout(800);
    await sheet.screenshot({ timeout: 180_000, path: 'docs/recipes.png' });
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
