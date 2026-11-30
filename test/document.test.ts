import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeDocument, encodeDocument, freshDocument, MAX_OPERATIONS, quantise } from '../src/core/codec.ts';
import { replay } from '../src/core/ink.ts';
import { deckle } from '../src/core/paper.ts';
import { PALETTES } from '../src/core/palettes.ts';
import { radicalInverse, randomFromSeed } from '../src/core/prng.ts';
import { createRecipe } from '../src/core/recipes.ts';
import { clipInk, exportSVG } from '../src/core/svg.ts';
import { SHEET, type Operation } from '../src/core/types.ts';
import { gestureOperation } from '../src/tools.ts';
import { fitView, toScreen, toSheet } from '../src/view.ts';

const examples: Operation[] = [
  { kind: 'drop', x: 100.25, y: 220.5, radius: 42.5, color: 6 },
  { kind: 'sprinkle', x: 300, y: 200, radius: 9, count: 17, spread: 120, seed: 2000000011, color: 2 },
  { kind: 'comb', x: 480, y: 320, angle: -1.25, shift: -110, reach: 12.5, count: 9, spacing: 41.65 },
  { kind: 'circular', x: 500, y: 350, radius: 180, shift: 100, reach: 40 },
  { kind: 'vortex', x: 700, y: 300, turn: -14.5, radius: 260 },
  { kind: 'wave', x: 400, y: -300, angle: 0.1, shift: 60, reach: 20, amplitude: 18, wavelength: 180, count: 5, spacing: 90, rows: 2 },
  { kind: 'ripple', x: 1, y: 2, angle: 0.5, amplitude: -40, wavelength: 300 },
  { kind: 'breath', x: 10, y: 20, angle: 3, shift: 90, width: 80 },
  { kind: 'stylus', width: 70, points: [{ x: 10, y: 20 }, { x: 80.25, y: 90 }, { x: 120, y: -30.75 }] },
];

test('every operation survives the share format unchanged', () => {
  const document = { seed: 4000000000, palette: ['#010203', '#fffefd', '#a0b0c0', '#000000', '#ffffff', '#123456'], operations: examples };
  assert.deepEqual(decodeDocument(encodeDocument(document)), document);
});

test('quantising twice changes nothing, so a shared sheet replays identically', () => {
  for (const operation of createRecipe('bouquet')) assert.deepEqual(quantise(operation), operation);
});

test('the format is compact', () => {
  const operations = createRecipe('stone');
  const text = encodeDocument({ ...freshDocument(), operations });
  assert.ok(text.length / operations.length < 12, `${text.length} characters for ${operations.length} operations`);
});

test('hostile links are refused or clamped', () => {
  const valid = encodeDocument({ ...freshDocument(), operations: examples });
  for (const bad of ['', '!!!', 'AAAA', valid.slice(0, -3), `${valid}_`, 'x'.repeat(200_000)]) {
    assert.throws(() => decodeDocument(bad), bad.slice(0, 20));
  }
  const wild = quantise({ kind: 'drop', x: 1e9, y: Number.NaN, radius: 1e9, color: 77 });
  assert.ok(wild.kind === 'drop' && wild.x <= 3500 && wild.radius === 1600 && wild.color === 6);
  assert.ok(Number.isFinite(wild.y));
  // Random bytes either decode to something finite or throw; nothing else.
  const random = randomFromSeed(5);
  for (let i = 0; i < 400; i += 1) {
    const bytes = [2, ...Array.from({ length: 40 }, () => Math.floor(random() * 256))];
    const text = Buffer.from(bytes).toString('base64url');
    try {
      for (const operation of decodeDocument(text).operations) {
        for (const value of Object.values(operation)) {
          if (typeof value === 'number') assert.ok(Number.isFinite(value));
        }
      }
    } catch (error) {
      assert.ok(error instanceof Error);
    }
  }
});

