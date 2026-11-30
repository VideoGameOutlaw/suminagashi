import test from 'node:test';
import assert from 'node:assert/strict';
import { quantise } from '../src/core/codec.ts';
import { apply, chordError, EMPTY_BATH, inkArea, pointOn, replay, type Bath } from '../src/core/ink.ts';
import { createRecipe, RECIPES, surpriseRecipe } from '../src/core/recipes.ts';
import { momentAt, schedule, stepsAt } from '../src/core/timeline.ts';
import { compile } from '../src/core/operations.ts';
import { traceColor } from '../src/core/trace.ts';
import { CLEAR, SHEET, type Operation } from '../src/core/types.ts';

const TOLERANCE = 0.2;

/** Winding-number test against the outlines, topmost first. */
function outlineColor(bath: Bath, x: number, y: number): { color: number; clearance: number } {
  let clearance = Infinity;
  for (let k = bath.inks.length - 1; k >= 0; k -= 1) {
    const ink = bath.inks[k] as Bath['inks'][number];
    if (x < ink.box[0] - 2 || x > ink.box[2] + 2 || y < ink.box[1] - 2 || y > ink.box[3] + 2) continue;
    let winding = 0;
    for (let i = 0, j = ink.n - 1; i < ink.n; j = i, i += 1) {
      const ax = ink.x[j] as number;
      const ay = ink.y[j] as number;
      const bx = ink.x[i] as number;
      const by = ink.y[i] as number;
      const dx = bx - ax;
      const dy = by - ay;
      const u = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      clearance = Math.min(clearance, Math.hypot(x - ax - u * dx, y - ay - u * dy));
      const side = dx * (y - ay) - (x - ax) * dy;
      if (ay <= y && by > y && side > 0) winding += 1;
      else if (ay > y && by <= y && side < 0) winding -= 1;
    }
    if (winding !== 0) return { color: ink.color, clearance };
  }
  return { color: CLEAR, clearance };
}

for (const recipe of RECIPES) {
  test(`${recipe.name}: outlines stay within ${TOLERANCE} of the true curve and agree with the tracer`, () => {
    const operations = createRecipe(recipe.id);
    const bath = replay(operations, TOLERANCE);
    const error = chordError(bath);
    assert.ok(error < TOLERANCE * 1.25, `largest chord error ${error}`);
    let compared = 0;
    for (let i = 0; i < 250; i += 1) {
      const x = (i * 617.21 + 13) % SHEET.width;
      const y = (i * 283.97 + 7) % SHEET.height;
      const { color, clearance } = outlineColor(bath, x, y);
      if (clearance < TOLERANCE * 1.25) continue;
      assert.equal(traceColor(bath.steps, x, y), color, `at ${x}, ${y}`);
      compared += 1;
    }
    assert.ok(compared > 90, `only ${compared} points were clear of every outline`);
  });
}

test('every full-bleed recipe covers the sheet to its edges', () => {
  for (const recipe of RECIPES) {
    if (recipe.id === 'suminagashi') continue;
    for (const seed of [7, 19, 400]) {
      const steps = createRecipe(recipe.id, seed).flatMap((operation) => compile(operation));
      for (let i = 0; i <= 200; i += 1) {
        const x = (i / 200) * SHEET.width;
        const y = (i / 200) * SHEET.height;
        for (const [u, v] of [[x, 0], [x, SHEET.height], [0, y], [SHEET.width, y], [x, (y * 7) % SHEET.height]] as const) {
          assert.notEqual(traceColor(steps, u, v), CLEAR, `${recipe.id} is bare at ${u}, ${v}`);
        }
      }
    }
  }
});

test('the recipes have the structure their names promise', () => {
  const of = (id: (typeof RECIPES)[number]['id']): Operation[] => createRecipe(id);
  const drops = of('stone').flatMap((o) => (o.kind === 'drop' ? [o.radius] : [])).slice(1);
  assert.ok(drops.length >= 250);
  assert.ok(Math.max(...drops) / Math.min(...drops) > 10);
  const fine = of('nonpareil').at(-1);
  assert.ok(fine?.kind === 'comb' && Math.abs(fine.spacing - SHEET.width / 24) < 0.05);
  const fan = of('bouquet').at(-1);
  assert.ok(fan?.kind === 'wave' && fan.rows === 2);
  assert.ok(SHEET.width / fan.spacing >= 5 && SHEET.width / fan.spacing <= 6);
  assert.equal((SHEET.height / fan.wavelength) * 2, 4);
  const sway = of('waved-gel-git').at(-1);
  assert.ok(sway?.kind === 'ripple' && Math.abs(SHEET.width / sway.wavelength - 3) < 0.01);
  const curls = of('french-curl').flatMap((o) => (o.kind === 'vortex' ? [Math.sign(o.turn)] : []));
  assert.deepEqual(curls, [1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, -1]);
});

