import {
  blobToDataUrl,
  compressPhoto,
  estimatePhotoBytes,
  exportProfile,
  VIDEO_EMBED_LIMIT,
} from "./compress";
import { escapeHtml, slugify } from "./geo";
import { copyFor } from "./i18n";
import type { AlbumState, MediaItem } from "./types";

export type ExportOptions = {
  includeVideos: boolean;
};

export type ExportEstimate = {
  bytes: number;
  photoCount: number;
  videoCount: number;
  embeddedVideos: number;
};

type PackedMedia = {
  id: string;
  kind: "photo" | "video";
  name: string;
  takenAt: string | null;
  src: string;
  poster?: string;
  embedded: boolean;
};

async function fetchText(path: string): Promise<string> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path}`);
  return response.text();
}

function safeScript(source: string): string {
  return source.replace(/<\/script/gi, "<\\/script");
}

export async function packAlbum(
  album: AlbumState,
  blobs: Map<string, Blob>,
  posters: Map<string, Blob>,
  options: ExportOptions,
  onProgress?: (done: number, total: number) => void,
): Promise<{ media: PackedMedia[]; bytes: number }> {
  const packed: PackedMedia[] = [];
  let bytes = 0;
  const total = album.media.length;
  const profile = exportProfile(album.media.filter((item) => item.kind === "photo").length);

  for (let index = 0; index < album.media.length; index += 1) {
    const item = album.media[index];
    const blob = blobs.get(item.id);
    if (!blob) continue;

    if (item.kind === "photo") {
      const compressed = await compressPhoto(blob, profile);
      packed.push({
        id: item.id,
        kind: "photo",
        name: item.name,
        takenAt: item.takenAt,
        src: compressed.dataUrl,
        embedded: true,
      });
      bytes += compressed.dataUrl.length;
    } else {
      const posterBlob = posters.get(item.id);
      let poster = "";
      if (posterBlob) {
        const compressed = await compressPhoto(posterBlob, profile);
        poster = compressed.dataUrl;
        bytes += poster.length;
      }
      const canEmbed = options.includeVideos && blob.size <= VIDEO_EMBED_LIMIT;
      let src = poster;
      if (canEmbed) {
        src = await blobToDataUrl(blob);
        bytes += src.length;
      }
      packed.push({
        id: item.id,
        kind: "video",
        name: item.name,
        takenAt: item.takenAt,
        src,
        poster,
        embedded: canEmbed,
      });
    }
    onProgress?.(index + 1, total);
    if (index % 8 === 7) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  return { media: packed, bytes };
}

export async function estimateExport(
  album: AlbumState,
  blobs: Map<string, Blob>,
  posters: Map<string, Blob>,
  options: ExportOptions,
): Promise<ExportEstimate> {
  const photoCount = album.media.filter((item) => item.kind === "photo").length;
  const profile = exportProfile(photoCount);
  let bytes = 220_000;
  for (const item of album.media) {
    const blob = blobs.get(item.id);
    if (!blob) continue;
    if (item.kind === "photo") {
      bytes += Math.round(estimatePhotoBytes(blob.size, profile) * 1.37);
      continue;
    }
    const poster = posters.get(item.id);
    if (poster) bytes += Math.round(estimatePhotoBytes(poster.size, profile) * 1.37);
    if (options.includeVideos && blob.size <= VIDEO_EMBED_LIMIT) {
      bytes += Math.round(blob.size * 1.37);
    }
  }
  return {
    bytes,
    photoCount: album.media.filter((item) => item.kind === "photo").length,
    videoCount: album.media.filter((item) => item.kind === "video").length,
    embeddedVideos: album.media.filter((item) => {
      const blob = blobs.get(item.id);
      return item.kind === "video" && options.includeVideos && Boolean(blob && blob.size <= VIDEO_EMBED_LIMIT);
    }).length,
  };
}

export async function buildStandaloneHtml(
  album: AlbumState,
  blobs: Map<string, Blob>,
  posters: Map<string, Blob>,
  options: ExportOptions,
  onProgress?: (label: string, done: number, total: number) => void,
): Promise<{ html: string; filename: string; bytes: number }> {
  const copy = copyFor(album.language);
  onProgress?.(copy.compressing, 0, album.media.length);
  const packed = await packAlbum(album, blobs, posters, options, (done, total) => {
    onProgress?.(copy.compressing, done, total);
  });

  onProgress?.(copy.inliningMap, album.media.length, album.media.length);
  const [leafletCss, leafletJs] = await Promise.all([
    fetchText("/vendor/leaflet/leaflet.css"),
    fetchText("/vendor/leaflet/leaflet.js"),
  ]);

  const mediaById = new Map(packed.media.map((item) => [item.id, item]));
  const payload = {
    title: album.title,
    subtitle: album.subtitle,
    language: album.language,
    copy: {
      highlight: copy.highlightFallback,
      noNotes: copy.noLocationNotes,
      videoStill: copy.videoStill,
      untitled: copy.untitled,
    },
    stops: album.stops.map((stop, index) => ({
      id: stop.id,
      index: index + 1,
      name: stop.name,
      placeLabel: stop.placeLabel,
      lat: stop.lat,
      lon: stop.lon,
      notes: stop.notes,
      highlights: stop.highlights.filter((fact) => fact.title || fact.text),
      media: stop.mediaIds
        .map((id) => mediaById.get(id))
        .filter((item): item is PackedMedia => Boolean(item)),
    })),
  };

  const json = JSON.stringify(payload).replace(/</g, "\\u003c");
  const title = escapeHtml(album.title || copy.photoAlbum);

  const html = `<!DOCTYPE html>
