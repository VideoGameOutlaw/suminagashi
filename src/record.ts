import { downloadBlob } from './export.ts';
import type { Studio } from './studio.ts';

const TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

const supportedType = (): string | undefined =>
  typeof MediaRecorder === 'undefined' ? undefined : TYPES.find((type) => MediaRecorder.isTypeSupported(type));

export function canRecord(canvas: HTMLCanvasElement): boolean {
  return typeof canvas.captureStream === 'function' && supportedType() !== undefined;
}

/** Play the making-of and save what the canvas showed. */
export async function recordMaking(studio: Studio, filename: string): Promise<void> {
  const mimeType = supportedType();
  if (!mimeType) throw new Error('This browser cannot record WebM.');
  const stream = studio.canvas.captureStream(60);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 16_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start(500);
  try {
    await studio.play();
    // Hold on the finished sheet while the samples settle.
    await new Promise((resolve) => setTimeout(resolve, 1200));
  } finally {
    recorder.stop();
    await stopped;
    stream.getTracks().forEach((track) => track.stop());
  }
  downloadBlob(new Blob(chunks, { type: 'video/webm' }), filename);
}
