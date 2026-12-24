import { blobToDataUrl, compressPhoto, VIDEO_EMBED_LIMIT } from "./compress";
import { escapeHtml, slugify } from "./geo";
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

  for (let index = 0; index < album.media.length; index += 1) {
    const item = album.media[index];
    const blob = blobs.get(item.id);
    if (!blob) continue;

    if (item.kind === "photo") {
      const compressed = await compressPhoto(blob);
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
        const compressed = await compressPhoto(posterBlob);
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
  }

  return { media: packed, bytes };
}

export async function estimateExport(
  album: AlbumState,
  blobs: Map<string, Blob>,
  posters: Map<string, Blob>,
  options: ExportOptions,
): Promise<ExportEstimate> {
  const packed = await packAlbum(album, blobs, posters, options);
  const overhead = 220_000;
  return {
    bytes: packed.bytes + overhead,
    photoCount: album.media.filter((item) => item.kind === "photo").length,
    videoCount: album.media.filter((item) => item.kind === "video").length,
    embeddedVideos: packed.media.filter((item) => item.kind === "video" && item.embedded).length,
  };
}

export async function buildStandaloneHtml(
  album: AlbumState,
  blobs: Map<string, Blob>,
  posters: Map<string, Blob>,
  options: ExportOptions,
  onProgress?: (label: string, done: number, total: number) => void,
): Promise<{ html: string; filename: string; bytes: number }> {
  onProgress?.("Compressing photos", 0, album.media.length);
  const packed = await packAlbum(album, blobs, posters, options, (done, total) => {
    onProgress?.("Compressing photos", done, total);
  });

  onProgress?.("Inlining the map", album.media.length, album.media.length);
  const [leafletCss, leafletJs] = await Promise.all([
    fetchText("/vendor/leaflet/leaflet.css"),
    fetchText("/vendor/leaflet/leaflet.js"),
  ]);

  const mediaById = new Map(packed.media.map((item) => [item.id, item]));
  const payload = {
    title: album.title,
    subtitle: album.subtitle,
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
  const title = escapeHtml(album.title || "Waymark album");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>${leafletCss}</style>
  <style>${EXPORT_CSS}</style>
</head>
<body>
  <header class="top">
    <p class="eyebrow">Waymark album</p>
    <h1 id="album-title"></h1>
    <p class="sub" id="album-sub"></p>
  </header>
  <div id="map" role="application" aria-label="Trip map"></div>
  <nav class="timeline" id="timeline" aria-label="Stops"></nav>
  <main class="story" id="story"></main>
  <div class="lightbox" id="lightbox" hidden>
    <button type="button" class="close" id="lightbox-close" aria-label="Close">Close</button>
    <button type="button" class="nav prev" id="lightbox-prev" aria-label="Previous">‹</button>
    <div class="lightbox-stage" id="lightbox-stage"></div>
    <button type="button" class="nav next" id="lightbox-next" aria-label="Next">›</button>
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
    filename: `${slugify(album.title)}.html`,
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
html, body { margin: 0; background: #f4efe6; color: #241c16; font-family: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif; }
body { min-height: 100vh; }
.top { padding: 22px 18px 8px; }
.eyebrow { margin: 0; letter-spacing: 0.14em; text-transform: uppercase; font-size: 11px; color: #8a5a3b; font-family: ui-sans-serif, system-ui, sans-serif; }
h1 { margin: 6px 0 4px; font-size: clamp(28px, 6vw, 44px); line-height: 1.05; font-weight: 600; }
.sub { margin: 0; color: #5c5148; font-family: ui-sans-serif, system-ui, sans-serif; }
#map { height: 46vh; min-height: 280px; margin: 12px 12px 0; border-radius: 18px; overflow: hidden; border: 1px solid #e0d5c6; position: relative; z-index: 0; isolation: isolate; }
.timeline { display: flex; gap: 8px; overflow-x: auto; padding: 14px 12px 6px; }
.timeline button { flex: 0 0 auto; border: 1px solid #e0d5c6; background: #fffaf3; color: #241c16; border-radius: 999px; padding: 8px 12px; font: 600 13px ui-sans-serif, system-ui, sans-serif; }
.timeline button.active { background: #b5522a; color: white; border-color: #b5522a; }
.story { padding: 8px 16px 40px; }
.story h2 { margin: 8px 0 4px; font-size: 28px; }
.meta, .notes, .fact p, .empty { font-family: ui-sans-serif, system-ui, sans-serif; color: #5c5148; }
.notes { background: #fffaf3; border: 1px solid #e6dccf; border-radius: 14px; padding: 12px 14px; }
.facts { display: grid; gap: 10px; margin: 14px 0; }
.fact { background: #fffaf3; border-radius: 14px; padding: 12px 14px; border: 1px solid #eadfce; }
.fact h3 { margin: 0 0 6px; font-size: 16px; }
.gallery { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.gallery button { padding: 0; border: 0; background: none; border-radius: 12px; overflow: hidden; }
.gallery img, .gallery video { width: 100%; height: 140px; object-fit: cover; display: block; background: #e7dccb; }
.pin { width: 30px; height: 30px; border-radius: 50%; background: #b5522a; color: white; display: grid; place-items: center; font: 700 13px ui-sans-serif, system-ui, sans-serif; border: 2px solid #fffaf3; box-shadow: 0 4px 12px rgba(60,40,20,.25); }
.pin.active { background: #2f5d50; transform: scale(1.08); }
.lightbox { position: fixed; inset: 0; background: rgba(24,18,14,.92); display: grid; grid-template-columns: auto 1fr auto; align-items: center; z-index: 5000; }
.lightbox[hidden] { display: none; }
.lightbox-stage { display: grid; place-items: center; padding: 16px; }
.lightbox-stage img, .lightbox-stage video { max-width: 100%; max-height: 82vh; border-radius: 12px; }
.lightbox .close, .lightbox .nav { background: transparent; color: white; border: 0; font-size: 28px; padding: 12px; }
.lightbox .close { position: absolute; top: 8px; right: 8px; font-size: 14px; font-family: ui-sans-serif, system-ui, sans-serif; }
.video-note { font: 13px ui-sans-serif, system-ui, sans-serif; color: #5c5148; margin-top: 6px; }
@media (min-width: 860px) {
  body { display: grid; grid-template-columns: 1.15fr 0.85fr; grid-template-rows: auto 1fr auto; }
  .top { grid-column: 1 / -1; padding: 28px 28px 8px; }
  #map { grid-column: 1; grid-row: 2; height: calc(100vh - 210px); margin: 12px 8px 12px 24px; }
  .timeline { grid-column: 1 / -1; padding: 0 24px 8px; }
  .story { grid-column: 2; grid-row: 2; overflow: auto; padding: 12px 24px 24px 12px; }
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
titleEl.textContent = ALBUM.title || "Untitled album";
subEl.textContent = ALBUM.subtitle || "";

const map = L.map("map", { scrollWheelZoom: false });
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap"
}).addTo(map);

const markers = [];
const latlngs = ALBUM.stops.map((stop) => [stop.lat, stop.lon]);
if (latlngs.length > 1) {
  L.polyline(latlngs, { color: "#b5522a", weight: 3, opacity: 0.85 }).addTo(map);
}
ALBUM.stops.forEach((stop, index) => {
  const icon = L.divIcon({
    className: "",
    html: '<div class="pin" data-pin="' + index + '">' + (index + 1) + "</div>",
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

  const facts = (stop.highlights || []).map((fact) =>
    '<article class="fact"><h3>' + escapeText(fact.title || "Highlight") + "</h3><p>" + escapeText(fact.text) + "</p></article>"
  ).join("");
  const cards = (stop.media || []).map((item, mediaIndex) => {
    if (item.kind === "video" && item.embedded) {
      return '<button type="button" data-media="' + mediaIndex + '"><video src="' + item.src + '" poster="' + (item.poster || "") + '" muted playsinline></video></button>';
    }
    const src = item.kind === "video" ? (item.poster || item.src) : item.src;
    const note = item.kind === "video" && !item.embedded ? '<div class="video-note">Video kept as a still so this file stays easy to share.</div>' : "";
    return '<button type="button" data-media="' + mediaIndex + '"><img alt="" src="' + src + '" />' + note + "</button>";
  }).join("");

  story.innerHTML =
    "<h2>" + escapeText(stop.name) + "</h2>" +
    '<p class="meta">' + escapeText(stop.placeLabel || "") + "</p>" +
    (stop.notes ? '<p class="notes">' + escapeText(stop.notes) + "</p>" : "") +
    (facts ? '<div class="facts">' + facts + "</div>" : '<p class="empty">No location notes for this stop.</p>') +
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