<html lang="${album.language}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>${leafletCss}</style>
  <style>${EXPORT_CSS}</style>
</head>
<body>
  <header class="top">
    <p class="eyebrow">${escapeHtml(copy.exportEyebrow)}</p>
    <p class="stamp">${escapeHtml(copy.travelJournal)}</p>
    <h1 id="album-title"></h1>
    <p class="sub" id="album-sub"></p>
  </header>
  <div id="map" role="application" aria-label="${escapeHtml(copy.tripMap)}"></div>
  <nav class="timeline" id="timeline" aria-label="${escapeHtml(copy.tripStops)}"></nav>
  <main class="story" id="story"></main>
  <footer class="foot">${escapeHtml(copy.madeWith)}</footer>
  <div class="lightbox" id="lightbox" hidden>
    <button type="button" class="close" id="lightbox-close" aria-label="${escapeHtml(copy.close)}">${escapeHtml(copy.close)}</button>
    <button type="button" class="nav prev" id="lightbox-prev" aria-label="${escapeHtml(copy.previous)}">‹</button>
    <div class="lightbox-stage" id="lightbox-stage"></div>
    <button type="button" class="nav next" id="lightbox-next" aria-label="${escapeHtml(copy.next)}">›</button>
  </div>
  <script>${safeScript(leafletJs)}</script>
  <script>
    const ALBUM = ${json};
    ${EXPORT_JS}
  </script>
