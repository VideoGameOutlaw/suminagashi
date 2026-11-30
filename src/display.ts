import type { Step } from './core/steps.ts';
import { SHEET } from './core/types.ts';
import { replaySteps } from './core/ink.ts';
import { Tracer } from './gl.ts';
import { composeSheet, paintLift, paintTooth } from './paint.ts';
import { drawInks, VectorPainter } from './vector.ts';
import { fitView, scaleView, type View } from './view.ts';

export interface PaintOptions {
  readonly context: CanvasRenderingContext2D;
  readonly steps: readonly Step[];
  readonly palette: readonly string[];
  readonly paper: string;
  readonly width: number;
  readonly height: number;
  readonly ratio: number;
  /** The picture is changing, or has just changed: answer quickly. */
  readonly restless: boolean;
  /** Milliseconds since the last frame. */
  readonly gap: number;
  readonly lift: number;
  readonly wanted: boolean;
}

const SCALES = [1, 0.75, 0.55, 0.4, 0.28] as const;

/** Chooses a renderer, balances sharpness against speed, and composes the window. */
export class Display {
  private tracer: Tracer | null = null;
  private readonly vector = new VectorPainter();
  private level = 0;
  private slow = 0;
  private fast = 0;
  private stale = true;
  private drawnScale = 0;
  private bath = document.createElement('canvas');
  private sheet: HTMLCanvasElement | null = null;
  private sheetKey = '';
  private version = 0;
  private resets = 0;
  private waiting = false;
  private readonly changed: () => void;

  constructor(changed: () => void) {
    this.changed = changed;
    this.start();
  }

  private start(): void {
    try {
      const tracer = new Tracer();
      this.tracer = tracer;
      this.level = tracer.software ? 3 : 0;
      tracer.canvas.addEventListener('webglcontextlost', () => {
        // A graphics reset takes the context with it. Try a new one before settling for outlines.
        this.tracer = null;
        this.resets += 1;
        this.waiting = this.resets <= 2;
        if (this.waiting) {
          setTimeout(() => {
            this.waiting = false;
            this.start();
            this.changed();
          }, 600);
        } else this.changed();
      });
    } catch {
      this.tracer = null;
    }
  }

  get name(): string {
    return this.tracer ? 'Traced per pixel' : 'Drawn as outlines';
  }

  invalidate(): void {
    this.stale = true;
    this.version += 1;
  }

  private target(software: boolean): number {
    return software ? 8 : 24;
  }

  /** Lower the moving resolution when frames are slow, raise it when there is room. */
  private balance(gap: number): void {
    if (gap > 34) {
      this.slow += gap > 80 ? 3 : 1;
      this.fast = 0;
    } else {
      this.fast += gap < 20 ? 1 : 0;
      this.slow = Math.max(0, this.slow - 1);
    }
    if (this.slow > 6 && this.level < SCALES.length - 1) {
      this.level += 1;
      this.slow = 0;
    } else if (this.fast > 90 && this.level > 0) {
      this.level -= 1;
      this.fast = 0;
    }
  }

