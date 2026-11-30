import { applySteps, EMPTY_BATH, type Bath } from './core/ink.ts';
import type { Step } from './core/steps.ts';
import { PAPER, pigmentAt } from './core/palettes.ts';
import { SHEET } from './core/types.ts';
import { applyView, type View } from './view.ts';

export function drawInks(
  context: CanvasRenderingContext2D, bath: Bath, palette: readonly string[], view: View,
): void {
  context.save();
  applyView(context, view);
  for (const ink of bath.inks) {
    const [x0, y0, x1, y1] = ink.box;
    if (x1 < 0 || y1 < 0 || x0 > SHEET.width || y0 > SHEET.height) continue;
    context.beginPath();
    for (let i = 0; i < ink.n; i += 1) context.lineTo(ink.x[i] as number, ink.y[i] as number);
    context.fillStyle = pigmentAt(palette, ink.color);
    context.fill();
  }
  context.restore();
}

/** The renderer for browsers without WebGL2: the outlines themselves, filled in order. */
export class VectorPainter {
  private settled: Bath = EMPTY_BATH;

  draw(
    context: CanvasRenderingContext2D, steps: readonly Step[], palette: readonly string[],
    view: View, width: number, height: number, moving: boolean,
  ): void {
    context.fillStyle = PAPER;
    context.fillRect(0, 0, width, height);
    const kept = this.settled.steps;
    const prefix = kept.length <= steps.length && kept.every((step, i) => step === steps[i]);
    const base = prefix ? this.settled : EMPTY_BATH;
    const tolerance = (moving ? 0.7 : 0.25) / Math.min(1.5, view.scale);
    const bath = applySteps(base, steps.slice(base.steps.length), tolerance);
    if (!moving) this.settled = bath;
    drawInks(context, bath, palette, view);
  }
}
