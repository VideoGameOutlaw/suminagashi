import { SHEET, type Point } from './core/types.ts';

/**
 * How the sheet lies on the screen. Portrait windows turn it a quarter turn
 * clockwise so it still fills them.
 */
export interface View {
  readonly scale: number;
  /** Top left of the drawn sheet. */
  readonly x: number;
  readonly y: number;
  /** Size of the drawn sheet. */
  readonly width: number;
  readonly height: number;
  readonly turned: boolean;
}

export function fitView(width: number, height: number, cover: boolean, margin = 0): View {
  const turned = height > width;
  const w = turned ? SHEET.height : SHEET.width;
  const h = turned ? SHEET.width : SHEET.height;
  const fit = [(width - margin * 2) / w, (height - margin * 2) / h] as const;
  const scale = cover ? Math.max(...fit) : Math.min(...fit);
  return {
    scale, turned, width: w * scale, height: h * scale,
    x: (width - w * scale) / 2, y: (height - h * scale) / 2,
  };
}

export function scaleView(view: View, ratio: number): View {
  return {
    ...view, scale: view.scale * ratio, x: view.x * ratio, y: view.y * ratio,
    width: view.width * ratio, height: view.height * ratio,
  };
}

/** Screen to sheet. Turned: screen right is sheet up, screen down is sheet right. */
export function toSheet(view: View, x: number, y: number): Point {
  const u = (x - view.x) / view.scale;
  const v = (y - view.y) / view.scale;
  return view.turned ? { x: v, y: SHEET.height - u } : { x: u, y: v };
}

export function toScreen(view: View, p: Point): Point {
  const u = view.turned ? SHEET.height - p.y : p.x;
  const v = view.turned ? p.x : p.y;
  return { x: view.x + u * view.scale, y: view.y + v * view.scale };
}

/** Make a 2D context draw in sheet units. */
export function applyView(context: CanvasRenderingContext2D, view: View): void {
  context.translate(view.x, view.y);
  context.scale(view.scale, view.scale);
  if (view.turned) context.transform(0, 1, -1, 0, SHEET.height, 0);
}