  /** Returns true while the picture can still be improved. */
  paint(o: PaintOptions): boolean {
    const { context, width, height, ratio } = o;
    if (o.lift < 1 || this.bath.width !== width || this.bath.height !== height) this.paintBath(o);
    let more = false;
    if (this.tracer && o.lift < 1) {
      more = o.restless || this.tracer.samples < this.target(this.tracer.software);
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    if (o.lift > 0) {
      const key = `${this.version}/${width}/${height}`;
      if (this.sheetKey !== key || !this.sheet) {
        const view = scaleView(fitView(width / ratio, height / ratio, false, Math.min(width, height) / ratio > 520 ? 62 : 16), ratio);
        this.sheet = this.composed(o.steps, o.palette, o.paper, view, width, height);
        this.sheetKey = key;
        this.stale = true;
      }
      paintLift(context, this.bath, this.sheet, width, height, ratio, o.lift);
    } else {
      context.drawImage(this.bath, 0, 0, width, height);
    }
    return more;
  }

  private paintBath(o: PaintOptions): void {
    const { width, height, ratio } = o;
    if (this.bath.width !== width || this.bath.height !== height) {
      this.bath.width = width;
      this.bath.height = height;
      this.stale = true;
    }
    const context = this.bath.getContext('2d', { alpha: false });
    if (!context) return;
    const view = scaleView(fitView(width / ratio, height / ratio, true), ratio);
    const { tracer } = this;
    if (this.waiting) return;
    if (tracer) {
      if (o.restless) this.balance(o.gap);
      const scale = o.restless ? (SCALES[this.level] ?? 1) : 1;
      const limit = this.target(tracer.software);
      if (!this.stale && scale === this.drawnScale && tracer.samples >= limit) return;
      const w = Math.max(1, Math.round(width * scale));
      const h = Math.max(1, Math.round(height * scale));
      if (this.stale || scale !== this.drawnScale) {
        tracer.begin({ steps: o.steps, palette: o.palette, paper: o.paper, view: scaleView(view, scale), width: w, height: h });
        this.stale = false;
        this.drawnScale = scale;
      }
      tracer.sample(tracer.software ? 1 : this.level > 1 && o.restless ? 1 : 4);
      context.imageSmoothingQuality = 'high';
      context.drawImage(tracer.present(), 0, 0, width, height);
    } else {
      if (!this.stale && this.drawnScale === (o.restless ? 0.5 : 1)) return;
      this.vector.draw(context, o.steps, o.palette, view, width, height, o.restless);
      this.drawnScale = o.restless ? 0.5 : 1;
      this.stale = false;
    }
    paintTooth(context, width, height);
  }

  /** A small picture of a finished sheet, or null without a tracer (outlines would be slow to build). */
  thumbnail(steps: readonly Step[], palette: readonly string[], paper: string, width: number, height: number): HTMLCanvasElement | null {
    if (!this.tracer) return null;
    const scale = Math.max(width / SHEET.width, height / SHEET.height);
    const view: View = { scale, x: 0, y: 0, width, height, turned: false };
    const canvas = this.flat(steps, palette, paper, view, width, height);
    this.changed();
    return canvas;
  }

  /** A flat picture of the sheet, then paper around it. */
  private composed(
    steps: readonly Step[], palette: readonly string[], paper: string, view: View, width: number, height: number,
  ): HTMLCanvasElement {
    const flat = this.flat(steps, palette, paper, view, width, height);
    return composeSheet((context) => context.drawImage(flat, 0, 0), view, width, height);
  }

  private flat(
    steps: readonly Step[], palette: readonly string[], paper: string, view: View, width: number, height: number,
  ): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('This browser could not make a canvas that large.');
    const { tracer } = this;
    if (tracer) {
      // Tiles keep each pass short and within the size limits of any device.
      const side = 1000;
      for (let y = 0; y < height; y += side) {
        for (let x = 0; x < width; x += side) {
          const w = Math.min(side, width - x);
          const h = Math.min(side, height - y);
          tracer.begin({ steps, palette, paper, view: { ...view, x: view.x - x, y: view.y - y }, width: w, height: h });
          for (let i = 0; i < (tracer.software ? 6 : 16); i += tracer.software ? 2 : 4) tracer.sample(tracer.software ? 2 : 4);
          context.drawImage(tracer.present(), x, y);
        }
      }
      this.stale = true;
    } else {
      context.fillStyle = paper;
      context.fillRect(0, 0, width, height);
      drawInks(context, replaySteps(steps, 0.15 / view.scale), palette, view);
    }
    return canvas;
  }

  async snapshot(
    steps: readonly Step[], palette: readonly string[], paper: string, scale: number, print: boolean,
  ): Promise<HTMLCanvasElement> {
    const width = SHEET.width * scale;
    const height = SHEET.height * scale;
    const view: View = { scale, x: 0, y: 0, width, height, turned: false };
    await new Promise((resolve) => setTimeout(resolve, 30));
    const canvas = print
      ? this.composed(steps, palette, paper, view, width, height)
      : this.flat(steps, palette, paper, view, width, height);
    this.changed();
    return canvas;
  }
}
