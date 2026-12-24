import exifr from "exifr";
import { renderJpeg, thumbProfile, workingProfile } from "./compress";
import { copyFor } from "./i18n";
import type { AlbumLanguage, GpsSource, MediaItem, MediaKind } from "./types";

const PHOTO_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

const VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const HEIC_BRANDS = ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"];

export const MAX_ALBUM_ITEMS = 1000;

export function isHeicNameOrType(file: File): boolean {
  return /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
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

async function fileBrandHead(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  if (bytes.length < 12) return "";
  return String.fromCharCode(...bytes);
}

export async function fileLooksHeic(file: File): Promise<boolean> {
  const head = await fileBrandHead(file);
  if (head.slice(4, 8) === "ftyp" && HEIC_BRANDS.some((brand) => head.includes(brand))) {
    return true;
  }
  if (head.startsWith("\xff\xd8") || head.startsWith("\x89PNG") || head.includes("WEBP")) {
    return false;
  }
  return isHeicNameOrType(file);
}

export async function mediaKind(file: File): Promise<MediaKind | null> {
  if (await fileLooksHeic(file)) return "photo";
  return classifyFile(file);
}

async function decodeNativeJpeg(blob: Blob): Promise<Blob | null> {
  try {
    return await renderJpeg(blob, 4096, 0.92);
  } catch {
    return null;
  }
}

async function convertHeic(file: File): Promise<Blob> {
  const native = await decodeNativeJpeg(file);
  if (native) return native;

  const { heicTo } = await import("heic-to");
  return heicTo({ blob: file, type: "image/jpeg", quality: 0.9 });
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
  thumbBlob?: Blob;
  posterBlob?: Blob;
};

export async function importMediaFile(
  file: File,
  photoCount = 1,
  language: AlbumLanguage = "en",
  gpsOverride?: { lat: number; lon: number; source: GpsSource },
): Promise<ImportedMedia> {
  const copy = copyFor(language);
  const heic = await fileLooksHeic(file);
  const kind = heic ? "photo" : classifyFile(file);
  if (!kind) {
    throw new Error(copy.unsupported(file.name));
  }

  const exif = await readExif(file);
  let displayBlob: Blob = file;
  let thumbBlob: Blob | undefined;
  let mime = file.type || (kind === "video" ? "video/mp4" : "image/jpeg");

  if (kind === "photo") {
    try {
      const source = heic ? await convertHeic(file) : file;
      const working = workingProfile(photoCount);
      displayBlob = await renderJpeg(source, working.maxEdge, working.quality);
      const thumb = thumbProfile();
      thumbBlob = await renderJpeg(displayBlob, thumb.maxEdge, thumb.quality);
      mime = "image/jpeg";
    } catch {
      if (heic) {
        throw new Error(copy.heicFailed(file.name));
      }
      throw new Error(copy.photoFailed(file.name));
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

  const displayUrl = URL.createObjectURL(displayBlob);
  const item: MediaItem = {
    id: crypto.randomUUID(),
    kind,
    name: file.name,
    mime,
    previewUrl: thumbBlob ? URL.createObjectURL(thumbBlob) : displayUrl,
    displayUrl,
    posterUrl,
    takenAt: exif.takenAt ?? (file.lastModified ? new Date(file.lastModified).toISOString() : null),
    lat,
    lon,
    gpsSource,
    duration,
    byteSize: displayBlob.size,
  };

  return { item, blob: displayBlob, thumbBlob, posterBlob };
}

export async function fileFromUrl(url: string, name: string, type: string): Promise<File> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${name}`);
  const blob = await response.blob();
  return new File([blob], name, { type: type || blob.type });
}

export function revokeMediaUrls(item: MediaItem) {
  URL.revokeObjectURL(item.previewUrl);
  if (item.displayUrl && item.displayUrl !== item.previewUrl) {
    URL.revokeObjectURL(item.displayUrl);
  }
  if (item.posterUrl) URL.revokeObjectURL(item.posterUrl);
}
