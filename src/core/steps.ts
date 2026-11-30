/**
 * The plane maps. Every step is a closed-form, area-preserving bijection
 * applied in place to parallel coordinate arrays.
 */
export interface Step {
  /** The same map as rows of 16 numbers, read backwards by the inverse tracer (see trace.ts). */
  readonly code: readonly (readonly number[])[];
  map(x: Float64Array, y: Float64Array, n: number): void;
  /** How many pieces an edge must be cut into before mapping, so that no bend is stepped over. */
  pieces(x0: number, y0: number, x1: number, y1: number): number;
  /** Outside this disk the step is the identity. */
  readonly support?: { readonly x: number; readonly y: number; readonly r: number };
  /** Present on drops: the disk of ink this step inserts. */
  readonly disk?: { readonly x: number; readonly y: number; readonly r: number; readonly color: number };
}

export const KIND = Object.freeze({ drop: 0, row: 1, circular: 2, eddy: 3, vortex: 4, ripple: 5 });
export const CODE_LENGTH = 16;

const at = (array: Float64Array, index: number): number => array[index] as number;
const MAX_PIECES = 64;
const cut = (extent: number, limit: number): number =>
  Math.min(MAX_PIECES, Math.max(1, Math.ceil(extent / limit)));

function segmentDistance(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const square = dx * dx + dy * dy;
  const t = square === 0 ? 0 : Math.min(1, Math.max(0, ((px - x0) * dx + (py - y0) * dy) / square));
  return Math.hypot(px - x0 - t * dx, py - y0 - t * dy);
}

