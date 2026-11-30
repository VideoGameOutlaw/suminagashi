/**
 * Ink outlines as samples of an exact curve.
 *
 * An outline starts as a circle, parameterised by angle t. Every vertex keeps
 * its t, and its position is always f(t): the circle pushed through every step
 * since the drop fell. A new vertex is never interpolated between neighbours;
 * it is computed from the circle. So vertices can be thrown away where the
 * outline is straight and brought back later without any accumulated error.
 */
import { compile } from './operations.ts';
import type { Step } from './steps.ts';
import { SHEET, type Operation } from './types.ts';

export interface Ink {
  readonly color: number;
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  /** Index of the first step that acts on this ink. */
  readonly born: number;
  readonly n: number;
  readonly t: Float64Array;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly box: readonly [number, number, number, number];
}

export interface Bath {
  readonly steps: readonly Step[];
  readonly inks: readonly Ink[];
}

export const EMPTY_BATH: Bath = { steps: [], inks: [] };
const TAU = Math.PI * 2;
const FOLD = 1e9;
/** Outside the sheet the tolerance relaxes to this many times its value. */
const FAR_FACTOR = 40;

/** Growable scratch columns, reused between calls. */
class Columns {
  t = new Float64Array(1 << 14);
  x = new Float64Array(1 << 14);
  y = new Float64Array(1 << 14);
  n = 0;
  push(t: number, x: number, y: number): void {
    if (this.n === this.t.length) {
      for (const key of ['t', 'x', 'y'] as const) {
        const next = new Float64Array(this.n * 2);
        next.set(this[key]);
        this[key] = next;
      }
    }
    this.t[this.n] = t;
    this.x[this.n] = x;
    this.y[this.n] = y;
    this.n += 1;
  }
}

const first = new Columns();
const second = new Columns();
const px = new Float64Array(1);
const py = new Float64Array(1);

const at = (array: Float64Array, index: number): number => array[index] as number;

/** f(t): evaluate the outline exactly, writing to px and py. */
function locate(ink: Ink, t: number, steps: readonly Step[], end: number): void {
  let x = ink.cx + Math.cos(t) * ink.r;
  let y = ink.cy + Math.sin(t) * ink.r;
  for (let i = ink.born; i < end; i += 1) {
    const step = steps[i] as Step;
    const { disk } = step;
    if (disk) {
      // Most of a chain is drops; inlining their map avoids the call and the array traffic.
      const dx = x - disk.x;
      const dy = y - disk.y;
      const scale = Math.sqrt(1 + (disk.r * disk.r) / Math.max(dx * dx + dy * dy, 1e-18));
      x = disk.x + dx * scale;
      y = disk.y + dy * scale;
    } else {
      px[0] = x;
      py[0] = y;
      step.map(px, py, 1);
      x = px[0] as number;
      y = py[0] as number;
    }
  }
  px[0] = x;
  py[0] = y;
}

export function pointOn(ink: Ink, t: number, bath: Bath): { x: number; y: number } {
  locate(ink, t, bath.steps, bath.steps.length);
  return { x: at(px, 0), y: at(py, 0) };
}

function toleranceAt(x: number, y: number, tolerance: number): number {
  const outside = Math.max(-x, x - SHEET.width, -y, y - SHEET.height);
  return outside <= 2 ? tolerance : tolerance * Math.min(FAR_FACTOR, 1 + (outside - 2) / 3);
}

function offChord(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const square = dx * dx + dy * dy;
  const u = square === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / square));
  return Math.hypot(x - ax - u * dx, y - ay - u * dy);
}

/** Curvature of the circle through three points; infinite where the outline turns by over 60°. */
function bend(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  const ux = bx - ax;
  const uy = by - ay;
  const vx = cx - bx;
  const vy = cy - by;
  const lengths = (ux * ux + uy * uy) * (vx * vx + vy * vy);
  const dot = ux * vx + uy * vy;
  if (dot <= 0 || dot * dot < lengths * 0.25) return FOLD;
  const product = lengths * ((cx - ax) ** 2 + (cy - ay) ** 2);
  return product === 0 ? 0 : (2 * Math.abs(ux * vy - uy * vx)) / Math.sqrt(product);
}

