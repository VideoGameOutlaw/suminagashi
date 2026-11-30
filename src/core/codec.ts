/**
 * The share format. Each operation is a code byte followed by its fields as
 * zigzag varints; positions are deltas from the previous operation. Documents
 * are quantised to this grid when an operation is created, so a shared link
 * replays to exactly the same outlines as the original.
 */
import { CLEAR, clamp, type MarblingDocument, type Operation, type OperationKind, type Point } from './types.ts';
import { PALETTES } from './palettes.ts';

const VERSION = 2;
const MAX_HASH = 120_000;
export const MAX_OPERATIONS = 900;
export const MAX_POINTS = 400;

interface Field {
  readonly key: string;
  readonly scale: number;
  readonly min: number;
  readonly max: number;
}

const field = (key: string, scale: number, min: number, max: number): Field => ({ key, scale, min, max });
const ANGLE = field('angle', 2000, -26, 26);
const SHIFT = field('shift', 4, -700, 700);
const REACH = field('reach', 10, 2, 400);
const COLOR = field('color', 1, 0, CLEAR);
const COUNT = field('count', 1, 1, 80);
const SPACING = field('spacing', 20, 6, 600);
const X = field('x', 4, -2500, 3500);
const Y = field('y', 4, -2500, 3500);

const SCHEMA: Readonly<Record<OperationKind, readonly Field[]>> = {
  drop: [field('radius', 4, 0.5, 1600), COLOR],
  sprinkle: [
    field('radius', 4, 0.5, 80), field('count', 1, 1, 80), field('spread', 4, 1, 500),
    field('seed', 1, 0, 0x7fffffff), COLOR,
  ],
  comb: [ANGLE, COUNT, SPACING, SHIFT, REACH],
  circular: [field('radius', 4, 5, 900), SHIFT, REACH],
  vortex: [field('turn', 500, -40, 40), field('radius', 4, 8, 900)],
  wave: [
    ANGLE, COUNT, SPACING, SHIFT, REACH,
    field('amplitude', 4, -300, 300), field('wavelength', 4, 30, 2000), field('rows', 1, 1, 2),
  ],
  ripple: [ANGLE, field('amplitude', 4, -200, 200), field('wavelength', 4, 60, 2000)],
  breath: [ANGLE, SHIFT, field('width', 4, 10, 300)],
  stylus: [field('width', 4, 6, 300)],
};

const KINDS = Object.keys(SCHEMA) as OperationKind[];

const snap = (value: number, f: Field): number => Math.round(clamp(value, f.min, f.max) * f.scale);

class Writer {
  readonly bytes: number[] = [];
  byte(value: number): void {
    this.bytes.push(value & 255);
  }
  int(value: number): void {
    // Zigzag without bit operators, since sprinkle seeds use 31 bits.
    let rest = value >= 0 ? value * 2 : -value * 2 - 1;
    while (rest >= 128) {
      this.bytes.push((rest % 128) + 128);
      rest = Math.floor(rest / 128);
    }
    this.bytes.push(rest);
  }
}

class Reader {
  private position = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }
  get done(): boolean {
    return this.position >= this.bytes.length;
  }
  byte(): number {
    const value = this.bytes[this.position];
    if (value === undefined) throw new Error('The shared link is cut short');
    this.position += 1;
    return value;
  }
  int(): number {
    let value = 0;
    let factor = 1;
    for (let i = 0; i < 7; i += 1) {
      const next = this.byte();
      value += (next % 128) * factor;
      if (next < 128) return value % 2 === 0 ? value / 2 : -(value + 1) / 2;
      factor *= 128;
    }
    throw new Error('The shared link holds an oversized number');
  }
}

function writePoint(out: Writer, point: Point, cursor: Point): void {
  const x = snap(point.x, X);
  const y = snap(point.y, Y);
  out.int(x - cursor.x);
  out.int(y - cursor.y);
  cursor.x = x;
  cursor.y = y;
}

