import { MAX_OPERATIONS, MAX_POINTS, freshDocument, quantise } from './core/codec.ts';
import { compile } from './core/operations.ts';
import { PAPER, type Palette } from './core/palettes.ts';
import type { Step } from './core/steps.ts';
import { momentAt, schedule, stepsAt } from './core/timeline.ts';
import { clamp, SHEET, type MarblingDocument, type Operation, type Point } from './core/types.ts';
import { Display } from './display.ts';
import { drawCursor, drawTool } from './guides.ts';
import { defaultSettings, gestureOperation, type Gesture, type Settings, type ToolId } from './tools.ts';
import { fitView, toSheet, type View } from './view.ts';

export interface StudioChange {
  readonly status: string;
  /** False while an animation is running. */
  readonly final: boolean;
}

interface Drag {
  id: number;
  start: Point;
  point: Point;
  path: Point[];
  wound: number;
  started: number;
  lastAngle: number | null;
}

export class Studio {
  readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly display: Display;
  private readonly onChange: (change: StudioChange) => void;
  document: MarblingDocument = freshDocument();
  private compiled: Step[][] = [];
  private undone: Operation[] = [];
  tool: ToolId = 'drop';
  color = 0;
  settings: Settings = defaultSettings();
  title = 'Clear water';
  reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private drag: Drag | null = null;
  private cursor: Point | null = null;
  private playing: { timeline: ReturnType<typeof schedule>; time: number; last: number; finish: () => void } | null = null;
  private lift = 0;
  private liftGoal = 0;
  private lastFrame = 0;
  private lastChange = 0;
  private frame = 0;
  private moving: readonly Step[] | null = null;
  /** Called after each painted frame; used by the recorder. */
  onFrame: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement, onChange: (change: StudioChange) => void) {
    this.canvas = canvas;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('This browser cannot draw on a canvas, so the studio cannot open.');
    this.context = context;
    this.onChange = onChange;
    this.display = new Display(() => this.invalidate());
    canvas.dataset.renderer = this.display.name;
    this.bindPointer();
    new ResizeObserver(() => this.invalidate()).observe(canvas);
    document.addEventListener('visibilitychange', () => {
      if (this.playing) this.playing.last = performance.now();
      this.lastFrame = 0;
      this.schedule();
    });
    this.invalidate();
  }

  get busy(): boolean {
    return this.playing !== null;
  }
  get canUndo(): boolean {
    return this.document.operations.length > 0 && !this.busy;
  }
  get canRedo(): boolean {
    return this.undone.length > 0 && !this.busy;
  }
  get print(): boolean {
    return this.liftGoal === 1;
  }
  get steps(): Step[] {
    return this.compiled.flat();
  }
  get renderer(): string {
    return this.display.name;
  }

  private notify(status: string, final = true): void {
    this.onChange({ status, final });
  }

  invalidate(): void {
    this.canvas.dataset.settled = 'false';
    this.display.invalidate();
    this.lastChange = performance.now();
    this.schedule();
  }

  private schedule(): void {
    if (this.frame || document.hidden) return;
    this.frame = requestAnimationFrame((time) => {
      this.frame = 0;
      this.draw(time);
    });
  }

  view(): View {
    const { width, height } = this.canvas.getBoundingClientRect();
    return fitView(width, height, true);
  }

  private draw(now: number): void {
    const box = this.canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(box.width * ratio));
    const height = Math.max(1, Math.round(box.height * ratio));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.display.invalidate();
    }
    const gap = this.lastFrame ? now - this.lastFrame : 16;
    this.lastFrame = now;
    let animated = false;
    let steps: readonly Step[] = this.moving ?? this.steps;
    let showing: { operation: Operation; along: number }[] = [];
    if (this.playing) {
      const play = this.playing;
      // Slow frames stretch the animation rather than skipping over it.
      play.time += Math.min(120, now - play.last);
      play.last = now;
      const { operations } = this.document;
      const moment = momentAt(play.timeline, operations, play.time);
      steps = stepsAt(moment, operations, this.compiled);
      showing = moment.active.flatMap(({ index, progress }) => {
        const operation = operations[index];
        return operation ? [{ operation, along: frontOf(operation, progress) }] : [];
      });
      this.display.invalidate();
      animated = true;
      if (play.time >= play.timeline.total) {
        steps = this.steps;
        this.playing = null;
        animated = false;
        showing = [];
        this.lastChange = now;
        play.finish();
      } else {
        this.notify(`Making ${this.title}: ${moment.done} of ${operations.length}`, false);
      }
    }
    const interacting = this.drag !== null;
    if (interacting && this.tool === 'drop') {
      this.refreshDrag();
      steps = this.moving ?? steps;
    }
    const restless = animated || interacting || now - this.lastChange < 140;
    if (this.lift !== this.liftGoal) {
      const rate = this.reducedMotion ? Infinity : gap / 1500;
      this.lift = this.liftGoal > this.lift ? Math.min(1, this.lift + rate) : Math.max(0, this.lift - rate * 1.6);
    }
    const lifting = this.lift !== this.liftGoal;
    const more = this.display.paint({
      context: this.context, steps, palette: this.document.palette, paper: PAPER,
      width, height, ratio, restless, gap, lift: this.lift,
      wanted: this.document.operations.length > 0 || this.drag !== null,
    });
    if (this.lift === 0) this.drawGuides(box.width, box.height, ratio, showing);
    this.onFrame?.();
    const unsettled = animated || lifting || more || restless || (interacting && this.tool === 'drop');
    this.canvas.dataset.settled = String(!unsettled);
    if (unsettled) this.schedule();
    else this.lastFrame = 0;
  }

  private drawGuides(width: number, height: number, ratio: number, showing: { operation: Operation; along: number }[]): void {
    const view = fitView(width, height, true);
    this.context.save();
    this.context.scale(ratio, ratio);
    for (const { operation, along } of showing) drawTool(this.context, view, operation, along);
    if (this.drag) {
      const operation = this.gesture();
      if (operation) drawTool(this.context, view, operation, 'shift' in operation ? operation.shift : 0);
    }
    if (this.cursor) drawCursor(this.context, view, this.cursor);
    this.context.restore();
  }

  // Editing -----------------------------------------------------------------

  private append(operation: Operation): void {
    const exact = quantise(operation);
    this.document.operations.push(exact);
    this.compiled.push(compile(exact));
  }

  commit(operation: Operation): void {
    if (this.busy) return;
    if (this.document.operations.length >= MAX_OPERATIONS) {
      this.notify(`A bath holds up to ${MAX_OPERATIONS} operations`);
      return;
    }
    this.append(operation);
    this.undone = [];
    this.title = 'Free marbling';
    this.invalidate();
    this.notify('Added');
  }

  undo(): void {
    if (!this.canUndo) return;
    const operation = this.document.operations.pop();
    this.compiled.pop();
    if (operation) this.undone.push(operation);
    this.title = 'Free marbling';
    this.invalidate();
    this.notify('Undone');
  }

  redo(): void {
    const operation = this.busy ? undefined : this.undone.pop();
    if (!operation) return;
    this.append(operation);
    this.invalidate();
    this.notify('Redone');
  }

  private load(operations: readonly Operation[], title: string): void {
    this.stop();
    this.setPrint(false);
    this.document.operations = [];
    this.compiled = [];
    for (const operation of operations) this.append(operation);
    this.undone = [];
    this.title = title;
    this.invalidate();
  }

  clear(): void {
    this.load([], 'Clear water');
    this.notify('A clear bath');
  }

  open(document: MarblingDocument, title: string): void {
    this.document = { ...document, operations: [] };
    this.load(document.operations, title);
    this.notify(`${title} is ready`);
  }

  async make(operations: readonly Operation[], title: string, animate = true): Promise<void> {
    this.load(operations, title);
    if (animate && !this.reducedMotion) await this.play();
    this.notify(`${title} is ready`);
  }

  /** Run the making-of from clear water. */
  play(): Promise<void> {
    this.stop();
    if (!this.document.operations.length) return Promise.resolve();
    this.setPrint(false);
    return new Promise((finish) => {
      this.playing = { timeline: schedule(this.document.operations), time: 0, last: performance.now(), finish };
      this.notify(`Making ${this.title}`, false);
      this.schedule();
    });
  }

  /** Jump to the end of a running animation. */
  stop(): void {
    const play = this.playing;
    if (!play) return;
    this.playing = null;
    this.invalidate();
    play.finish();
  }

  setPrint(print: boolean): void {
    if (print) this.stop();
    this.liftGoal = print ? 1 : 0;
    this.canvas.dataset.settled = 'false';
    this.lastFrame = 0;
    this.schedule();
  }

  setTool(tool: ToolId): void {
    this.tool = tool;
    this.cancel();
  }

  setPalette(colors: readonly string[]): void {
    this.document.palette = [...colors];
    this.invalidate();
    this.notify('Pigments changed', !this.busy);
  }

  setPigment(index: number, color: string): void {
    this.document.palette[index] = color;
    this.invalidate();
    this.notify('Pigment changed', !this.busy);
  }

  // Gestures ----------------------------------------------------------------

  private gesture(): Operation | null {
    const { drag } = this;
    if (!drag) return null;
    const gesture: Gesture = {
      tool: this.tool, settings: this.settings[this.tool], color: this.color,
      seed: (this.document.seed * 31 + this.document.operations.length * 7919) % 0x7fffffff,
      start: drag.start, point: drag.point, path: drag.path, wound: drag.wound,
      held: performance.now() - drag.started,
    };
    return gestureOperation(gesture);
  }

  private refreshDrag(): void {
    const operation = this.gesture();
    this.moving = operation ? [...this.steps, ...compile(operation)] : null;
    this.display.invalidate();
  }

  private cancel(): void {
    this.drag = null;
    this.moving = null;
    this.invalidate();
  }

  private locate(event: PointerEvent): Point {
    const box = this.canvas.getBoundingClientRect();
    const p = toSheet(this.view(), event.clientX - box.left, event.clientY - box.top);
    return { x: clamp(p.x, -50, SHEET.width + 50), y: clamp(p.y, -50, SHEET.height + 50) };
  }

  private bindPointer(): void {
    const { canvas } = this;
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || this.drag) return;
      event.preventDefault();
      canvas.focus({ preventScroll: true });
      this.cursor = null;
      if (this.busy) {
        this.stop();
        return;
      }
      if (this.print) {
        this.setPrint(false);
        this.notify('Back to the bath');
        return;
      }
      canvas.setPointerCapture(event.pointerId);
      const start = this.locate(event);
      this.drag = { id: event.pointerId, start, point: start, path: [start], wound: 0, started: performance.now(), lastAngle: null };
      this.refreshDrag();
      this.schedule();
    });
    canvas.addEventListener('pointermove', (event) => {
      const { drag } = this;
      if (!drag || drag.id !== event.pointerId) return;
      const events = event.getCoalescedEvents?.() ?? [];
      for (const each of events.length ? events : [event]) {
        const p = this.locate(each);
        drag.point = p;
        const tail = drag.path[drag.path.length - 1];
        if (tail && Math.hypot(p.x - tail.x, p.y - tail.y) > 5 && drag.path.length < MAX_POINTS) drag.path.push(p);
        if (Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > 10) {
          const angle = Math.atan2(p.y - drag.start.y, p.x - drag.start.x);
          if (drag.lastAngle !== null) {
            let turn = angle - drag.lastAngle;
            if (turn > Math.PI) turn -= Math.PI * 2;
            if (turn < -Math.PI) turn += Math.PI * 2;
            drag.wound += turn;
          }
          drag.lastAngle = angle;
        }
      }
      this.refreshDrag();
      this.schedule();
    });
    const end = (event: PointerEvent, keep: boolean): void => {
      if (!this.drag || this.drag.id !== event.pointerId) return;
      const operation = keep ? this.gesture() : null;
      this.cancel();
      if (operation) this.commit(operation);
    };
    canvas.addEventListener('pointerup', (event) => end(event, true));
    canvas.addEventListener('pointercancel', (event) => end(event, false));
    canvas.addEventListener('blur', () => {
      this.cursor = null;
      this.schedule();
    });
  }

  /** Keyboard marbling: arrows move a cursor, Enter applies the tool there. */
  handleKey(event: KeyboardEvent): boolean {
    if (event.key === 'Escape' && (this.busy || this.print || this.drag)) {
      this.stop();
      if (this.drag) this.cancel();
      if (this.print) this.setPrint(false);
      this.notify('Ready');
      return true;
    }
    if (this.busy || this.print) return false;
    const arrows: Record<string, readonly [number, number]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    };
    const cursor = this.cursor ?? { x: SHEET.width / 2, y: SHEET.height / 2 };
    const arrow = arrows[event.key];
    if (arrow) {
      const step = event.shiftKey ? 4 : 20;
      const [u, v] = this.view().turned ? [arrow[1], -arrow[0]] : arrow;
      this.cursor = { x: clamp(cursor.x + u * step, 0, SHEET.width), y: clamp(cursor.y + v * step, 0, SHEET.height) };
      this.schedule();
      return true;
    }
    if (event.key !== 'Enter' && event.key !== ' ') return false;
    this.cursor = cursor;
    const reach = { x: cursor.x, y: Math.min(SHEET.height, cursor.y + 110) };
    const still = this.tool === 'drop' || this.tool === 'sprinkle' || this.tool === 'vortex' || this.tool === 'circular';
    const path = Array.from({ length: 12 }, (_, i) => ({ x: cursor.x, y: cursor.y + (reach.y - cursor.y) * (i / 11) }));
    const operation = gestureOperation({
      tool: this.tool, settings: this.settings[this.tool], color: this.color,
      seed: (this.document.seed * 31 + this.document.operations.length * 7919) % 0x7fffffff,
      start: cursor, point: still ? cursor : reach, path, wound: 0, held: 0,
    });
    if (operation) this.commit(operation);
    return true;
  }

  thumbnail(operations: readonly Operation[], width: number, height: number, palette?: Palette): HTMLCanvasElement | null {
    const colors = palette?.pigments.map((pigment) => pigment.color) ?? this.document.palette;
    return this.display.thumbnail(operations.flatMap((operation) => compile(operation)), colors, PAPER, width, height);
  }

  /** The finished sheet at any size, for export. */
  snapshot(scale: number, print: boolean): Promise<HTMLCanvasElement> {
    return this.display.snapshot(this.steps, this.document.palette, PAPER, scale, print);
  }
}

/** Where the pins are drawn while a comb crosses the sheet. */
function frontOf(operation: Operation, progress: number): number {
  if (operation.kind !== 'comb' && operation.kind !== 'wave') return 0;
  const sign = operation.shift < 0 ? -1 : 1;
  const c = Math.cos(operation.angle) * sign;
  const s = Math.sin(operation.angle) * sign;
  const corners = [0, SHEET.width].flatMap((x) =>
    [0, SHEET.height].map((y) => (x - operation.x) * c + (y - operation.y) * s));
  const width = Math.max(120, Math.abs(operation.shift) * 2.4);
  const from = Math.min(...corners) - 20;
  const to = Math.max(...corners) + width + 20;
  // The middle of the soft front, where most of the drawing happens.
  return (from + (to - from) * progress - width * 0.4) * sign;
}

