import { SHEET, type CombOperation, type Operation, type Point, type WaveOperation } from './core/types.ts';
import { applyView, type View } from './view.ts';

const DARK = 'rgba(23, 34, 38, .85)';
const LIGHT = 'rgba(250, 245, 234, .85)';

function twice(context: CanvasRenderingContext2D, draw: () => void, width: number): void {
  context.lineWidth = width * 2.6;
  context.strokeStyle = LIGHT;
  draw();
  context.lineWidth = width;
  context.strokeStyle = DARK;
  draw();
}

/** The tines as a row of pins, with the wooden back of the comb behind them. */
function pins(context: CanvasRenderingContext2D, operation: CombOperation | WaveOperation, along: number, unit: number): void {
  const { angle, spacing, count } = operation;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const rows = operation.kind === 'wave' ? operation.rows : 1;
  const sway = operation.kind === 'wave'
    ? operation.amplitude * Math.sin((2 * Math.PI * along) / operation.wavelength) : 0;
  for (let row = 0; row < rows; row += 1) {
    for (let i = 0; i < count; i += 1) {
      const across = (i - (count - 1) / 2 + row / 2) * spacing + (row ? -sway : sway);
      const x = operation.x + along * c - across * s;
      const y = operation.y + along * s + across * c;
      if (x < -20 || y < -20 || x > SHEET.width + 20 || y > SHEET.height + 20) continue;
      context.beginPath();
      context.arc(x, y, 3.2 * unit, 0, Math.PI * 2);
      context.fillStyle = LIGHT;
      context.fill();
      context.beginPath();
      context.arc(x, y, 2 * unit, 0, Math.PI * 2);
      context.fillStyle = DARK;
      context.fill();
    }
  }
}

/** Show the tool at work: `along` is how far a comb has travelled from its origin. */
export function drawTool(
  context: CanvasRenderingContext2D, view: View, operation: Operation, along = 0,
): void {
  const unit = 1 / view.scale;
  context.save();
  applyView(context, view);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  switch (operation.kind) {
    case 'comb':
    case 'wave':
      pins(context, operation, along, unit);
      break;
    case 'circular':
    case 'vortex':
      context.setLineDash([3 * unit, 5 * unit]);
      twice(context, () => {
        context.beginPath();
        context.arc(operation.x, operation.y, operation.radius, 0, Math.PI * 2);
        context.stroke();
      }, 0.9 * unit);
      break;
    case 'breath': {
      const end = {
        x: operation.x + Math.cos(operation.angle) * operation.shift,
        y: operation.y + Math.sin(operation.angle) * operation.shift,
      };
      twice(context, () => {
        for (const side of [-0.5, 0, 0.5]) {
          const ox = -Math.sin(operation.angle) * operation.width * side;
          const oy = Math.cos(operation.angle) * operation.width * side;
          context.beginPath();
          context.moveTo(operation.x + ox, operation.y + oy);
          context.lineTo(end.x + ox * 1.5, end.y + oy * 1.5);
          context.stroke();
        }
      }, 0.8 * unit);
      break;
    }
    case 'stylus': {
      const last = operation.points[operation.points.length - 1];
      if (!last) break;
      twice(context, () => {
        context.beginPath();
        context.arc(last.x, last.y, 4 * unit, 0, Math.PI * 2);
        context.stroke();
      }, unit);
      break;
    }
    default:
      break;
  }
  context.restore();
}

export function drawCursor(context: CanvasRenderingContext2D, view: View, p: Point): void {
  const unit = 1 / view.scale;
  context.save();
  applyView(context, view);
  twice(context, () => {
    context.beginPath();
    context.moveTo(p.x - 9 * unit, p.y);
    context.lineTo(p.x + 9 * unit, p.y);
    context.moveTo(p.x, p.y - 9 * unit);
    context.lineTo(p.x, p.y + 9 * unit);
    context.stroke();
  }, 1.1 * unit);
  context.restore();
}
