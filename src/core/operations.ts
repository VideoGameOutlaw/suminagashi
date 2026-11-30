import { randomFromSeed } from './prng.ts';
import {
  circularStep,
  dropStep,
  rippleStep,
  rowStep,
  strokeSteps,
  vortexStep,
  type Step,
} from './steps.ts';
import { SHEET, type Operation, type Point } from './types.ts';

const BREATH_TRAVEL = 0.35;

/** Where a comb's front is, part-way through the stroke, measured along its own axis. */
function sweep(origin: Point, angle: number, shift: number, progress: number) {
  const sign = shift < 0 ? -1 : 1;
  const c = Math.cos(angle) * sign;
  const s = Math.sin(angle) * sign;
  const corners = [0, SHEET.width].flatMap((x) =>
    [0, SHEET.height].map((y) => (x - origin.x) * c + (y - origin.y) * s),
  );
  // The front must be wider than 1.5 × the pull, or it would fold the bath over itself.
  const width = Math.max(120, Math.abs(shift) * 2.4);
  const from = Math.min(...corners) - 20;
  const to = Math.max(...corners) + width + 20;
  return { position: from + (to - from) * progress, width };
}

/**
 * Compile an operation into plane maps. `progress` below 1 gives the state part
 * of the way through, which only the animation uses: a drop that is still
 * spreading, or a comb that has crossed part of the sheet.
 */
export function compile(operation: Operation, progress = 1): Step[] {
  const part = progress < 1;
  switch (operation.kind) {
    case 'drop':
      return [dropStep(operation.x, operation.y, operation.radius * Math.sqrt(progress), operation.color)];
    case 'sprinkle': {
      const random = randomFromSeed(operation.seed);
      const steps: Step[] = [];
      for (let i = 0; i < operation.count; i += 1) {
        const angle = random() * Math.PI * 2;
        const spread = Math.sqrt(random()) * operation.spread;
        const radius = operation.radius * (0.3 + random() * 1.1);
        const own = part ? Math.max(0, Math.min(1, progress * 2 - i / operation.count)) : 1;
        if (own <= 0) continue;
        steps.push(
          dropStep(
            operation.x + Math.cos(angle) * spread,
            operation.y + Math.sin(angle) * spread,
            radius * Math.sqrt(own),
            operation.color,
          ),
        );
      }
      return steps;
    }
    case 'comb':
    case 'wave': {
      // Drawing a comb backwards is the same map as turning it round, so make the pull positive.
      const back = operation.shift < 0;
      const shift = Math.abs(operation.shift);
      const angle = operation.angle + (back ? Math.PI : 0);
      const front = part ? sweep(operation, operation.angle, operation.shift, progress) : undefined;
      const base = {
        cx: operation.x,
        cy: operation.y,
        angle,
        count: operation.count,
        spacing: operation.spacing,
        reach: operation.reach,
        shift,
        ...(front ? { front } : {}),
      };
      if (operation.kind === 'comb') return [rowStep(base)];
      const steps: Step[] = [];
      for (let row = 0; row < operation.rows; row += 1) {
        const offset = row * (operation.spacing / 2);
        steps.push(
          rowStep({
            ...base,
            cx: operation.x - Math.sin(angle) * offset,
            cy: operation.y + Math.cos(angle) * offset,
            amplitude: operation.amplitude,
            wavelength: operation.wavelength,
            phase: row * Math.PI,
          }),
        );
      }
      return steps;
    }
    case 'circular':
      return [circularStep(operation.x, operation.y, operation.radius, operation.shift * progress, operation.reach)];
    case 'vortex':
      return [vortexStep(operation.x, operation.y, operation.radius, operation.turn * progress)];
    case 'ripple':
      return [
        rippleStep(operation.x, operation.y, operation.angle, operation.amplitude * progress, operation.wavelength),
      ];
    case 'breath': {
      const length = operation.shift * BREATH_TRAVEL;
      if (Math.abs(length) * progress < 1e-6) return [];
      const direction = Math.sign(length);
      const distance = Math.abs(length) * progress;
      const end = {
        x: operation.x + Math.cos(operation.angle) * direction * distance,
        y: operation.y + Math.sin(operation.angle) * direction * distance,
      };
      return strokeSteps([operation, end], operation.width, 1 / BREATH_TRAVEL);
    }
    case 'stylus': {
      if (!part) return strokeSteps(operation.points, operation.width);
      return strokeSteps(partialPath(operation.points, progress), operation.width);
    }
  }
}

export function partialPath(points: readonly Point[], progress: number): Point[] {
  const last = Math.max(0, points.length - 1) * progress;
  const whole = Math.floor(last);
  const path = points.slice(0, whole + 1);
  const a = points[whole];
  const b = points[whole + 1];
  if (a && b) path.push({ x: a.x + (b.x - a.x) * (last - whole), y: a.y + (b.y - a.y) * (last - whole) });
  return path;
}