</body>
</html>`;

  return {
    html,
    filename: `trailbook-${slugify(album.title)}.html`,
    bytes: new Blob([html]).size,
  };
}

export function downloadHtml(html: string, filename: string) {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function mediaForStop(stopMediaIds: string[], media: MediaItem[]): MediaItem[] {
  return stopMediaIds
    .map((id) => media.find((item) => item.id === id))
    .filter((item): item is MediaItem => Boolean(item));
}

const EXPORT_CSS = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
html, body { margin: 0; color: #3b2218; font-family: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif; }
body {
  min-height: 100vh;
  background:
    radial-gradient(900px 420px at 0% -10%, rgba(224,160,26,.42), transparent 58%),
    radial-gradient(760px 380px at 100% 0%, rgba(201,68,104,.22), transparent 52%),
    linear-gradient(180deg, #f8e7c2 0%, #f3d3a4 100%);
}
.top { padding: 22px 18px 8px; }
.eyebrow { margin: 0; letter-spacing: 0.18em; text-transform: uppercase; font-size: 12px; font-weight: 700; color: #c4512c; font-family: ui-sans-serif, system-ui, sans-serif; }
.stamp { display: inline-block; margin: 8px 0 0; border: 1.5px dashed #c94468; color: #c94468; border-radius: 999px; padding: 3px 9px; font: 700 11px ui-sans-serif, system-ui, sans-serif; letter-spacing: .12em; text-transform: uppercase; transform: rotate(-3deg); background: rgba(255,246,232,.75); }
h1 { margin: 8px 0 4px; font-size: clamp(30px, 6vw, 48px); line-height: 1.02; font-weight: 600; color: #7a2e1c; }
.sub { margin: 0; color: #6a4332; font-family: ui-sans-serif, system-ui, sans-serif; font-style: italic; }
#map { height: 46vh; min-height: 280px; margin: 12px 12px 0; border-radius: 18px; overflow: hidden; border: 3px solid #e0a01a; box-shadow: 0 0 0 4px rgba(196,81,44,.18); position: relative; z-index: 0; isolation: isolate; }
.timeline { display: flex; gap: 8px; overflow-x: auto; padding: 14px 12px 6px; }
.timeline button { flex: 0 0 auto; border: 1px solid #e0a86a; background: #fff4df; color: #3b2218; border-radius: 999px; padding: 8px 12px; font: 600 13px ui-sans-serif, system-ui, sans-serif; }
.timeline button.active { background: #1c7a62; color: #fff8ee; border-color: #1c7a62; }
.story { padding: 8px 16px 24px; }
.story h2 { margin: 8px 0 4px; font-size: 30px; color: #7a2e1c; }
.meta, .notes, .fact p, .empty { font-family: ui-sans-serif, system-ui, sans-serif; color: #6a4332; }
.notes { background: #fff6e8; border: 1px solid #e0a86a; border-radius: 14px; padding: 12px 14px; color: #3b2218; }
.facts { display: grid; gap: 10px; margin: 14px 0; }
.fact { border-radius: 16px; padding: 12px 14px; border: 1px solid #e0a01a; background: #fff1d2; }
.fact.tone-1 { background: #e5f4f1; border-color: #7dbeb4; }
.fact h3 { margin: 0 0 6px; font-size: 18px; color: #7a2e1c; }
.gallery { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.gallery button { padding: 0; border: 0; background: none; border-radius: 12px; overflow: hidden; }
.gallery img, .gallery video { width: 100%; height: 140px; object-fit: cover; display: block; background: #f0c98a; border: 2px solid #fff6e8; }
.pin { width: 32px; height: 32px; border-radius: 50%; color: #fff8ee; display: grid; place-items: center; font: 700 13px ui-sans-serif, system-ui, sans-serif; border: 2px solid #fff8ee; box-shadow: 0 4px 12px rgba(90,40,16,.28); }
.pin.tone-0 { background: #c4512c; }
.pin.tone-1 { background: #c98412; color: #3b2218; }
.pin.tone-2 { background: #c94468; }
.pin.tone-3 { background: #1c7a62; }
.pin.tone-4 { background: #147c84; }
.pin.active { box-shadow: 0 0 0 3px #f0c14b, 0 6px 14px rgba(90,40,16,.3); transform: scale(1.08); }
.lightbox { position: fixed; inset: 0; background: rgba(58,28,18,.92); display: grid; grid-template-columns: auto 1fr auto; align-items: center; z-index: 5000; }
.lightbox[hidden] { display: none; }
.lightbox-stage { display: grid; place-items: center; padding: 16px; }
.lightbox-stage img, .lightbox-stage video { max-width: 100%; max-height: 82vh; border-radius: 12px; border: 3px solid #f0c14b; }
.lightbox .close, .lightbox .nav { background: transparent; color: #fff8ee; border: 0; font-size: 28px; padding: 12px; }
.lightbox .close { position: absolute; top: 8px; right: 8px; font-size: 14px; font-family: ui-sans-serif, system-ui, sans-serif; }
.video-note { font: 13px ui-sans-serif, system-ui, sans-serif; color: #6a4332; margin-top: 6px; }
.foot { padding: 8px 18px 24px; color: #c4512c; font: 700 12px ui-sans-serif, system-ui, sans-serif; letter-spacing: 0.12em; text-transform: uppercase; }
@media (min-width: 860px) {
  body { display: grid; grid-template-columns: 1.15fr 0.85fr; grid-template-rows: auto 1fr auto auto; }
  .top { grid-column: 1 / -1; padding: 28px 28px 8px; }
  #map { grid-column: 1; grid-row: 2; height: calc(100vh - 230px); margin: 12px 8px 12px 24px; }
  .timeline { grid-column: 1 / -1; padding: 0 24px 8px; }
  .story { grid-column: 2; grid-row: 2; overflow: auto; padding: 12px 24px 24px 12px; }
  .foot { grid-column: 1 / -1; padding: 0 28px 20px; }
  .gallery { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .gallery img, .gallery video { height: 160px; }
}
`;

