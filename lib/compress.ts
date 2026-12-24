const DISPLAY_EDGE = 1600;
const THUMB_EDGE = 420;

export type PhotoProfile = {
  maxEdge: number;
  quality: number;
};

export function workingProfile(photoCount: number): PhotoProfile {
  if (photoCount <= 80) return { maxEdge: DISPLAY_EDGE, quality: 0.84 };
  if (photoCount <= 280) return { maxEdge: 1400, quality: 0.8 };
  return { maxEdge: 1200, quality: 0.76 };
}

export function exportProfile(photoCount: number): PhotoProfile {
  if (photoCount <= 48) return { maxEdge: 1400, quality: 0.72 };
  if (photoCount <= 140) return { maxEdge: 1200, quality: 0.66 };
  if (photoCount <= 320) return { maxEdge: 1000, quality: 0.6 };
  if (photoCount <= 640) return { maxEdge: 860, quality: 0.55 };
  return { maxEdge: 740, quality: 0.5 };
}

export function thumbProfile(): PhotoProfile {
  return { maxEdge: THUMB_EDGE, quality: 0.68 };
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode JPEG"))),
      "image/jpeg",
      quality,
    );
  });
}

export async function renderJpeg(blob: Blob, maxEdge: number, quality: number): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(bitmap, 0, 0, width, height);
    return await canvasToBlob(canvas, quality);
  } finally {
    bitmap.close();
  }
}

export async function compressPhoto(
  blob: Blob,
  profile: PhotoProfile = exportProfile(1),
): Promise<{ dataUrl: string; bytes: number }> {
  const jpeg = await renderJpeg(blob, profile.maxEdge, profile.quality);
  const dataUrl = await blobToDataUrl(jpeg);
  const bytes = Math.round((dataUrl.length - "data:image/jpeg;base64,".length) * 0.75);
  return { dataUrl, bytes };
}

export function estimatePhotoBytes(blobSize: number, profile: PhotoProfile): number {
  const edgeFactor = Math.min(1, profile.maxEdge / 1400);
  const target = Math.round(160_000 * edgeFactor * (profile.quality / 0.72));
  return Math.min(Math.round(blobSize * 1.15), Math.max(18_000, target));
}

export const VIDEO_EMBED_LIMIT = 2.5 * 1024 * 1024;
