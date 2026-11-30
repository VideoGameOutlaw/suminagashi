export interface Point {
  x: number;
  y: number;
}

interface Placed extends Point {
  /** Direction of travel in radians. */
  angle: number;
}

/** A disk of ink. Colour 6 is ox gall: it opens clear paper instead of adding pigment. */
export interface DropOperation extends Point {
  kind: 'drop';
  radius: number;
  color: number;
}

export interface SprinkleOperation extends Point {
  kind: 'sprinkle';
  radius: number;
  count: number;
  spread: number;
  seed: number;
  color: number;
}

/** A straight row of tines; a single tine is a comb with one tooth. */
export interface CombOperation extends Placed {
  kind: 'comb';
  count: number;
  spacing: number;
  shift: number;
  reach: number;
}

export interface CircularOperation extends Point {
  kind: 'circular';
  radius: number;
  shift: number;
  reach: number;
}

export interface VortexOperation extends Point {
  kind: 'vortex';
  turn: number;
  radius: number;
}

/** One or two rows of tines carried along a sinusoidal path. */
export interface WaveOperation extends Placed {
  kind: 'wave';
  count: number;
  spacing: number;
  shift: number;
  reach: number;
  amplitude: number;
  wavelength: number;
  rows: number;
}

/** The whole bath sways sideways by a sine of the distance along the angle. */
export interface RippleOperation extends Placed {
  kind: 'ripple';
  amplitude: number;
  wavelength: number;
}

/** A puff of air: a jet between two counter-rotating eddies. */
export interface BreathOperation extends Placed {
  kind: 'breath';
  shift: number;
  width: number;
}

export interface StylusOperation {
  kind: 'stylus';
  width: number;
  points: Point[];
}

export type Operation =
  | DropOperation
  | SprinkleOperation
  | CombOperation
  | CircularOperation
  | VortexOperation
  | WaveOperation
  | RippleOperation
  | BreathOperation
  | StylusOperation;

export type OperationKind = Operation['kind'];

export interface MarblingDocument {
  seed: number;
  palette: string[];
  operations: Operation[];
}

export const SHEET = Object.freeze({ width: 1000, height: 700 });
export const CLEAR = 6;

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