const EXPORT_JS = `
const titleEl = document.getElementById("album-title");
const subEl = document.getElementById("album-sub");
const timeline = document.getElementById("timeline");
const story = document.getElementById("story");
const lightbox = document.getElementById("lightbox");
const stage = document.getElementById("lightbox-stage");
titleEl.textContent = ALBUM.title || ALBUM.copy.untitled || "Untitled album";
subEl.textContent = ALBUM.subtitle || "";

const map = L.map("map", { scrollWheelZoom: false });
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap"
}).addTo(map);

const markers = [];
const latlngs = ALBUM.stops.map((stop) => [stop.lat, stop.lon]);
if (latlngs.length > 1) {
  L.polyline(latlngs, { color: "#c4512c", weight: 4, opacity: 0.92 }).addTo(map);
}
ALBUM.stops.forEach((stop, index) => {
  const icon = L.divIcon({
    className: "",
    html: '<div class="pin tone-' + (index % 5) + '" data-pin="' + index + '">' + (index + 1) + "</div>",
    iconSize: [30, 30],
    iconAnchor: [15, 15]
  });
  const marker = L.marker([stop.lat, stop.lon], { icon }).addTo(map);
  marker.on("click", () => showStop(index, true));
  markers.push(marker);
});
if (latlngs.length) map.fitBounds(latlngs, { padding: [28, 28], maxZoom: 14 });
else map.setView([20, 0], 2);

let active = 0;
let gallery = [];
let galleryIndex = 0;

function escapeText(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showStop(index, fly) {
  active = index;
  const stop = ALBUM.stops[index];
  if (!stop) return;
  document.querySelectorAll(".pin").forEach((pin, pinIndex) => {
    pin.classList.toggle("active", pinIndex === index);
  });
  timeline.querySelectorAll("button").forEach((button, buttonIndex) => {
    button.classList.toggle("active", buttonIndex === index);
  });
  if (fly) map.flyTo([stop.lat, stop.lon], Math.max(map.getZoom(), 14), { duration: 0.7 });

  const facts = (stop.highlights || []).map((fact, factIndex) =>
    '<article class="fact tone-' + (factIndex % 2) + '"><h3>' + escapeText(fact.title || ALBUM.copy.highlight) + "</h3><p>" + escapeText(fact.text) + "</p></article>"
  ).join("");
  const cards = (stop.media || []).map((item, mediaIndex) => {
    if (item.kind === "video" && item.embedded) {
      return '<button type="button" data-media="' + mediaIndex + '"><video src="' + item.src + '" poster="' + (item.poster || "") + '" muted playsinline preload="none"></video></button>';
    }
    const src = item.kind === "video" ? (item.poster || item.src) : item.src;
    const note = item.kind === "video" && !item.embedded ? '<div class="video-note">' + escapeText(ALBUM.copy.videoStill) + "</div>" : "";
    return '<button type="button" data-media="' + mediaIndex + '"><img alt="" loading="lazy" decoding="async" src="' + src + '" />' + note + "</button>";
  }).join("");

  story.innerHTML =
    "<h2>" + escapeText(stop.name) + "</h2>" +
    '<p class="meta">' + escapeText(stop.placeLabel || "") + "</p>" +
    (stop.notes ? '<p class="notes">' + escapeText(stop.notes) + "</p>" : "") +
    (facts ? '<div class="facts">' + facts + "</div>" : '<p class="empty">' + escapeText(ALBUM.copy.noNotes) + "</p>") +
    '<div class="gallery">' + cards + "</div>";

  gallery = stop.media || [];
  story.querySelectorAll("[data-media]").forEach((button) => {
    button.addEventListener("click", () => openLightbox(Number(button.getAttribute("data-media"))));
  });
}

function openLightbox(index) {
  galleryIndex = index;
  renderLightbox();
  lightbox.hidden = false;
}
function renderLightbox() {
  const item = gallery[galleryIndex];
  if (!item) return;
  if (item.kind === "video" && item.embedded) {
    stage.innerHTML = '<video src="' + item.src + '" poster="' + (item.poster || "") + '" controls playsinline></video>';
  } else {
    const src = item.kind === "video" ? (item.poster || item.src) : item.src;
    stage.innerHTML = '<img alt="" src="' + src + '" />';
  }
}
function closeLightbox() { lightbox.hidden = true; stage.innerHTML = ""; }

ALBUM.stops.forEach((stop, index) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = (index + 1) + " · " + stop.name;
  button.addEventListener("click", () => showStop(index, true));
  timeline.appendChild(button);
});

document.getElementById("lightbox-close").addEventListener("click", closeLightbox);
document.getElementById("lightbox-prev").addEventListener("click", () => {
  if (!gallery.length) return;
  galleryIndex = (galleryIndex - 1 + gallery.length) % gallery.length;
  renderLightbox();
});
document.getElementById("lightbox-next").addEventListener("click", () => {
  if (!gallery.length) return;
  galleryIndex = (galleryIndex + 1) % gallery.length;
  renderLightbox();
});
lightbox.addEventListener("click", (event) => {
  if (event.target === lightbox) closeLightbox();
});
document.addEventListener("keydown", (event) => {
  if (lightbox.hidden) return;
  if (event.key === "Escape") closeLightbox();
  if (event.key === "ArrowRight") document.getElementById("lightbox-next").click();
  if (event.key === "ArrowLeft") document.getElementById("lightbox-prev").click();
});

if (ALBUM.stops.length) showStop(0, false);
setTimeout(() => map.invalidateSize(), 200);
`;
