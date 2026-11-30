import { EMPTY_BATH, type Bath, type Ink } from './ink.ts';
import { deckle, LAID } from './paper.ts';
import { PAPER, pigmentAt } from './palettes.ts';
import { SHEET } from './types.ts';

export interface SvgOptions {
  readonly print?: boolean;
  readonly title?: string;
}

type Columns = { x: number[]; y: number[] };

/** One pass of Sutherland–Hodgman against the half plane sign · coordinate ≤ bound. */
function clipSide(input: Columns, axis: 'x' | 'y', sign: 1 | -1, bound: number): Columns {
  const out: Columns = { x: [], y: [] };
  const n = input.x.length;
  const other = axis === 'x' ? 'y' : 'x';
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const a = input[axis][i] as number;
    const b = input[axis][j] as number;
    const u = input[other][i] as number;
    const v = input[other][j] as number;
    const insideA = sign * a <= bound;
    if (insideA) {
      out[axis].push(a);
      out[other].push(u);
    }
    if (insideA !== sign * b <= bound) {
      const edge = bound * sign;
      out[axis].push(edge);
      out[other].push(u + ((v - u) * (edge - a)) / (b - a));
    }
  }
  return out;
}

/** The part of an outline within a margin of the sheet; the export clips the rest. */
export function clipInk(ink: Ink, margin = 4): Columns {
  let part: Columns = { x: Array.from(ink.x), y: Array.from(ink.y) };
  part = clipSide(part, 'x', 1, SHEET.width + margin);
  part = clipSide(part, 'x', -1, margin);
  part = clipSide(part, 'y', 1, SHEET.height + margin);
  return clipSide(part, 'y', -1, margin);
}

/** Relative line segments on a 0.01 unit grid; rounding never accumulates. */
export function pathData(ink: Ink): string {
  const { x, y } = clipInk(ink);
  if (x.length < 3) return '';
  let lastX = Math.round((x[0] as number) * 100);
  let lastY = Math.round((y[0] as number) * 100);
  const text = [`M${lastX / 100} ${lastY / 100}l`];
  const write = (value: number): string => String(value / 100).replace(/^(-?)0\./, '$1.');
  for (let i = 1; i < x.length; i += 1) {
    const nextX = Math.round((x[i] as number) * 100);
    const nextY = Math.round((y[i] as number) * 100);
    const dx = nextX - lastX;
    const dy = nextY - lastY;
    if (dx === 0 && dy === 0) continue;
    const a = write(dx);
    const b = write(dy);
    text.push(`${i > 1 && dx >= 0 ? ' ' : ''}${a}${dy >= 0 ? ' ' : ''}${b}`);
    lastX = nextX;
    lastY = nextY;
  }
  return text.length < 3 ? '' : `${text.join('')}z`;
}

export function exportSVG(
  bath: Bath = EMPTY_BATH,
  palette: readonly string[] = [],
  { print = false, title = 'Suminagashi' }: SvgOptions = {},
): string {
  const { width, height } = SHEET;
  const art = bath.inks
    .map((ink) => ({ data: pathData(ink), fill: pigmentAt(palette, ink.color) }))
    .filter(({ data }) => data)
    .map(({ data, fill }) => `<path fill="${fill}" d="${data}"/>`)
    .join('\n');
  const edge = deckle().map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('') + 'Z';
  const safe = title.replace(/[<>&"]/g, '');
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<title>${safe}</title>`;
  if (!print) {
    return `${head}
<rect width="${width}" height="${height}" fill="${PAPER}"/>
${art}
</svg>`;
  }
  return `${head}
<defs><clipPath id="deckle"><path d="${edge}"/></clipPath>
<pattern id="laid" width="${LAID.chain}" height="${LAID.spacing}" patternUnits="userSpaceOnUse"><path d="M0 ${LAID.spacing / 2}H${LAID.chain}" stroke="#4a3f2c" stroke-opacity=".09" stroke-width=".7"/><path d="M${LAID.chain / 2} 0V${LAID.spacing}" stroke="#4a3f2c" stroke-opacity=".14" stroke-width="1.1"/></pattern></defs>
<path d="${edge}" fill="${PAPER}"/>
<g clip-path="url(#deckle)">
${art}
<rect width="${width}" height="${height}" fill="url(#laid)"/>
</g>
</svg>`;
}
