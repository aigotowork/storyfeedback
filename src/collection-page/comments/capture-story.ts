import type { CommentSource } from '../../collection-file';
import { HttpAssetClient } from '../../assets-client';

/** Capture only the story viewport, with stable message IDs and visual pin numbers. */
export async function captureStory(
  iframe: HTMLIFrameElement,
  markers: Extract<CommentSource, { type: 'screenshot' }>['markers'],
): Promise<CommentSource> {
  const doc = iframe.contentDocument;
  if (!doc?.documentElement) throw new Error('Story preview is not available');
  const { toPng } = await import('html-to-image');
  const width = iframe.contentWindow!.innerWidth;
  const height = iframe.contentWindow!.innerHeight;
  const image = await toPng(doc.documentElement, {
    width,
    height,
    pixelRatio: 1,
    cacheBust: false,
    backgroundColor: '#ffffff',
  });
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const bitmap = new Image();
  bitmap.src = image;
  await bitmap.decode();
  context.drawImage(bitmap, 0, 0);
  for (const marker of markers) {
    const x = Math.max(18, Math.min(width - 18, marker.x));
    const y = Math.max(12, Math.min(height - 12, marker.y));
    context.fillStyle = '#029cfd';
    context.beginPath();
    context.roundRect(x - 17, y - 10, 34, 20, 6);
    context.fill();
    context.fillStyle = '#ffffff';
    context.font = 'bold 11px sans-serif';
    context.textAlign = 'center';
    context.fillText(marker.label, x, y + 4);
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('Screenshot encoding failed'))), 'image/png'),
  );
  const asset = await new HttpAssetClient().upload(blob, 'screenshot.png', 'image/png');
  return { type: 'screenshot', asset, width, height, capturedAt: new Date().toISOString(), markers };
}
