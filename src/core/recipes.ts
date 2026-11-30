import { quantise } from './codec.ts';
import { hashSeed, radicalInverse, randomFromSeed } from './prng.ts';
import { CLEAR, SHEET, type CombOperation, type DropOperation, type Operation, type Point } from './types.ts';

export type RecipeId =
  | 'stone' | 'gel-git' | 'nonpareil' | 'bouquet' | 'french-curl' | 'waved-gel-git' | 'suminagashi';

export interface Recipe {
  readonly id: RecipeId;
  readonly name: string;
  readonly note: string;
}

export const RECIPES: readonly Recipe[] = [
  { id: 'stone', name: 'Stone', note: 'Colours thrown one after another. The first are squeezed into veins by the last.' },
  { id: 'gel-git', name: 'Gel-git', note: 'Turkish for come and go: a rake drawn across the stone, then back between its own lines.' },
  { id: 'nonpareil', name: 'Nonpareil', note: 'A gel-git drawn once through a fine comb, twenty-four teeth to the sheet.' },
  { id: 'bouquet', name: 'Bouquet', note: 'A nonpareil opened into fans by a double row of pins that sways as it is drawn.' },
  { id: 'french-curl', name: 'French curl', note: 'Snail curls wound into a gel-git in rows, turning alternately left and right.' },
  { id: 'waved-gel-git', name: 'Waved gel-git', note: 'A gel-git ground swayed into three even waves across the sheet.' },
  { id: 'suminagashi', name: 'Suminagashi rings', note: 'Ink and clear gall touched to the water by turns, then drawn out with a breath and a hair.' },
];

const CENTRE: Point = { x: SHEET.width / 2, y: SHEET.height / 2 };

interface Throw {
  readonly color: number;
  readonly count: number;
  readonly min: number;
  readonly max: number;
}

/** Cover everything with one colour, so nothing done later can draw bare paper in. */
const pour = (color: number): DropOperation => ({ kind: 'drop', ...CENTRE, radius: 1300, color });

/** Throw colours in turn on a seeded Halton set over an area `spread` times the sheet. */
function thrown(seed: number, colours: readonly Throw[], spread: number): DropOperation[] {
  const random = randomFromSeed(seed);
  const shiftX = random();
  const shiftY = random();
  const drops: DropOperation[] = [];
  let index = 1 + Math.floor(random() * 40);
  for (const { color, count, min, max } of colours) {
    for (let i = 0; i < count; i += 1, index += 1) {
      const u = (radicalInverse(index, 2) + shiftX) % 1;
      const v = (radicalInverse(index, 3) + shiftY) % 1;
      // Square the draw: many small drops, a few large.
      const size = random() ** 2;
      drops.push({
        kind: 'drop',
        x: CENTRE.x + (u - 0.5) * SHEET.width * spread,
        y: CENTRE.y + (v - 0.5) * SHEET.height * spread,
        radius: min + (max - min) * size,
        color,
      });
    }
  }
  return drops;
}

const comb = (angle: number, spacing: number, count: number, shift: number, reach: number, at: Point = CENTRE): CombOperation => ({
  kind: 'comb', ...at, angle, count, spacing, shift, reach,
});

function stone(seed: number): Operation[] {
  return [
    pour(3),
    ...thrown(
      seed,
      [
        { color: 0, count: 84, min: 16, max: 84 },
        { color: 4, count: 70, min: 10, max: 54 },
        { color: 1, count: 84, min: 11, max: 62 },
        { color: 2, count: 72, min: 7, max: 46 },
        { color: 5, count: 54, min: 7, max: 42 },
        { color: 3, count: 26, min: 4, max: 20 },
        { color: 4, count: 80, min: 3, max: 20 },
      ],
      1.2,
    ),
  ];
}

/** A stone on an area 60% larger than the sheet, raked across and back. */
function gelGit(seed: number, spacing = 58, pull = 330): Operation[] {
  const rows = 2 * Math.ceil((SHEET.height * 1.6) / spacing / 2) + 1;
  return [
    pour(0),
    ...thrown(
      seed,
      [
        { color: 3, count: 16, min: 60, max: 110 },
        { color: 0, count: 20, min: 60, max: 110 },
        { color: 4, count: 22, min: 50, max: 84 },
        { color: 1, count: 28, min: 62, max: 112 },
        { color: 5, count: 18, min: 52, max: 88 },
        { color: 2, count: 24, min: 48, max: 88 },
        { color: 3, count: 13, min: 40, max: 72 },
        { color: 4, count: 22, min: 36, max: 60 },
      ],
      1.7,
    ),
    comb(0, spacing, rows, pull, spacing * 0.42),
    comb(Math.PI, spacing, rows, pull, spacing * 0.42, { x: CENTRE.x, y: CENTRE.y + spacing / 2 }),
  ];
}

const FINE = SHEET.width / 24;

function nonpareil(seed: number): Operation[] {
  return [...gelGit(seed, 54, 240), comb(Math.PI / 2, FINE, 49, 88, FINE * 0.3)];
}

function bouquet(seed: number): Operation[] {
  const across = SHEET.width / 5.5;
  return [
    ...nonpareil(seed),
    {
      kind: 'wave', x: CENTRE.x, y: 0, angle: Math.PI / 2, count: 15, spacing: across,
      shift: 120, reach: across * 0.2, amplitude: across * 0.24, wavelength: SHEET.height / 2, rows: 2,
    },
  ];
}

