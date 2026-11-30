import type { MarblingDocument } from './core/types.ts';

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function downloadPNG(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('The browser could not encode this PNG.');
  downloadBlob(blob, `${filename}.png`);
}

export interface SvgRequest {
  readonly document: MarblingDocument;
  readonly print: boolean;
}

/** Outlines are computed in a worker, so the bath stays responsive meanwhile. */
export async function downloadSVG(request: SvgRequest, filename: string): Promise<void> {
  const worker = new Worker(new URL('./svg.worker.ts', import.meta.url), { type: 'module' });
  try {
    const text = await new Promise<string>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<string>) => resolve(event.data);
      worker.onerror = () => reject(new Error('The SVG could not be made.'));
      worker.postMessage(request);
    });
    downloadBlob(new Blob([text], { type: 'image/svg+xml;charset=utf-8' }), `${filename}.svg`);
  } finally {
    worker.terminate();
  }
}
