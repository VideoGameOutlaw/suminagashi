import { clamp, type Operation, type Point } from './core/types.ts';

export type ToolId =
  | 'drop' | 'sprinkle' | 'stylus' | 'tine' | 'comb' | 'circular' | 'vortex' | 'wave' | 'ripple' | 'breath';

export interface ToolField {
  readonly key: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly unit?: string;
}

export interface Tool {
  readonly id: ToolId;
  readonly name: string;
  readonly hint: string;
  readonly fields: readonly ToolField[];
}

const f = (key: string, label: string, min: number, max: number, step: number, value: number, unit = ''): ToolField =>
  ({ key, label, min, max, step, value, unit });

export const TOOLS: readonly Tool[] = [
  { id: 'drop', name: 'Drop', hint: 'Press and hold: the drop spreads until you let go.', fields: [f('radius', 'Starting radius', 4, 120, 1, 26)] },
  { id: 'sprinkle', name: 'Sprinkle', hint: 'Tap to shake a brush of ink over the water.',
    fields: [f('radius', 'Drop size', 2, 30, 1, 9), f('count', 'Drops', 3, 60, 1, 22), f('spread', 'Spread', 20, 300, 5, 130)] },
  { id: 'stylus', name: 'Stylus', hint: 'Drag to draw the ink along with the point.', fields: [f('width', 'Width', 8, 140, 2, 34)] },
  { id: 'tine', name: 'Tine', hint: 'Drag: one tine crosses the whole bath that way.', fields: [f('reach', 'Reach', 6, 160, 2, 36)] },
  { id: 'comb', name: 'Comb', hint: 'Drag: a row of tines is drawn that way.',
    fields: [f('spacing', 'Spacing', 14, 180, 1, 60), f('count', 'Tines', 2, 60, 1, 31), f('reach', 'Reach', 4, 90, 1, 18)] },
  { id: 'circular', name: 'Ring tine', hint: 'Drag out a ring; drag further round to turn it.',
    fields: [f('radius', 'Ring radius', 20, 450, 5, 170), f('reach', 'Reach', 8, 140, 2, 40)] },
  { id: 'vortex', name: 'Curl', hint: 'Press and drag round the centre to wind a curl.',
    fields: [f('radius', 'Size', 30, 420, 5, 140), f('turn', 'Tap turn', -900, 900, 15, 540, '°')] },
  { id: 'wave', name: 'Wave comb', hint: 'Drag: the comb sways from side to side as it goes.',
    fields: [f('spacing', 'Spacing', 40, 300, 2, 150), f('count', 'Tines', 1, 31, 1, 13), f('amplitude', 'Sway', 0, 120, 1, 36),
      f('wavelength', 'Wavelength', 60, 700, 5, 300), f('reach', 'Reach', 6, 90, 1, 28), f('rows', 'Rows', 1, 2, 1, 2)] },
  { id: 'ripple', name: 'Sway', hint: 'Drag to rock the whole bath in waves.',
    fields: [f('wavelength', 'Wavelength', 80, 1000, 10, 333)] },
  { id: 'breath', name: 'Breath', hint: 'Drag to blow across the water.', fields: [f('width', 'Width', 30, 220, 5, 90)] },
];

export type Settings = Record<ToolId, Record<string, number>>;

export function defaultSettings(): Settings {
  return Object.fromEntries(
    TOOLS.map((tool) => [tool.id, Object.fromEntries(tool.fields.map((field) => [field.key, field.value]))]),
  ) as Settings;
}

export interface Gesture {
  readonly tool: ToolId;
  readonly settings: Readonly<Record<string, number>>;
  readonly color: number;
  readonly seed: number;
  readonly start: Point;
  readonly point: Point;
  readonly path: readonly Point[];
  /** Winding angle about the start, accumulated while dragging. */
  readonly wound: number;
  /** Milliseconds held. */
  readonly held: number;
}

/** What a gesture means right now; null while it is too small to mean anything. */
export function gestureOperation(g: Gesture): Operation | null {
  const s = (key: string): number => g.settings[key] ?? 0;
  const dx = g.point.x - g.start.x;
  const dy = g.point.y - g.start.y;
  const length = Math.hypot(dx, dy);
  const angle = length > 0 ? Math.atan2(dy, dx) : 0;
  const shift = clamp(length, 0, 420);
  const start = { x: g.start.x, y: g.start.y };
  switch (g.tool) {
    case 'drop':
      return { kind: 'drop', ...g.point, radius: clamp(Math.sqrt(s('radius') ** 2 + g.held * 4.5), 2, 260), color: g.color };
    case 'sprinkle':
      return { kind: 'sprinkle', ...g.point, radius: s('radius'), count: s('count'), spread: s('spread'), seed: g.seed, color: g.color };
    case 'stylus':
      return g.path.length > 1 ? { kind: 'stylus', width: s('width'), points: [...g.path] } : null;
    case 'tine':
      return length > 3 ? { kind: 'comb', ...start, angle, count: 1, spacing: 60, shift, reach: s('reach') } : null;
    case 'comb':
      return length > 3 ? { kind: 'comb', ...start, angle, count: s('count'), spacing: s('spacing'), shift, reach: s('reach') } : null;
    case 'circular':
      return { kind: 'circular', ...start, radius: s('radius'), shift: length > 3 ? clamp(dx, -420, 420) : 120, reach: s('reach') };
    case 'vortex':
      return { kind: 'vortex', ...start, radius: s('radius'), turn: length > 6 ? g.wound * 2 + 0.6 * Math.sign(g.wound || 1) : (s('turn') * Math.PI) / 180 };
    case 'wave':
      return length > 3
        ? { kind: 'wave', ...start, angle, count: s('count'), spacing: s('spacing'), shift, reach: s('reach'),
          amplitude: s('amplitude'), wavelength: s('wavelength'), rows: s('rows') }
        : null;
    case 'ripple': {
      if (length <= 3) return null;
      // The sway is at right angles to the drag's crest line: dragging down rocks a wave along x.
      const across = Math.abs(dy) >= Math.abs(dx);
      return { kind: 'ripple', x: g.start.x - s('wavelength') / 4 * (across ? 1 : 0), y: g.start.y - s('wavelength') / 4 * (across ? 0 : 1),
        angle: across ? 0 : Math.PI / 2, amplitude: clamp(across ? dy : -dx, -160, 160), wavelength: s('wavelength') };
    }
    case 'breath':
      return length > 3 ? { kind: 'breath', ...start, angle, shift: clamp(length, 0, 260), width: s('width') } : null;
  }
}
