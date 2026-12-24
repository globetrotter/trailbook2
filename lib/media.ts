import exifr from "exifr";
import type { GpsSource, MediaItem, MediaKind } from "./types";

const PHOTO_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

const VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

export function isHeic(file: File): boolean {
  return (
    /image\/hei[cf]/i.test(file.type) ||
    /\.hei[cf]$/i.test(file.name)
  );
}

export function classifyFile(file: File): MediaKind | null {
  if (PHOTO_TYPES.has(file.type) || /\.(jpe?g|png|webp|hei[cf])$/i.test(file.name)) {
    return "photo";
  }
  if (VIDEO_TYPES.has(file.type) || /\.(mp4|webm|mov)$/i.test(file.name)) {
    return "video";
  }
  return null;
}

async function convertHeic(file: File): Promise<Blob> {
  const heic2any = (await import("heic2any")).default;
  const converted = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.9 });
  return Array.isArray(converted) ? converted[0] : converted;
}

function asIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return null;
}

async function readExif(file: Blob): Promise<{
  lat: number | null;
  lon: number | null;
  takenAt: string | null;
}> {
  try {
    const gps = await exifr.gps(file);
    const meta = (await exifr.parse(file, [
      "DateTimeOriginal",
      "CreateDate",
      "ModifyDate",
      "DateTimeDigitized",
    ])) as Record<string, unknown> | undefined;
    const lat = typeof gps?.latitude === "number" ? gps.latitude : null;
    const lon = typeof gps?.longitude === "number" ? gps.longitude : null;
    const takenAt =
      asIso(meta?.DateTimeOriginal) ||
      asIso(meta?.CreateDate) ||
      asIso(meta?.DateTimeDigitized) ||
      asIso(meta?.ModifyDate);
    return { lat, lon, takenAt };
  } catch {
    return { lat: null, lon: null, takenAt: null };
  }
}

function captureVideoFrame(file: Blob): Promise<{ poster: Blob; duration: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    const cleanup = () => {
      URL.revokeObjectURL(url);
      video.removeAttribute("src");
      video.load();
    };

    video.onerror = () => {
      cleanup();
      reject(new Error("Could not read video"));
    };

    video.onloadeddata = () => {
      const seekTo = Math.min(0.2, Math.max(0, (video.duration || 1) * 0.1));
      const finish = () => {
        const canvas = document.createElement("canvas");
        const width = video.videoWidth || 960;
        const height = video.videoHeight || 720;
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          cleanup();
          reject(new Error("Canvas unavailable"));
          return;
        }
        ctx.drawImage(video, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            const duration = Number.isFinite(video.duration) ? video.duration : 0;
            cleanup();
            if (!blob) reject(new Error("Could not capture poster"));
            else resolve({ poster: blob, duration });
          },
          "image/jpeg",
          0.82,
        );
      };
      if (video.readyState >= 2) {
        video.currentTime = seekTo;
        video.onseeked = finish;
      } else {
        finish();
      }
    };
  });
}

export type ImportedMedia = {
  item: MediaItem;
  blob: Blob;
  posterBlob?: Blob;
};

export async function importMediaFile(
  file: File,
  gpsOverride?: { lat: number; lon: number; source: GpsSource },
): Promise<ImportedMedia> {
  const kind = classifyFile(file);
  if (!kind) {
    throw new Error(`${file.name} is not a supported photo or video`);
  }

  const exif = await readExif(file);
  let displayBlob: Blob = file;
  let mime = file.type || (kind === "video" ? "video/mp4" : "image/jpeg");

  if (kind === "photo" && isHeic(file)) {
    try {
      displayBlob = await convertHeic(file);
      mime = "image/jpeg";
    } catch {
      throw new Error(
        `${file.name} is HEIC/HEIF and could not be converted in this browser. Export it as JPEG and try again.`,
      );
    }
  }

  let posterBlob: Blob | undefined;
  let posterUrl: string | undefined;
  let duration: number | undefined;
  if (kind === "video") {
    try {
      const frame = await captureVideoFrame(displayBlob);
      posterBlob = frame.poster;
      posterUrl = URL.createObjectURL(frame.poster);
      duration = frame.duration;
    } catch {
      posterBlob = undefined;
    }
  }

  const lat = gpsOverride?.lat ?? exif.lat;
  const lon = gpsOverride?.lon ?? exif.lon;
  const gpsSource: GpsSource | null =
    lat != null && lon != null ? (gpsOverride?.source ?? "exif") : null;

  const item: MediaItem = {
    id: crypto.randomUUID(),
    kind,
    name: file.name,
    mime,
    previewUrl: URL.createObjectURL(displayBlob),
    posterUrl,
    takenAt: exif.takenAt ?? (file.lastModified ? new Date(file.lastModified).toISOString() : null),
    lat,
    lon,
    gpsSource,
    duration,
    byteSize: displayBlob.size,
  };

  return { item, blob: displayBlob, posterBlob };
}

export async function fileFromUrl(url: string, name: string, type: string): Promise<File> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${name}`);
  const blob = await response.blob();
  return new File([blob], name, { type: type || blob.type });
}
