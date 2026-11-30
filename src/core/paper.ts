import { randomFromSeed } from './prng.ts';
import { SHEET, type Point } from './types.ts';

/** Smooth seeded noise on a circle: a short sum of random harmonics. */
function wander(seed: string, octaves: readonly (readonly [number, number])[]): (u: number) => number {
  const random = randomFromSeed(seed);
  const waves = octaves.flatMap(([frequency, amplitude]) =>
    Array.from({ length: 3 }, () => ({
      f: Math.round(frequency * (0.7 + random() * 0.6)), a: amplitude * (0.4 + random() * 0.6), p: random() * Math.PI * 2,
    })),
  );
  return (u) => waves.reduce((sum, wave) => sum + wave.a * Math.sin(wave.f * u * Math.PI * 2 + wave.p), 0);
}

/**
 * The outline of a handmade sheet: where the pulp crept under the frame of the
 * mould, the edge wanders at several scales at once.
 */
export function deckle(inset = 26, scale = 1): Point[] {
  const edge = wander('deckle', [[7, 1.1], [26, 0.9], [80, 0.55], [210, 0.24]]);
  const w = SHEET.width - inset * 2;
  const h = SHEET.height - inset * 2;
  const perimeter = 2 * (w + h);
  const count = 1400;
  return Array.from({ length: count }, (_, i) => {
    const u = i / count;
    let s = u * perimeter;
    const push = edge(u) * scale;
    if (s < w) return { x: inset + s, y: inset + push };
    s -= w;
    if (s < h) return { x: inset + w - push, y: inset + s };
    s -= h;
    if (s < w) return { x: inset + w - s, y: inset + h - push };
    s -= w;
    return { x: inset + push, y: inset + h - s };
  });
}

/** Laid lines close together, chain lines about 25 mm apart, as pressed by the wires of the mould. */
export const LAID = Object.freeze({ spacing: 2.6, chain: 62 });
