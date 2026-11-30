/** When each operation starts and how long it takes, for watching a sheet being made. */
import { compile } from './operations.ts';
import type { Step } from './steps.ts';
import type { Operation } from './types.ts';

export interface Timeline {
  readonly starts: readonly number[];
  readonly lengths: readonly number[];
  readonly total: number;
}

const DROP_LENGTH = 1100;
const LENGTH: Readonly<Record<Operation['kind'], number>> = {
  drop: DROP_LENGTH, sprinkle: 1200, comb: 2300, circular: 1700, vortex: 1500,
  wave: 3200, ripple: 2000, breath: 1500, stylus: 1300,
};
/** Operations of these kinds may overlap the one before. */
const STAGGER: Partial<Record<Operation['kind'], number>> = { vortex: 190, breath: 900 };

export function schedule(operations: readonly Operation[]): Timeline {
  const drops = operations.filter((operation) => operation.kind === 'drop').length;
  // A few drops fall one by one; hundreds rain, but never for longer than about six seconds.
  const rain = Math.min(170, 5600 / Math.max(1, drops));
  const starts: number[] = [];
  const lengths: number[] = [];
  let next = 250;
  let end = 0;
  let previous: Operation['kind'] | null = null;
  for (const operation of operations) {
    const { kind } = operation;
    const pour = kind === 'drop' && operation.radius > 500;
    const stagger = kind === 'drop' ? rain : STAGGER[kind];
    if (kind !== previous || stagger === undefined) next = previous === null ? next : end + (kind === 'drop' ? 100 : 250);
    starts.push(next);
    const length = pour ? 1500 : LENGTH[kind];
    lengths.push(length);
    end = Math.max(end, next + length);
    next += pour ? 700 : (stagger ?? length);
    previous = kind;
  }
  return { starts, lengths, total: end + 200 };
}

const easeOut = (t: number): number => 1 - (1 - t) ** 3;
const easeSide = (t: number): number => 0.5 - Math.cos(t * Math.PI) / 2;

export interface Moment {
  /** Operations already finished. */
  readonly done: number;
  /** Operations under way, in order, with their progress. */
  readonly active: readonly { readonly index: number; readonly progress: number }[];
}

export function momentAt(timeline: Timeline, operations: readonly Operation[], time: number): Moment {
  let done = 0;
  while (done < operations.length && time >= (timeline.starts[done] ?? 0) + (timeline.lengths[done] ?? 0)) done += 1;
  const active: { index: number; progress: number }[] = [];
  for (let index = done; index < operations.length; index += 1) {
    const raw = (time - (timeline.starts[index] ?? 0)) / (timeline.lengths[index] ?? 1);
    if (raw <= 0) break;
    const kind = operations[index]?.kind;
    const t = Math.min(1, raw);
    active.push({ index, progress: kind === 'drop' ? easeOut(t) : kind === 'comb' || kind === 'wave' ? t : easeSide(t) });
  }
  return { done, active };
}

export function stepsAt(
  moment: Moment,
  operations: readonly Operation[],
  compiled: readonly (readonly Step[])[],
): Step[] {
  const steps = compiled.slice(0, moment.done).flat();
  for (const { index, progress } of moment.active) {
    const operation = operations[index];
    if (operation) steps.push(...(progress >= 1 ? compiled[index] ?? [] : compile(operation, progress)));
  }
  return steps;
}