test('a document is cut off at the operation limit', () => {
  const operations = Array.from({ length: MAX_OPERATIONS + 5 }, (): Operation => ({ kind: 'drop', x: 1, y: 1, radius: 5, color: 0 }));
  assert.equal(decodeDocument(encodeDocument({ ...freshDocument(), operations })).operations.length, MAX_OPERATIONS);
});

test('eight palettes of six valid pigments, in dark, warm, bright, black, pale, second order', () => {
  assert.equal(PALETTES.length, 8);
  const light = (hex: string): number => {
    const v = parseInt(hex.slice(1), 16);
    return 0.2126 * (v >> 16) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255);
  };
  for (const { pigments } of PALETTES) {
    assert.equal(pigments.length, 6);
    for (const { color } of pigments) assert.match(color, /^#[0-9a-f]{6}$/);
    const values = pigments.map(({ color }) => light(color));
    assert.ok(values[4] === Math.max(...values));
    assert.ok((values[3] as number) < 60);
  }
});

test('SVG paths are closed, clipped to the sheet and painted in order', () => {
  const bath = replay(createRecipe('suminagashi'), 0.2);
  const svg = exportSVG(bath, PALETTES[0].pigments.map((p) => p.color));
  const paths = svg.match(/<path /g) ?? [];
  assert.ok(paths.length >= 28);
  assert.ok(!/NaN|undefined|Infinity/.test(svg));
  assert.ok([...svg.matchAll(/ d="([^"]+)"/g)].every(([, d]) => d?.startsWith('M') && d.endsWith('z')));
  for (const ink of replay(createRecipe('gel-git'), 0.6).inks) {
    const { x, y } = clipInk(ink);
    for (const value of x) assert.ok(value >= -4.001 && value <= SHEET.width + 4.001);
    for (const value of y) assert.ok(value >= -4.001 && value <= SHEET.height + 4.001);
  }
  const print = exportSVG(bath, [], { print: true, title: '<b>&' });
  assert.ok(print.includes('id="deckle"') && print.includes('id="laid"') && print.includes('<title>b</title>'));
});

test('the deckle stays near its frame, never crosses the sheet edge and is not straight', () => {
  const points = deckle();
  const top = points.filter((p) => p.y < 60 && p.x > 60 && p.x < SHEET.width - 60).map((p) => p.y);
  assert.ok(Math.min(...top) > 10 && Math.max(...top) < 42);
  assert.ok(Math.max(...top) - Math.min(...top) > 3);
});

test('the Halton sequence is the textbook one', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => radicalInverse(i, 2)), [0.5, 0.25, 0.75, 0.125, 0.625]);
  assert.ok(Math.abs(radicalInverse(5, 3) - 7 / 9) < 1e-12);
});

test('views round-trip in both orientations, and portrait windows turn the sheet', () => {
  for (const [w, h] of [[1090, 798], [390, 630]] as const) {
    const view = fitView(w, h, true);
    assert.equal(view.turned, h > w);
    assert.ok(view.width >= w - 1e-9 && view.height >= h - 1e-9);
    const p = toSheet(view, 120, 77);
    const q = toScreen(view, p);
    assert.ok(Math.hypot(q.x - 120, q.y - 77) < 1e-9);
  }
});

test('a held drop grows by equal area in equal time; a drag sets a comb by length and direction', () => {
  const base = { color: 1, seed: 1, start: { x: 10, y: 10 }, point: { x: 10, y: 10 }, path: [], wound: 0 };
  const radius = (held: number): number => {
    const drop = gestureOperation({ ...base, tool: 'drop', settings: { radius: 20 }, held });
    assert.ok(drop?.kind === 'drop');
    return drop.radius;
  };
  assert.ok(Math.abs(radius(600) ** 2 - radius(400) ** 2 - (radius(400) ** 2 - radius(200) ** 2)) < 1e-6);
  const comb = gestureOperation({
    ...base, tool: 'comb', settings: { spacing: 30, count: 9, reach: 10 }, held: 0, point: { x: 40, y: 50 },
  });
  assert.ok(comb?.kind === 'comb' && comb.shift === 50 && Math.abs(comb.angle - Math.atan2(40, 30)) < 1e-12);
});