function frenchCurl(seed: number): Operation[] {
  const operations: Operation[] = gelGit(seed, 54, 300);
  const random = randomFromSeed(seed + 1);
  // One row and column beyond the sheet on every side keeps the rhythm to the edge.
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 4; column += 1) {
      const turn = (row + column) % 2 ? -1 : 1;
      operations.push({
        kind: 'vortex',
        x: 125 + column * 250 + (random() - 0.5) * 8,
        y: 117 + row * 233 + (random() - 0.5) * 8,
        turn: turn * 19,
        radius: 150,
      });
    }
  }
  return operations;
}

function wavedGelGit(seed: number): Operation[] {
  return [
    ...gelGit(seed, 58, 330),
    { kind: 'ripple', ...CENTRE, angle: 0, amplitude: 46, wavelength: SHEET.width / 3 },
  ];
}

function rings(seed: number): Operation[] {
  const random = randomFromSeed(seed);
  const x = CENTRE.x + (random() - 0.5) * 30;
  const y = CENTRE.y + (random() - 0.5) * 20;
  const operations: Operation[] = [];
  // Sixteen inked rings and the clear ones between. A drop of area r² pushes every
  // ring outwards by r², so the radii are chosen from the ring edges wanted at the end.
  const edges: number[] = [];
  let edge = 0;
  for (let i = 0; i < 32; i += 1) {
    edge += (i % 2 ? 5.5 : 9) + random() * 5;
    edges.push(edge);
  }
  const scale = 272 / edge;
  for (let i = 31; i >= 0; i -= 1) {
    const outer = (edges[i] ?? 0) * scale;
    const inner = i ? (edges[i - 1] ?? 0) * scale : 0;
    operations.push({
      kind: 'drop', x, y,
      radius: Math.sqrt(outer * outer - inner * inner),
      color: i % 2 ? (i % 8 === 5 ? 5 : i % 4 === 1 ? 0 : 3) : CLEAR,
    });
  }
  operations.push(
    { kind: 'breath', x: x - 190, y: y - 60, angle: 0.45, shift: 40, width: 130 },
    { kind: 'breath', x: x + 210, y: y + 110, angle: 3.6, shift: 36, width: 120 },
    { kind: 'stylus', width: 78, points: curve([x - 60, y - 235], [x - 40, y - 205], [x - 18, y - 185]) },
    { kind: 'stylus', width: 72, points: curve([x + 80, y + 228], [x + 62, y + 205], [x + 38, y + 190]) },
  );
  return operations;
}

/** A quadratic stroke sampled as stylus points. */
function curve(a: readonly [number, number], b: readonly [number, number], c: readonly [number, number]): Point[] {
  return Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    const u = 1 - t;
    return {
      x: u * u * a[0] + 2 * u * t * b[0] + t * t * c[0],
      y: u * u * a[1] + 2 * u * t * b[1] + t * t * c[1],
    };
  });
}

const BUILD: Readonly<Record<RecipeId, (seed: number) => Operation[]>> = {
  stone,
  'gel-git': gelGit,
  nonpareil,
  bouquet,
  'french-curl': frenchCurl,
  'waved-gel-git': wavedGelGit,
  suminagashi: rings,
};

export function createRecipe(id: RecipeId, seed = 7): Operation[] {
  return BUILD[id](hashSeed(`${id}-${seed}`)).map(quantise);
}

export function isRecipe(id: string): id is RecipeId {
  return Object.hasOwn(BUILD, id);
}

/** Compose a new pattern: a ground, one or two passes over it, and sometimes a last touch. */
export function surpriseRecipe(seed: number): { name: string; palette: number; operations: Operation[] } {
  const random = randomFromSeed(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
  const hash = Math.floor(random() * 1e9);
  const ground = pick(['stone', 'gel-git', 'gel-git', 'nonpareil'] as const);
  const operations: Operation[] = BUILD[ground](hash);
  const passes: Record<string, () => Operation[]> = {
    'scalloped': () => {
      const across = 130 + random() * 110;
      return [{
        kind: 'wave', ...CENTRE, angle: pick([0, Math.PI / 2, -Math.PI / 2]), count: 2 * Math.ceil(1400 / across / 2) + 1,
        spacing: across, shift: 90 + random() * 70, reach: across * 0.2, amplitude: across * 0.24,
        wavelength: across * (1.7 + random() * 0.5), rows: 2,
      }];
    },
    'swayed': () => [
      { kind: 'ripple', ...CENTRE, angle: 0, amplitude: 24 + random() * 34, wavelength: 1000 / pick([2, 3, 4, 5]) },
      { kind: 'ripple', ...CENTRE, angle: Math.PI / 2, amplitude: 18 + random() * 26, wavelength: 700 / pick([2, 3]) },
    ],
    'whirled': () => Array.from({ length: 5 }, (_, i) => ({
      kind: 'vortex' as const, x: 100 + i * 200 + (random() - 0.5) * 60, y: i % 2 ? 470 : 230,
      turn: (i % 2 ? -1 : 1) * (5 + random() * 8), radius: 150 + random() * 60,
    })),
    'chevroned': () => [0, 1].map((i) => comb(
      i ? -Math.PI / 2 : Math.PI / 2, 125, 17, 130, 52, { x: CENTRE.x + i * 62.5, y: CENTRE.y },
    )),
    'ringed': () => [{ kind: 'circular', ...CENTRE, radius: 150, shift: 150, reach: 60 },
      { kind: 'circular', ...CENTRE, radius: 320, shift: -190, reach: 70 }],
  };
  const name = pick(Object.keys(passes));
  operations.push(...(passes[name]?.() ?? []));
  return { name: `${ground}, ${name}`, palette: Math.floor(random() * 8), operations: operations.map(quantise) };
}
