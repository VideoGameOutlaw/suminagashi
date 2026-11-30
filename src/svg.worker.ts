import { replay } from './core/ink.ts';
import { exportSVG } from './core/svg.ts';
import type { SvgRequest } from './export.ts';

/** Outlines within 0.1 unit of the true curve: a tenth of a pixel at 1×, under half of one at 4×. */
export const SVG_TOLERANCE = 0.1;

self.onmessage = (event: MessageEvent<SvgRequest>) => {
  const { document, print } = event.data;
  const bath = replay(document.operations, SVG_TOLERANCE);
  self.postMessage(exportSVG(bath, document.palette, { print }));
};