function split(
  out: Columns, ink: Ink, steps: readonly Step[], tolerance: number,
  t0: number, x0: number, y0: number, t1: number, x1: number, y1: number, force: number, depth: number,
): void {
  const length = Math.hypot(x1 - x0, y1 - y0);
  if (depth > 40 || length < tolerance * 0.01 || t1 - t0 < 1e-13) return;
  const tm = (t0 + t1) / 2;
  locate(ink, tm, steps, steps.length);
  const x = at(px, 0);
  const y = at(py, 0);
  const error = offChord(x, y, x0, y0, x1, y1);
  if (error > tolerance * 0.8 || force > 0) {
    split(out, ink, steps, tolerance, t0, x0, y0, tm, x, y, force - 1, depth + 1);
    out.push(tm, x, y);
    split(out, ink, steps, tolerance, tm, x, y, t1, x1, y1, force - 1, depth + 1);
  } else if (error > tolerance * 0.12) {
    out.push(tm, x, y);
  }
}

/** Add exact points where the outline bends away from its chords. */
function refine(source: Columns, out: Columns, ink: Ink, steps: readonly Step[], tolerance: number): void {
  out.n = 0;
  const { t, x, y, n } = source;
  let previous = bend(at(x, n - 1), at(y, n - 1), at(x, 0), at(y, 0), at(x, 1), at(y, 1));
  const start = previous;
  for (let i = 0; i < n; i += 1) {
    const j = i + 1 === n ? 0 : i + 1;
    const k = j + 1 === n ? 0 : j + 1;
    const ax = at(x, i);
    const ay = at(y, i);
    const bx = at(x, j);
    const by = at(y, j);
    const next = j === 0 ? start : bend(ax, ay, bx, by, at(x, k), at(y, k));
    out.push(at(t, i), ax, ay);
    const square = (bx - ax) ** 2 + (by - ay) ** 2;
    const limit = toleranceAt((ax + bx) / 2, (ay + by) / 2, tolerance);
    const length = Math.sqrt(square);
    const curvature = Math.max(previous, next);
    // At a fold the edge may be short because it jumps across the mouth of a hairpin, so always look.
    const fold = curvature === FOLD && length > limit * 0.1;
    const estimate = Math.min((curvature * square) / 8, length / 2);
    if (fold || estimate > limit * 0.8) {
      const force = Math.min(2, Math.max(0, Math.floor(Math.log(estimate / limit) / Math.log(4))));
      split(out, ink, steps, limit, at(t, i), ax, ay, j === 0 ? at(t, 0) + TAU : at(t, j), bx, by, force, 0);
    }
    previous = next;
  }
}

/** Drop vertices that lie on the chord of their neighbours; never two in a row. */
function thin(source: Columns, tolerance: number): void {
  const { t, x, y, n } = source;
  if (n <= 12) return;
  let kept = 1;
  let removed = false;
  for (let i = 1; i < n; i += 1) {
    const j = i + 1 === n ? 0 : i + 1;
    const ax = at(x, kept - 1);
    const ay = at(y, kept - 1);
    const bx = at(x, j);
    const by = at(y, j);
    const cx = at(x, i);
    const cy = at(y, i);
    const limit = toleranceAt(cx, cy, tolerance);
    if (
      !removed &&
      i < n - 1 &&
      (bx - ax) ** 2 + (by - ay) ** 2 < 900 &&
      offChord(cx, cy, ax, ay, bx, by) < limit * 0.1
    ) {
      removed = true;
      continue;
    }
    t[kept] = at(t, i);
    x[kept] = cx;
    y[kept] = cy;
    kept += 1;
    removed = false;
  }
  source.n = kept;
}