/** Jaffer's drop: |p - c|² grows by exactly r², so area outside the new disk is conserved. */
export function dropStep(cx: number, cy: number, r: number, color: number): Step {
  const square = r * r;
  return {
    disk: { x: cx, y: cy, r, color },
    code: [[cx, cy, r, KIND.drop * 8 + color, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    map(x, y, n) {
      for (let i = 0; i < n; i += 1) {
        const dx = at(x, i) - cx;
        const dy = at(y, i) - cy;
        const scale = Math.sqrt(1 + square / Math.max(dx * dx + dy * dy, 1e-18));
        x[i] = cx + dx * scale;
        y[i] = cy + dy * scale;
      }
    },
    pieces(x0, y0, x1, y1) {
      const length = Math.hypot(x1 - x0, y1 - y0);
      if (length < r * 0.35) return 1;
      return cut(length, 0.6 * Math.max(r, segmentDistance(cx, cy, x0, y0, x1, y1)));
    },
  };
}

export interface RowShape {
  cx: number;
  cy: number;
  angle: number;
  count: number;
  spacing: number;
  shift: number;
  reach: number;
  amplitude?: number;
  wavelength?: number;
  phase?: number;
  /** Animation only: where the comb has got to along its path, and how soft the front is. */
  front?: { position: number; width: number };
}

/**
 * Sum of exp(-|v - v_i| / reach) over evenly spaced tines. The tines on each
 * side form a geometric series, so the cost does not depend on the tooth count.
 */
export function rowWeight(v: number, count: number, spacing: number, reach: number): number {
  const first = (-(count - 1) / 2) * spacing;
  const q = Math.exp(-spacing / reach);
  const series = (terms: number): number => (terms <= 0 ? 0 : (1 - Math.pow(q, terms)) / (1 - q));
  const below = Math.min(count, Math.max(0, Math.floor((v - first) / spacing) + 1));
  let sum = 0;
  if (below > 0) sum += Math.exp(-(v - first - (below - 1) * spacing) / reach) * series(below);
  if (below < count) sum += Math.exp(-(first + below * spacing - v) / reach) * series(count - below);
  return sum;
}

/** A row of tines, straight or carried along v = A sin(ks + phase). */
export function rowStep(row: RowShape): Step {
  const { cx, cy, count, spacing, shift, reach, front } = row;
  const c = Math.cos(row.angle);
  const s = Math.sin(row.angle);
  const amplitude = row.amplitude ?? 0;
  const k = (Math.PI * 2) / (row.wavelength ?? 1);
  const phase = row.phase ?? 0;
  const half = ((count - 1) / 2) * spacing + reach * 14 + Math.abs(amplitude);
  const limit = Math.min(count > 1 ? spacing / 3 : Infinity, reach);
  return {
    code: [[
      cx, cy, reach, KIND.row * 8,
      c, s, count, spacing,
      shift, amplitude, k, phase,
      front?.position ?? 0, front?.width ?? 0, 0, 0,
    ]],
    map(x, y, n) {
      for (let i = 0; i < n; i += 1) {
        const dx = at(x, i) - cx;
        const dy = at(y, i) - cy;
        const along = dx * c + dy * s;
        const across = dy * c - dx * s;
        if (across > half || across < -half) continue;
        const v = amplitude === 0 ? across : across - amplitude * Math.sin(k * along + phase);
        let pull = shift * rowWeight(v, count, spacing, reach);
        if (front) {
          const u = Math.min(1, Math.max(0, (front.position - along) / front.width));
          pull *= u * u * (3 - 2 * u);
        }
        const moved = along + pull;
        const lateral = amplitude === 0 ? across : v + amplitude * Math.sin(k * moved + phase);
        x[i] = cx + moved * c - lateral * s;
        y[i] = cy + moved * s + lateral * c;
      }
    },
    pieces(x0, y0, x1, y1) {
      const across = Math.abs((y1 - y0) * c - (x1 - x0) * s);
      const along = Math.abs((x1 - x0) * c + (y1 - y0) * s);
      const b0 = (y0 - cy) * c - (x0 - cx) * s;
      const b1 = (y1 - cy) * c - (x1 - cx) * s;
      if (Math.min(b0, b1) > half || Math.max(b0, b1) < -half) return 1;
      if (amplitude !== 0) {
        return cut(across + along * Math.min(1, Math.abs(amplitude * k)), limit);
      }
      return cut(across, limit);
    },
  };
}

/** A tine that travels round a circle: each radius turns as a rigid ring. */
export function circularStep(cx: number, cy: number, radius: number, shift: number, reach: number): Step {
  return {
    code: [[cx, cy, radius, KIND.circular * 8, shift, reach, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    map(x, y, n) {
      for (let i = 0; i < n; i += 1) {
        const dx = at(x, i) - cx;
        const dy = at(y, i) - cy;
        const rho = Math.hypot(dx, dy);
        // rho / (rho² + 400) is 1 / rho away from the hub and calm at it.
        const angle = (shift * Math.exp(-Math.abs(rho - radius) / reach) * rho) / (rho * rho + 400);
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        x[i] = cx + dx * c - dy * s;
        y[i] = cy + dx * s + dy * c;
      }
    },
    pieces(x0, y0, x1, y1) {
      const gap = segmentDistance(cx, cy, x0, y0, x1, y1);
      const length = Math.hypot(x1 - x0, y1 - y0);
      if (gap > radius + reach * 10) return 1;
      return cut(length, Math.min(reach / 2, Math.max(gap, 20) / 2));
    },
  };
}

/** A whirl of finite size: rotation by turn · (1 - rho/R)³, nothing outside R. */
export function vortexStep(cx: number, cy: number, radius: number, turn: number): Step {
  return {
    support: { x: cx, y: cy, r: radius },
    code: [[cx, cy, radius, KIND.vortex * 8, turn, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    map(x, y, n) {
      const square = radius * radius;
      for (let i = 0; i < n; i += 1) {
        const dx = at(x, i) - cx;
        const dy = at(y, i) - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= square) continue;
        const fade = 1 - Math.sqrt(d2) / radius;
        const angle = turn * fade * fade * fade;
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        x[i] = cx + dx * c - dy * s;
        y[i] = cy + dx * s + dy * c;
      }
    },
    pieces(x0, y0, x1, y1) {
      if (segmentDistance(cx, cy, x0, y0, x1, y1) > radius) return 1;
      return cut(Math.hypot(x1 - x0, y1 - y0), radius / (4 + 3 * Math.abs(turn)));
    },
  };
}

/** A plain shear whose offset is a sine of the distance along its axis. */
export function rippleStep(
  cx: number,
  cy: number,
  angle: number,
  amplitude: number,
  wavelength: number,
): Step {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = (Math.PI * 2) / wavelength;
  return {
    code: [[cx, cy, 0, KIND.ripple * 8, c, s, amplitude, k, 0, 0, 0, 0, 0, 0, 0, 0]],
    map(x, y, n) {
      for (let i = 0; i < n; i += 1) {
        const along = (at(x, i) - cx) * c + (at(y, i) - cy) * s;
        const offset = amplitude * Math.sin(k * along);
        x[i] = at(x, i) - offset * s;
        y[i] = at(y, i) + offset * c;
      }
    },
    pieces(x0, y0, x1, y1) {
      return cut(Math.abs((x1 - x0) * c + (y1 - y0) * s), wavelength / 10);
    },
  };
}

interface Eddy {
  x: number;
  y: number;
  turn: number;
}

/** Turn the plane inside each eddy by turn · (1 - rho²/R²)², in order. */
function eddiesStep(eddies: readonly Eddy[], radius: number): Step {
  const square = radius * radius;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const e of eddies) {
    x0 = Math.min(x0, e.x);
    x1 = Math.max(x1, e.x);
    y0 = Math.min(y0, e.y);
    y1 = Math.max(y1, e.y);
  }
  const support = {
    x: (x0 + x1) / 2,
    y: (y0 + y1) / 2,
    r: Math.hypot(x1 - x0, y1 - y0) / 2 + radius,
  };
  return {
    support,
    code: eddies.map((e) => [e.x, e.y, radius, KIND.eddy * 8, e.turn, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    map(x, y, n) {
      const reach2 = support.r * support.r;
      for (let i = 0; i < n; i += 1) {
        let px = at(x, i);
        let py = at(y, i);
        const gx = px - support.x;
        const gy = py - support.y;
        if (gx * gx + gy * gy > reach2) continue;
        for (const eddy of eddies) {
          const dx = px - eddy.x;
          const dy = py - eddy.y;
          const d2 = dx * dx + dy * dy;
          if (d2 >= square) continue;
          const fade = 1 - d2 / square;
          const angle = eddy.turn * fade * fade;
          const c = Math.cos(angle);
          const s = Math.sin(angle);
          px = eddy.x + dx * c - dy * s;
          py = eddy.y + dx * s + dy * c;
        }
        x[i] = px;
        y[i] = py;
      }
    },
    pieces(ax, ay, bx, by) {
      if (segmentDistance(support.x, support.y, ax, ay, bx, by) > support.r) return 1;
      return cut(Math.hypot(bx - ax, by - ay), radius / 4);
    },
  };
}

/** At the midpoint of a pair one width away, (1 - 1/4)² of the turn acts on each side. */
const PAIR_PULL = 2 * 0.5625;

/**
 * A stroke as a chain of eddy pairs. Between the two eddies the fluid moves
 * forward with the hand; outside them it returns. Rotations that depend only
 * on radius preserve area exactly, so the whole chain does too.
 */
export function strokeSteps(path: readonly { x: number; y: number }[], width: number, gain = 1): Step[] {
  const steps: Step[] = [];
  let group: Eddy[] = [];
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1];
    const b = path[i];
    if (!a || !b) continue;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1e-9) continue;
    const parts = Math.max(1, Math.ceil((length * gain) / (width * 0.22)));
    const ux = (b.x - a.x) / length;
    const uy = (b.y - a.y) / length;
    const turn = (length * gain) / parts / (PAIR_PULL * width);
    for (let j = 0; j < parts; j += 1) {
      const t = ((j + 0.5) / parts) * length;
      const x = a.x + ux * t;
      const y = a.y + uy * t;
      const left: Eddy = { x: x - uy * width, y: y + ux * width, turn: turn / 2 };
      const right: Eddy = { x: x + uy * width, y: y - ux * width, turn: -turn };
      // Half, whole, half keeps the pair symmetric to second order.
      group.push(left, right, left);
      if (group.length >= 9) {
        steps.push(eddiesStep(group, width * 2));
        group = [];
      }
    }
  }
  if (group.length) steps.push(eddiesStep(group, width * 2));
  return steps;
}
