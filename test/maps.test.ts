import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/core/operations.ts';
import { circularStep, dropStep, rippleStep, rowStep, rowWeight, strokeSteps, vortexStep, type Step } from '../src/core/steps.ts';
import type { Operation } from '../src/core/types.ts';

const push = (steps: readonly Step[], x: number, y: number): [number, number] => {
  const px = Float64Array.of(x);
  const py = Float64Array.of(y);
  for (const step of steps) step.map(px, py, 1);
  return [px[0] as number, py[0] as number];
};

/** Jacobian determinant by central differences. */
function determinant(steps: readonly Step[], x: number, y: number, h = 1e-4): number {
  const [ax, ay] = push(steps, x + h, y);
  const [bx, by] = push(steps, x - h, y);
  const [cx, cy] = push(steps, x, y + h);
  const [dx, dy] = push(steps, x, y - h);
  return ((ax - bx) * (cy - dy) - (cx - dx) * (ay - by)) / (4 * h * h);
}

const near = (actual: number, expected: number, tolerance: number, label = ''): void =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label} ${actual} is not within ${tolerance} of ${expected}`);

const points: [number, number][] = [];
for (let i = 0; i < 60; i += 1) points.push([40 + ((i * 377.31) % 920), 30 + ((i * 211.77) % 640)]);

const row = { cx: 480, cy: 340, angle: 0.4, count: 7, spacing: 60, shift: 130, reach: 25 };
const maps: Record<string, Step[]> = {
  drop: [dropStep(500, 350, 60, 0)],
  tine: [rowStep({ ...row, count: 1 })],
  comb: [rowStep(row)],
  'wave comb': [rowStep({ ...row, amplitude: 30, wavelength: 170, phase: 0.6 })],
  'circular tine': [circularStep(500, 350, 160, 120, 40)],
  vortex: [vortexStep(500, 350, 260, 9)],
  ripple: [rippleStep(0, 0, 0.3, 40, 333)],
  stylus: strokeSteps([{ x: 300, y: 300 }, { x: 500, y: 380 }, { x: 620, y: 260 }], 45),
  breath: compile({ kind: 'breath', x: 400, y: 300, angle: 0.5, shift: 120, width: 90 }),
};

for (const [name, steps] of Object.entries(maps)) {
  test(`${name}: the Jacobian determinant is 1 everywhere`, () => {
    for (const [x, y] of points) near(determinant(steps, x, y), 1, 2e-4, `at ${x},${y}`);
  });
}

test('a drop maps |p - c|² to |p - c|² + r² along the same ray', () => {
  const step = dropStep(200, 100, 30, 0);
  const [x, y] = push([step], 240, 130);
  near(Math.hypot(x - 200, y - 100), Math.sqrt(50 * 50 + 30 * 30), 1e-9);
  near(Math.atan2(y - 100, x - 200), Math.atan2(30, 40), 1e-12);
});

test('a drop carries the area of a ring it lands inside out unchanged', () => {
  const polygon = (radius: number): [number, number][] => Array.from({ length: 4000 }, (_, i) => {
    const t = (i / 4000) * Math.PI * 2;
    return push([dropStep(500, 350, 40, 0)], 520 + radius * Math.cos(t), 360 + radius * Math.sin(t));
  });
  const area = (p: [number, number][]): number => p.reduce((sum, [x, y], i) => {
    const [u, v] = p[(i + 1) % p.length] as [number, number];
    return sum + (x * v - u * y) / 2;
  }, 0);
  // Both circles enclose the drop, so each gains exactly its area and the ring between them none.
  near(area(polygon(150)) - area(polygon(100)), Math.PI * (150 ** 2 - 100 ** 2), 40);
  near(area(polygon(100)), Math.PI * (100 ** 2 + 40 ** 2), 40);
});

test('a tine moves points only along itself, by z · exp(-d / reach)', () => {
  const [x, y] = push([rowStep({ cx: 0, cy: 0, angle: 0, count: 1, spacing: 1, shift: 80, reach: 20 })], 10, 30);
  near(x, 10 + 80 * Math.exp(-1.5), 1e-9);
  near(y, 30, 1e-12);
});

test('reversing a tine, a comb or a wave comb undoes it', () => {
  for (const shape of [{ ...row, count: 1 }, row, { ...row, amplitude: 30, wavelength: 170, phase: 0.6 }]) {
    for (const [x, y] of points) {
      const [u, v] = push([rowStep(shape), rowStep({ ...shape, shift: -shape.shift })], x, y);
      near(u, x, 1e-8);
      near(v, y, 1e-8);
    }
  }
});

test('the closed form for a row of tines equals the sum over its teeth', () => {
  for (const v of [-400, -93.2, -60, -31, 0, 4.4, 29.9, 30, 61, 250]) {
    let sum = 0;
    for (let i = 0; i < 7; i += 1) sum += Math.exp(-Math.abs(v - (i - 3) * 60) / 25);
    near(rowWeight(v, 7, 60, 25), sum, 1e-12, `v = ${v}`);
  }
});

test('circular tines and vortices keep every radius', () => {
  for (const step of [circularStep(500, 350, 160, 120, 40), vortexStep(500, 350, 260, 9)]) {
    for (const [x, y] of points) {
      const [u, v] = push([step], x, y);
      near(Math.hypot(u - 500, v - 350), Math.hypot(x - 500, y - 350), 1e-9);
    }
  }
});

test('a stylus carries the ink under it and leaves distant ink alone', () => {
  const steps = strokeSteps([{ x: 300, y: 350 }, { x: 420, y: 350 }], 40);
  const [x, y] = push(steps, 340, 350);
  assert.ok(x > 370, `ink under the point moved to ${x}`);
  near(y, 350, 3);
  assert.deepEqual(push(steps, 300, 600), [300, 600]);
});

test('part of a comb stroke never folds the bath', () => {
  const comb: Operation = { kind: 'comb', x: 500, y: 350, angle: 0, count: 9, spacing: 60, shift: 300, reach: 26 };
  for (const progress of [0.2, 0.5, 0.8]) {
    const steps = compile(comb, progress);
    let last = -Infinity;
    for (let x = -200; x < 1500; x += 5) {
      const [u] = push(steps, x, 350);
      assert.ok(u > last, `the map turned back at ${x}`);
      last = u;
    }
  }
});