function finish(ink: Ink, columns: Columns): Ink {
  const { n } = columns;
  const x = columns.x.slice(0, n);
  const y = columns.y.slice(0, n);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < n; i += 1) {
    const u = at(x, i);
    const v = at(y, i);
    if (u < x0) x0 = u;
    if (u > x1) x1 = u;
    if (v < y0) y0 = v;
    if (v > y1) y1 = v;
  }
  return { ...ink, n, t: columns.t.slice(0, n), x, y, box: [x0, y0, x1, y1] };
}

function clearOf(ink: Ink, drop: { x: number; y: number; r: number }): boolean {
  const [x0, y0, x1, y1] = ink.box;
  const gap = Math.max(x0 - drop.x, drop.x - x1, y0 - drop.y, drop.y - y1);
  return gap > drop.r * 4;
}

function deform(ink: Ink, steps: readonly Step[], index: number, tolerance: number): Ink {
  const step = steps[index] as Step;
  const { support } = step;
  if (support) {
    const [x0, y0, x1, y1] = ink.box;
    if (x0 > support.x + support.r || x1 < support.x - support.r) return ink;
    if (y0 > support.y + support.r || y1 < support.y - support.r) return ink;
  }
  first.n = 0;
  if (step.disk && index % 6 !== 5 && clearOf(ink, step.disk)) {
    // Far from a drop the map is almost a translation: move the points, refine at a later step.
    for (let i = 0; i < ink.n; i += 1) first.push(at(ink.t, i), at(ink.x, i), at(ink.y, i));
    step.map(first.x, first.y, first.n);
    return finish(ink, first);
  }
  for (let i = 0; i < ink.n; i += 1) {
    const j = i + 1 === ink.n ? 0 : i + 1;
    const ax = at(ink.x, i);
    const ay = at(ink.y, i);
    const bx = at(ink.x, j);
    const by = at(ink.y, j);
    const t0 = at(ink.t, i);
    first.push(t0, ax, ay);
    const pieces = step.pieces(ax, ay, bx, by);
    if (pieces > 1) {
      const t1 = j === 0 ? at(ink.t, 0) + TAU : at(ink.t, j);
      for (let p = 1; p < pieces; p += 1) {
        const t = t0 + ((t1 - t0) * p) / pieces;
        locate(ink, t, steps, index);
        first.push(t, at(px, 0), at(py, 0));
      }
    }
  }
  step.map(first.x, first.y, first.n);
  // `refine` sees only the steps applied so far.
  const past = steps.length === index + 1 ? steps : steps.slice(0, index + 1);
  refine(first, second, ink, past, tolerance);
  thin(second, tolerance);
  return finish(ink, second);
}

function disk(step: NonNullable<Step['disk']>, born: number, tolerance: number): Ink {
  const segments = Math.min(
    160,
    Math.max(16, Math.ceil(Math.PI / Math.acos(Math.max(0.5, 1 - tolerance / Math.max(step.r, tolerance))))),
  );
  const ink: Ink = {
    color: step.color, cx: step.x, cy: step.y, r: step.r, born,
    n: 0, t: new Float64Array(0), x: new Float64Array(0), y: new Float64Array(0), box: [0, 0, 0, 0],
  };
  first.n = 0;
  for (let i = 0; i < segments; i += 1) {
    const t = (i / segments) * TAU;
    first.push(t, step.x + Math.cos(t) * step.r, step.y + Math.sin(t) * step.r);
  }
  return finish(ink, first);
}

export function applySteps(bath: Bath, added: readonly Step[], tolerance: number): Bath {
  if (!added.length) return bath;
  const steps = [...bath.steps];
  let inks: Ink[] = [...bath.inks];
  for (const step of added) {
    steps.push(step);
    const index = steps.length - 1;
    const past = steps;
    inks = inks.map((ink) => deform(ink, past, index, tolerance));
    if (step.disk && step.disk.r > 0) inks.push(disk(step.disk, steps.length, tolerance));
  }
  return { steps, inks };
}