test('the rings number at least fourteen and fill about 80% of the height', () => {
  const steps = createRecipe('suminagashi').flatMap((operation) => compile(operation));
  let top = Infinity;
  let bottom = -Infinity;
  for (let y = 0; y < SHEET.height; y += 2) {
    for (let x = 0; x < SHEET.width; x += 4) {
      if (traceColor(steps, x, y) === CLEAR) continue;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  const share = (bottom - top) / SHEET.height;
  assert.ok(share > 0.74 && share < 0.88, `height share ${share}`);
  let changes = 0;
  let last = CLEAR;
  for (let x = 0; x < SHEET.width; x += 0.5) {
    const color = traceColor(steps, x, SHEET.height / 2);
    if (color !== CLEAR && last === CLEAR) changes += 1;
    last = color;
  }
  assert.ok(changes >= 28, `${changes} ring crossings`);
});

test('ink keeps its area through combs, curls and later drops', () => {
  const operations: Operation[] = [
    { kind: 'drop', x: 450, y: 330, radius: 70, color: 0 },
    { kind: 'drop', x: 560, y: 380, radius: 50, color: 1 },
    { kind: 'comb', x: 500, y: 350, angle: 0.3, count: 9, spacing: 50, shift: 160, reach: 20 },
    { kind: 'vortex', x: 520, y: 340, turn: 4, radius: 200 },
    { kind: 'ripple', x: 0, y: 0, angle: 0, amplitude: 30, wavelength: 200 },
  ];
  const [a, b] = replay(operations, 0.03).inks;
  assert.ok(a && b);
  assert.ok(Math.abs(inkArea(b) / (Math.PI * 2500) - 1) < 0.005);
  assert.ok(Math.abs(inkArea(a) / (Math.PI * 4900) - 1) < 0.005);
});

test('every vertex lies on the exact curve however many have come and gone', () => {
  const bath = replay(createRecipe('gel-git'), 0.4);
  let worst = 0;
  for (const ink of bath.inks.slice(10, 30)) {
    for (let i = 0; i < ink.n; i += 3) {
      const p = pointOn(ink, ink.t[i] as number, bath);
      worst = Math.max(worst, Math.hypot(p.x - (ink.x[i] as number), p.y - (ink.y[i] as number)));
    }
  }
  assert.ok(worst < 1e-6, `worst ${worst}`);
});

test('baths are immutable, so undo can keep old ones', () => {
  const drop = quantise({ kind: 'drop', x: 400, y: 300, radius: 50, color: 2 });
  const before = apply(EMPTY_BATH, drop, 0.2);
  const copy = Float64Array.from(before.inks[0]?.x ?? []);
  apply(before, { kind: 'comb', x: 400, y: 300, angle: 1, count: 5, spacing: 30, shift: 90, reach: 12 }, 0.2);
  assert.deepEqual(before.inks[0]?.x, copy);
});

test('the making-of ends in exactly the finished sheet', () => {
  const operations = createRecipe('suminagashi');
  const compiled = operations.map((operation) => compile(operation));
  const timeline = schedule(operations);
  const end = momentAt(timeline, operations, timeline.total);
  assert.equal(end.done, operations.length);
  assert.deepEqual(stepsAt(end, operations, compiled).length, compiled.flat().length);
  const start = momentAt(timeline, operations, 0);
  assert.deepEqual(start, { done: 0, active: [] });
  // A drop half way through has spread but is not finished.
  const early = momentAt(timeline, operations, (timeline.starts[0] as number) + 300);
  assert.ok(early.active[0] && early.active[0].progress > 0 && early.active[0].progress < 1);
});

test('surprises are deterministic, varied and full bleed', () => {
  assert.deepEqual(surpriseRecipe(42), surpriseRecipe(42));
  const names = new Set<string>();
  for (let seed = 0; seed < 40; seed += 1) names.add(surpriseRecipe(seed * 7919 + 3).name);
  assert.ok(names.size >= 8, `${names.size} kinds`);
  const steps = surpriseRecipe(99).operations.flatMap((operation) => compile(operation));
  for (let x = 0; x <= SHEET.width; x += 10) {
    assert.notEqual(traceColor(steps, x, 0), CLEAR);
    assert.notEqual(traceColor(steps, x, SHEET.height), CLEAR);
  }
});
