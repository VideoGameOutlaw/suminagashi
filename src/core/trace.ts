/**
 * The inverse view of the same mathematics: instead of pushing outlines
 * forwards, carry one point backwards through the steps. The first drop whose
 * disk contains the point decides its colour. The shader in gl.ts is this
 * function; this copy is the reference the tests compare with the outlines.
 */
import { KIND, rowWeight, type Step } from './steps.ts';
import { CLEAR } from './types.ts';

export function traceColor(steps: readonly Step[], startX: number, startY: number): number {
  let x = startX;
  let y = startY;
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const rows = (steps[i] as Step).code;
    for (let r = rows.length - 1; r >= 0; r -= 1) {
      const [cx, cy, size, tag, a, b, c, d, e, f, g, h, position, width] = rows[r] as Row;
      const kind = Math.floor(tag / 8);
      const dx = x - cx;
      const dy = y - cy;
      if (kind === KIND.drop) {
        const square = dx * dx + dy * dy;
        if (square < size * size) return tag % 8;
        const scale = Math.sqrt(1 - (size * size) / square);
        x = cx + dx * scale;
        y = cy + dy * scale;
      } else if (kind === KIND.row) {
        const moved = dx * a + dy * b;
        const across = dy * a - dx * b;
        const v = across - f * Math.sin(g * moved + h);
        const pull = e * rowWeight(v, c, d, size);
        let along = moved - pull;
        if (width > 0) {
          for (let k = 0; k < 24; k += 1) {
            const u = Math.min(1, Math.max(0, (position - along) / width));
            along = moved - pull * u * u * (3 - 2 * u);
          }
        }
        const lateral = v + f * Math.sin(g * along + h);
        x = cx + along * a - lateral * b;
        y = cy + along * b + lateral * a;
      } else if (kind === KIND.ripple) {
        const offset = c * Math.sin(d * (dx * a + dy * b));
        x += offset * b;
        y -= offset * a;
      } else {
        const rho = Math.hypot(dx, dy);
        let angle = 0;
        if (kind === KIND.circular) {
          angle = (a * Math.exp(-Math.abs(rho - size) / b) * rho) / (rho * rho + 400);
        } else if (rho < size) {
          const u = rho / size;
          angle = a * (kind === KIND.eddy ? (1 - u * u) ** 2 : (1 - u) ** 3);
        }
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        x = cx + dx * cos + dy * sin;
        y = cy + dy * cos - dx * sin;
      }
    }
  }
  return CLEAR;
}

type Row = [
  number, number, number, number, number, number, number,
  number, number, number, number, number, number, number,
];