export function apply(bath: Bath, operation: Operation, tolerance: number, progress = 1): Bath {
  return applySteps(bath, compile(operation, progress), tolerance);
}

export function replay(operations: readonly Operation[], tolerance: number): Bath {
  let bath = EMPTY_BATH;
  for (const operation of operations) bath = apply(bath, operation, tolerance);
  return verify(bath, tolerance);
}

const PROBES = [0.5, 0.26, 0.77] as const;

/**
 * A hairpin can be squeezed below the tolerance by one pass and stretched open
 * by the next. This checks three true points of every edge on the sheet against
 * its chord, and subdivides the edges that miss, until none do.
 */
export function verify(bath: Bath, tolerance: number): Bath {
  const inks = bath.inks.map((ink) => {
    let current = ink;
    for (let round = 0; round < 6; round += 1) {
      const next = verifyInk(current, bath.steps, tolerance);
      if (next === current) break;
      current = next;
    }
    return current;
  });
  return { steps: bath.steps, inks };
}

function verifyInk(ink: Ink, steps: readonly Step[], tolerance: number): Ink {
  const [x0, y0, x1, y1] = ink.box;
  if (x0 > SHEET.width || x1 < 0 || y0 > SHEET.height || y1 < 0) return ink;
  const on = (x: number, y: number): boolean => x > -2 && x < SHEET.width + 2 && y > -2 && y < SHEET.height + 2;
  first.n = 0;
  for (let i = 0; i < ink.n; i += 1) {
    const j = i + 1 === ink.n ? 0 : i + 1;
    const ax = at(ink.x, i);
    const ay = at(ink.y, i);
    const bx = at(ink.x, j);
    const by = at(ink.y, j);
    const t0 = at(ink.t, i);
    first.push(t0, ax, ay);
    if (!on(ax, ay) && !on(bx, by)) continue;
    const t1 = j === 0 ? at(ink.t, 0) + TAU : at(ink.t, j);
    for (const u of PROBES) {
      locate(ink, t0 + (t1 - t0) * u, steps, steps.length);
      if (offChord(at(px, 0), at(py, 0), ax, ay, bx, by) > tolerance) {
        split(first, ink, steps, tolerance, t0, ax, ay, t1, bx, by, 1, 0);
        break;
      }
    }
  }
  return first.n === ink.n ? ink : finish(ink, first);
}

export function vertexCount(bath: Bath): number {
  return bath.inks.reduce((sum, ink) => sum + ink.n, 0);
}

export function inkArea(ink: Ink): number {
  let area = 0;
  for (let i = 0, j = ink.n - 1; i < ink.n; j = i, i += 1) {
    area += at(ink.x, j) * at(ink.y, i) - at(ink.x, i) * at(ink.y, j);
  }
  return area / 2;
}

/** Largest distance from the true outline to its polyline, over edges on the sheet. */
export function chordError(bath: Bath, samples: readonly number[] = [0.29, 0.5, 0.73]): number {
  let worst = 0;
  const on = (x: number, y: number): boolean => x >= 0 && x <= SHEET.width && y >= 0 && y <= SHEET.height;
  for (const ink of bath.inks) {
    for (let i = 0; i < ink.n; i += 1) {
      const j = i + 1 === ink.n ? 0 : i + 1;
      const ax = at(ink.x, i);
      const ay = at(ink.y, i);
      const bx = at(ink.x, j);
      const by = at(ink.y, j);
      if (!on(ax, ay) || !on(bx, by)) continue;
      const t0 = at(ink.t, i);
      const t1 = j === 0 ? at(ink.t, 0) + TAU : at(ink.t, j);
      for (const u of samples) {
        locate(ink, t0 + (t1 - t0) * u, bath.steps, bath.steps.length);
        worst = Math.max(worst, offChord(at(px, 0), at(py, 0), ax, ay, bx, by));
      }
    }
  }
  return worst;
}

export function replaySteps(steps: readonly Step[], tolerance: number): Bath {
  return verify(applySteps(EMPTY_BATH, steps, tolerance), tolerance);
}