function readPoint(input: Reader, cursor: Point): Point {
  cursor.x = clamp(cursor.x + input.int(), X.min * X.scale, X.max * X.scale);
  cursor.y = clamp(cursor.y + input.int(), Y.min * Y.scale, Y.max * Y.scale);
  return { x: cursor.x / X.scale, y: cursor.y / Y.scale };
}

function writeOperation(out: Writer, operation: Operation, cursor: Point): void {
  out.byte(KINDS.indexOf(operation.kind));
  const values: Partial<Record<string, unknown>> = { ...operation };
  for (const f of SCHEMA[operation.kind]) {
    const value = values[f.key];
    out.int(snap(typeof value === 'number' && Number.isFinite(value) ? value : f.min, f));
  }
  if (operation.kind === 'stylus') {
    const points = operation.points.slice(0, MAX_POINTS);
    out.int(points.length);
    for (const point of points) writePoint(out, point, cursor);
  } else {
    writePoint(out, operation, cursor);
  }
}

function readOperation(input: Reader, cursor: Point): Operation {
  const kind = KINDS[input.byte()];
  if (!kind) throw new Error('The shared link names an unknown operation');
  const values: Record<string, number> = {};
  for (const f of SCHEMA[kind]) {
    values[f.key] = clamp(input.int(), Math.ceil(f.min * f.scale), Math.floor(f.max * f.scale)) / f.scale;
  }
  if (kind === 'stylus') {
    const count = input.int();
    if (count < 2 || count > MAX_POINTS) throw new Error('The shared link holds a broken stroke');
    const points = Array.from({ length: count }, () => readPoint(input, cursor));
    return { kind, width: values.width ?? 40, points };
  }
  // The schema lists exactly the numeric fields of each kind.
  return { kind, ...values, ...readPoint(input, cursor) } as unknown as Operation;
}

/** Round an operation to the share grid. Idempotent. */
export function quantise(operation: Operation): Operation {
  const out = new Writer();
  writeOperation(out, operation, { x: 0, y: 0 });
  return readOperation(new Reader(Uint8Array.from(out.bytes)), { x: 0, y: 0 });
}

function toText(bytes: readonly number[]): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromText(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(text) || text.length > MAX_HASH) throw new Error('This is not a shared marbling');
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

const HEX = /^#[0-9a-f]{6}$/i;

export function encodeDocument(document: MarblingDocument): string {
  const out = new Writer();
  out.byte(VERSION);
  out.int(document.seed >>> 0);
  for (let i = 0; i < 6; i += 1) {
    const color = document.palette[i] ?? '#000000';
    const value = HEX.test(color) ? parseInt(color.slice(1), 16) : 0;
    out.byte(value >> 16);
    out.byte(value >> 8);
    out.byte(value);
  }
  const cursor = { x: 0, y: 0 };
  for (const operation of document.operations.slice(0, MAX_OPERATIONS)) writeOperation(out, operation, cursor);
  return toText(out.bytes);
}

export function decodeDocument(text: string): MarblingDocument {
  const input = new Reader(fromText(text));
  if (input.byte() !== VERSION) throw new Error('This link was made by another version');
  const seed = Math.abs(input.int()) >>> 0;
  const palette = Array.from({ length: 6 }, () => {
    const value = input.byte() * 65536 + input.byte() * 256 + input.byte();
    return `#${value.toString(16).padStart(6, '0')}`;
  });
  const operations: Operation[] = [];
  const cursor = { x: 0, y: 0 };
  while (!input.done) {
    if (operations.length >= MAX_OPERATIONS) throw new Error('The shared link holds too many operations');
    operations.push(readOperation(input, cursor));
  }
  return { seed, palette, operations };
}

export function freshDocument(seed = 1, paletteIndex = 0): MarblingDocument {
  const palette = PALETTES[paletteIndex] ?? PALETTES[0];
  return { seed, palette: palette.pigments.map((pigment) => pigment.color), operations: [] };
}
