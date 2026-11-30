import { deckle, LAID } from './core/paper.ts';
import { PAPER } from './core/palettes.ts';
import { randomFromSeed } from './core/prng.ts';
import { SHEET, type Point } from './core/types.ts';
import { applyView, type View } from './view.ts';

const BENCH = '#8f8778';
let grainTile: HTMLCanvasElement | null = null;

function grain(context: CanvasRenderingContext2D): CanvasPattern | null {
  if (!grainTile) {
    const size = 256;
    grainTile = document.createElement('canvas');
    grainTile.width = size;
    grainTile.height = size;
    const tile = grainTile.getContext('2d');
    if (!tile) return null;
    const random = randomFromSeed('paper');
    const image = tile.createImageData(size, size);
    for (let i = 0; i < image.data.length; i += 4) {
      const dark = random() > 0.5;
      const shade = dark ? 60 : 255;
      image.data[i] = shade;
      image.data[i + 1] = shade - (dark ? 8 : 6);
      image.data[i + 2] = shade - (dark ? 18 : 14);
      image.data[i + 3] = random() * 22;
    }
    tile.putImageData(image, 0, 0);
    // A few long fibres, wrapped at the tile edge.
    tile.lineWidth = 0.6;
    for (let i = 0; i < 70; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const a = random() * Math.PI * 2;
      const length = 6 + random() * 18;
      tile.strokeStyle = random() > 0.4 ? 'rgba(255,250,238,.16)' : 'rgba(70,58,40,.12)';
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          tile.beginPath();
          tile.moveTo(x + ox, y + oy);
          tile.quadraticCurveTo(
            x + ox + Math.cos(a) * length * 0.5 + random() * 4, y + oy + Math.sin(a) * length * 0.5,
            x + ox + Math.cos(a) * length, y + oy + Math.sin(a) * length,
          );
          tile.stroke();
        }
      }
    }
  }
  return context.createPattern(grainTile, 'repeat');
}

function trace(context: CanvasRenderingContext2D, points: readonly Point[]): void {
  context.beginPath();
  for (const p of points) context.lineTo(p.x, p.y);
  context.closePath();
}

/** Subtle tooth over the floating ink. */
export function paintTooth(context: CanvasRenderingContext2D, width: number, height: number, alpha = 0.5): void {
  const pattern = grain(context);
  if (!pattern) return;
  context.save();
  context.globalAlpha = alpha;
  context.fillStyle = pattern;
  context.fillRect(0, 0, width, height);
  context.restore();
}

const edgePoints = deckle();
const corePoints = deckle(28.2, 1.15);

/**
 * Turn a flat picture of the ink into a sheet: laid and chain lines, fibres, a
 * deckle edge. The drawn area is exactly the sheet at `view`.
 */
export function composeSheet(
  art: (context: CanvasRenderingContext2D) => void, view: View, width: number, height: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is unavailable.');
  // The thin outer fringe of the deckle takes less ink than the body of the sheet.
  context.save();
  applyView(context, view);
  trace(context, edgePoints);
  context.fillStyle = '#e9e0cc';
  context.fill();
  context.restore();
  for (const [points, alpha] of [[edgePoints, 0.72], [corePoints, 1]] as const) {
    context.save();
    context.save();
    applyView(context, view);
    trace(context, points);
    context.restore();
    context.clip();
    context.globalAlpha = alpha;
    art(context);
    context.restore();
  }
  context.save();
  applyView(context, view);
  trace(context, edgePoints);
  context.clip();
  // Pulp lies thinner over the wires: each line is a fine shadow beside a fine light.
  context.globalCompositeOperation = 'multiply';
  context.lineWidth = 0.9;
  context.strokeStyle = 'rgba(86, 72, 48, .12)';
  context.beginPath();
  for (let y = 0; y < SHEET.height; y += LAID.spacing) {
    context.moveTo(0, y);
    context.lineTo(SHEET.width, y);
  }
  context.stroke();
  context.lineWidth = 2.6;
  context.strokeStyle = 'rgba(86, 72, 48, .13)';
  context.beginPath();
  for (let x = LAID.chain / 2; x < SHEET.width; x += LAID.chain) {
    context.moveTo(x, 0);
    context.lineTo(x, SHEET.height);
  }
  context.stroke();
  context.globalCompositeOperation = 'soft-light';
  context.lineWidth = 0.8;
  context.strokeStyle = 'rgba(255, 250, 236, .3)';
  context.beginPath();
  for (let y = LAID.spacing / 2; y < SHEET.height; y += LAID.spacing) {
    context.moveTo(0, y);
    context.lineTo(SHEET.width, y);
  }
  context.stroke();
  context.globalCompositeOperation = 'source-over';
  const pattern = grain(context);
  if (pattern) {
    context.fillStyle = pattern;
    context.fillRect(0, 0, SHEET.width, SHEET.height);
  }
  context.restore();
  return canvas;
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * The sheet leaving the water. `lift` runs 0 to 1; `sheet` was composed for
 * `flat`, and travels from lying over the whole bath to resting in the window.
 */
export function paintLift(
  context: CanvasRenderingContext2D, bath: CanvasImageSource, sheet: HTMLCanvasElement,
  width: number, height: number, ratio: number, lift: number,
): void {
  const ease = lift * lift * (3 - 2 * lift);
  context.drawImage(bath, 0, 0, width, height);
  // The pattern has gone with the paper: only a ghost of it stays on the size.
  context.fillStyle = BENCH;
  context.globalAlpha = 0.93 * Math.min(1, ease * 1.6);
  context.fillRect(0, 0, width, height);
  context.globalAlpha = 1;
  const scale = mix(1.1, 1, ease);
  const rise = Math.sin(lift * Math.PI) * -18 * ratio;
  context.save();
  context.translate(width / 2, height / 2 + rise);
  context.rotate(Math.sin(lift * Math.PI) * -0.012);
  context.scale(scale, scale);
  context.globalAlpha = Math.min(1, lift * 5);
  context.shadowColor = 'rgba(30, 24, 14, .42)';
  context.shadowBlur = mix(2, 34, Math.sin(lift * Math.PI) * 0.5 + ease * 0.5) * ratio;
  context.shadowOffsetY = mix(1, 14, ease) * ratio;
  context.drawImage(sheet, -width / 2, -height / 2, width, height);
  context.shadowColor = 'transparent';
  context.restore();
  // A wet sheen that slides off as the sheet drains.
  if (lift < 1) {
    const at = mix(-0.4, 1.4, ease);
    const gradient = context.createLinearGradient(0, height * (at - 0.3), width * 0.15, height * (at + 0.3));
    gradient.addColorStop(0, 'rgba(255,252,244,0)');
    gradient.addColorStop(0.5, `rgba(255,252,244,${0.16 * (1 - ease)})`);
    gradient.addColorStop(1, 'rgba(255,252,244,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  }
}

export { PAPER, BENCH };
