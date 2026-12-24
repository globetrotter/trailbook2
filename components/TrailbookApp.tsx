"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clusterStops, stopTimeRange, unplacedMedia } from "@/lib/cluster";
import { formatBytes, formatWhen } from "@/lib/geo";
import {
  buildStandaloneHtml,
  downloadHtml,
  estimateExport,
  mediaForStop,
} from "@/lib/exportHtml";
import { classifyFile, fileFromUrl, importMediaFile } from "@/lib/media";
import { clearAlbum, loadAlbum, saveAlbum } from "@/lib/persist";
import type { AlbumState, Highlight, MediaItem, Stop } from "@/lib/types";

const AlbumMap = dynamic(() => import("./AlbumMap"), {
  ssr: false,
  loading: () => <div className="map-fallback">Opening the map…</div>,
});

const EMPTY: AlbumState = {
  title: "Untitled album",
  subtitle: "",
  media: [],
  stops: [],
};

async function fetchJsonRetry<T>(url: string, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url);
      const data = (await response.json()) as T & { error?: string };
      if (!response.ok) throw new Error(data.error || "Lookup failed");
      return data;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => window.setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Lookup failed");
}

const DEMO_NOTES = [
  "Climbed the vermilion gates before the path filled with visitors.",
  "Lunch along the covered market street.",
  "Lanterns coming on between the wooden houses.",
  "The temple stage looking out over the hillside.",
  "A quiet walk under the bamboo.",
];

type SearchHit = { label: string; lat: number; lon: number };

function emptyHighlights(): Highlight[] {
  return [
    { title: "", text: "" },
    { title: "", text: "" },
  ];
}

export default function TrailbookApp() {
  const [album, setAlbum] = useState<AlbumState>(EMPTY);
  const [activeStopId, setActiveStopId] = useState<string | null>(null);
  const [placingId, setPlacingId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ ids: string[]; index: number } | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [search, setSearch] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [includeVideos, setIncludeVideos] = useState(true);
  const [estimate, setEstimate] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [ready, setReady] = useState(false);

  const blobsRef = useRef(new Map<string, Blob>());
  const postersRef = useRef(new Map<string, Blob>());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const enrichingRef = useRef(new Set<string>());
  const albumRef = useRef(album);
  albumRef.current = album;

  const unplaced = useMemo(() => unplacedMedia(album.media), [album.media]);
  const activeStop = album.stops.find((stop) => stop.id === activeStopId) ?? album.stops[0] ?? null;
  const activeMedia = activeStop ? mediaForStop(activeStop.mediaIds, album.media) : [];

  const persistSoon = useCallback((next: AlbumState) => {
    void saveAlbum(next, blobsRef.current, postersRef.current).catch(() => {
      // Persistence is best-effort; the album still works in this session.
    });
  }, []);

  const applyAlbum = useCallback(
    (updater: (current: AlbumState) => AlbumState) => {
      setAlbum((current) => {
        const next = updater(current);
        persistSoon(next);
        return next;
      });
    },
    [persistSoon],
  );

  const enrichStops = useCallback(async (stops: Stop[]) => {
    const pending = stops.filter((stop) => {
      if (stop.factsStatus === "ready" || stop.factsStatus === "empty") return false;
      if (enrichingRef.current.has(stop.id)) return false;
      enrichingRef.current.add(stop.id);
      return true;
    });

    async function enrichOne(stop: Stop) {
      setAlbum((current) => ({
        ...current,
        stops: current.stops.map((item) =>
          item.id === stop.id ? { ...item, factsStatus: "loading" } : item,
        ),
      }));

      const placeResult = await fetchJsonRetry<{ name?: string; label?: string }>(
        `/api/reverse?lat=${stop.lat}&lon=${stop.lon}`,
      ).then(
        (value) => ({ ok: true as const, value }),
        () => ({ ok: false as const, value: { name: "", label: "" } }),
      );
      const factsResult = await fetchJsonRetry<{ highlights?: Highlight[] }>(
        `/api/highlights?lat=${stop.lat}&lon=${stop.lon}`,
      ).then(
        (value) => ({ ok: true as const, value }),
        () => ({ ok: false as const, value: { highlights: [] as Highlight[] } }),
      );

      const place = placeResult.value;
      const highlights = (factsResult.value.highlights ?? []).slice(0, 2);
      while (highlights.length < 2) highlights.push({ title: "", text: "" });

      setAlbum((current) => {
        const next = {
          ...current,
          stops: current.stops.map((item) => {
            if (item.id !== stop.id) return item;
            const nearby = highlights.find(
              (fact) => fact.title && typeof fact.dist === "number" && fact.dist <= 200,
            )?.title;
            const lookedUp = place.name || "";
            const chosen = nearby || lookedUp || item.name;
            const factsStatus = factsResult.ok
              ? highlights.some((fact) => fact.text)
                ? "ready"
                : "empty"
              : "error";
            return {
              ...item,
              name: item.nameLocked ? item.name : chosen,
              placeLabel:
                item.nameLocked && item.placeLabel
                  ? item.placeLabel
                  : place.label || place.name || item.placeLabel,
              highlights: item.highlightsLocked || !factsResult.ok ? item.highlights : highlights,
              factsStatus,
            } satisfies Stop;
          }),
        };
        persistSoon(next);
        return next;
      });
      enrichingRef.current.delete(stop.id);
    }

    let cursor = 0;
    async function worker() {
      while (cursor < pending.length) {
        const stop = pending[cursor];
        cursor += 1;
        await enrichOne(stop);
      }
    }
    await Promise.all([worker(), worker()]);
  }, [persistSoon]);

  const rebuild = useCallback(
    (media: MediaItem[], previous: Stop[], title?: string, subtitle?: string) => {
      const stops = clusterStops(media, previous);
      const next: AlbumState = {
        title: title ?? albumRef.current.title,
        subtitle: subtitle ?? albumRef.current.subtitle,
        media,
        stops,
      };
      setAlbum(next);
      persistSoon(next);
      setActiveStopId((current) => stops.find((stop) => stop.id === current)?.id ?? stops[0]?.id ?? null);
      void enrichStops(stops);
      return next;
    },
    [enrichStops, persistSoon],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const stored = await loadAlbum();
        if (cancelled || !stored) {
          setReady(true);
          return;
        }
        blobsRef.current = stored.blobs;
        postersRef.current = stored.posters;
        setAlbum(stored.album);
        setActiveStopId(stored.album.stops[0]?.id ?? null);
        void enrichStops(stored.album.stops);
      } catch {
        // Start empty if saved data cannot be read.
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enrichStops]);

  useEffect(() => {
    if (!status || busy || exporting) return;
    const timer = window.setTimeout(() => setStatus(""), 3200);
    return () => window.clearTimeout(timer);
  }, [status, busy, exporting]);

  useEffect(() => {
    if (!album.media.length) {
      setEstimate(null);
      return;
    }
    const handle = window.setTimeout(() => {
      void estimateExport(album, blobsRef.current, postersRef.current, { includeVideos })
        .then((result) => setEstimate(result.bytes))
        .catch(() => setEstimate(null));
    }, 400);
    return () => window.clearTimeout(handle);
  }, [album, includeVideos]);

  async function ingestFiles(fileList: FileList | File[], demo = false) {
    const files = Array.from(fileList);
    if (!files.length) return;
    setBusy(true);
    setError("");
    const imported: MediaItem[] = [];
    const problems: string[] = [];

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      setStatus(`Reading ${index + 1} of ${files.length}: ${file.name}`);
      if (!classifyFile(file)) {
        problems.push(`${file.name} is not a supported photo or video.`);
        continue;
      }
      try {
        const result = await importMediaFile(file);
        blobsRef.current.set(result.item.id, result.blob);
        if (result.posterBlob) postersRef.current.set(result.item.id, result.posterBlob);
        imported.push(result.item);
      } catch (err) {
        problems.push(err instanceof Error ? err.message : `Could not read ${file.name}`);
      }
    }

    if (demo) {
      const video = imported.find((item) => item.kind === "video" && item.lat == null);
      if (video) {
        video.lat = 35.0169;
        video.lon = 135.6719;
        video.gpsSource = "demo";
        video.takenAt = "2025-04-12T17:28:00.000Z";
      }
    }

    const media = demo ? imported : [...albumRef.current.media, ...imported];
    const title = demo ? "Kyoto Spring Walk" : albumRef.current.title === "Untitled album" && imported.length
      ? "Photo album"
      : albumRef.current.title;
    const subtitle = demo
      ? "A day from Fushimi Inari to the Arashiyama bamboo grove"
      : albumRef.current.subtitle;
    const next = rebuild(media, demo ? [] : albumRef.current.stops, title, subtitle);
    if (demo) {
      const withNotes = {
        ...next,
        stops: next.stops.map((stop, index) => ({
          ...stop,
          notes: DEMO_NOTES[index] ?? stop.notes,
        })),
      };
      setAlbum(withNotes);
      persistSoon(withNotes);
    }
    setBusy(false);
    setStatus(imported.length ? `Added ${imported.length} item${imported.length === 1 ? "" : "s"}.` : "");
    if (problems.length) setError(problems.join(" "));
  }

  async function loadDemo() {
    setBusy(true);
    setError("");
    setStatus("Loading the Kyoto demo trip…");
    try {
      await clearCurrent(false);
      const manifest = (await fetch("/demo/manifest.json").then((res) => res.json())) as {
        files: string[];
      };
      const files: File[] = [];
      for (const name of manifest.files) {
        const type = name.endsWith(".mp4") ? "video/mp4" : "image/jpeg";
        files.push(await fileFromUrl(`/demo/${name}`, name, type));
      }
      await ingestFiles(files, true);
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : "Could not load the demo trip.");
    }
  }

  async function clearCurrent(resetMessage = true) {
    for (const item of albumRef.current.media) {
      URL.revokeObjectURL(item.previewUrl);
      if (item.posterUrl) URL.revokeObjectURL(item.posterUrl);
    }
    blobsRef.current.clear();
    postersRef.current.clear();
    setAlbum(EMPTY);
    setActiveStopId(null);
    setPlacingId(null);
    setEstimate(null);
    await clearAlbum().catch(() => undefined);
    if (resetMessage) {
      setStatus("");
      setError("");
    }
  }

  function assignLocation(lat: number, lon: number) {
    if (!placingId) return;
    const media = albumRef.current.media.map((item) =>
      item.id === placingId ? { ...item, lat, lon, gpsSource: "user" as const } : item,
    );
    setPlacingId(null);
    rebuild(media, albumRef.current.stops);
    setStatus("Location saved.");
  }

  async function runSearch() {
    const query = search.trim();
    if (query.length < 2) return;
    setStatus("Searching places…");
    try {
      const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
      const data = (await response.json()) as { results?: SearchHit[] };
      setHits(data.results ?? []);
      setStatus(data.results?.length ? "" : "No places found.");
    } catch {
      setError("Place search is unavailable right now.");
    }
  }

  function updateStop(stopId: string, patch: Partial<Stop>) {
    applyAlbum((current) => ({
      ...current,
      stops: current.stops.map((stop) => (stop.id === stopId ? { ...stop, ...patch } : stop)),
    }));
  }

  function updateHighlight(stopId: string, index: number, patch: Partial<Highlight>) {
    applyAlbum((current) => ({
      ...current,
      stops: current.stops.map((stop) => {
        if (stop.id !== stopId) return stop;
        const highlights = [...(stop.highlights.length ? stop.highlights : emptyHighlights())];
        highlights[index] = { ...highlights[index], ...patch };
        return { ...stop, highlights, highlightsLocked: true };
      }),
    }));
  }

  async function exportAlbum() {
    if (!album.stops.length) {
      setError("Add at least one located photo before exporting.");
      return;
    }
    setExporting(true);
    setError("");
    try {
      const failed = albumRef.current.stops.filter((stop) => stop.factsStatus === "error");
      if (failed.length) await enrichStops(failed);
      const waitingSince = Date.now();
      while (
        albumRef.current.stops.some(
          (stop) => stop.factsStatus === "idle" || stop.factsStatus === "loading",
        ) &&
        Date.now() - waitingSince < 60000
      ) {
        setStatus("Waiting for place notes…");
        await new Promise((resolve) => window.setTimeout(resolve, 250));
      }
      const result = await buildStandaloneHtml(
        albumRef.current,
        blobsRef.current,
        postersRef.current,
        { includeVideos },
        (label, done, total) => setStatus(`${label} (${done}/${total})`),
      );
      downloadHtml(result.html, result.filename);
      setEstimate(result.bytes);
      setStatus(`Downloaded ${result.filename} · ${formatBytes(result.bytes)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  }

  const lightboxItem = lightbox
    ? album.media.find((item) => item.id === lightbox.ids[lightbox.index])
    : null;

  if (!ready) {
    return <div className="boot">Opening Trailbook…</div>;
  }

  return (
    <div
      className={`app${dragOver ? " is-drag" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        void ingestFiles(event.dataTransfer.files);
      }}
    >
      <header className="topbar">
        <div>
          <div className="brand-row">
            <p className="eyebrow">Trailbook</p>
            <span className="stamp">Travel journal</span>
          </div>
          <input
            className="title-input"
            value={album.title}
            aria-label="Album title"
            onChange={(event) =>
              applyAlbum((current) => ({ ...current, title: event.target.value }))
            }
          />
          <textarea
            className="subtitle-input"
            value={album.subtitle}
            placeholder="A short line about the trip"
            aria-label="Album subtitle"
            rows={2}
            onChange={(event) =>
              applyAlbum((current) => ({ ...current, subtitle: event.target.value }))
            }
          />
        </div>
        <div className="top-actions">
          <button type="button" className="ghost" onClick={() => fileInputRef.current?.click()}>
            Add photos
          </button>
          <button type="button" className="ghost" onClick={() => void loadDemo()} disabled={busy}>
            Load Demo Trip
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => void exportAlbum()}
            disabled={exporting || !album.stops.length}
          >
            Export Shareable HTML
          </button>
        </div>
      </header>

      <input
        ref={fileInputRef}
        type="file"
        hidden
        multiple
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,video/mp4,video/webm,video/quicktime,.mp4,.mov,.webm"
        onChange={(event) => {
          if (event.target.files) void ingestFiles(event.target.files);
          event.target.value = "";
        }}
      />

      {!album.media.length ? (
        <section className="empty">
          <div className="dropcard">
            <div className="brand-row">
              <p className="eyebrow">Photo album from the places you walked</p>
              <span className="stamp">Postcard</span>
            </div>
            <h1>Drop a trip onto the map.</h1>
            <p>
              Add geotagged photos and short clips. Trailbook reads the location and time,
              gathers nearby shots into stops, and writes a page you can send.
            </p>
            <div className="empty-actions">
              <button type="button" className="primary" onClick={() => fileInputRef.current?.click()}>
                Choose photos
              </button>
              <button type="button" className="ghost" onClick={() => void loadDemo()} disabled={busy}>
                Load Demo Trip
              </button>
            </div>
            <p className="hint">JPEG, PNG, WebP, HEIC if this browser can convert it, plus short MP4 or WebM clips.</p>
          </div>
        </section>
      ) : (
        <div className="workspace">
          <section className="map-pane">
            <AlbumMap
              stops={album.stops}
              activeStopId={activeStop?.id ?? null}
              placing={Boolean(placingId)}
              onSelectStop={setActiveStopId}
              onMapClick={assignLocation}
            />
            {placingId ? (
              <p className="map-banner">Tap the map to place this photo, or search for a place.</p>
            ) : null}
          </section>

          <aside className="story-pane">
            <div className="export-meta">
              <label>
                <input
                  type="checkbox"
                  checked={includeVideos}
                  onChange={(event) => setIncludeVideos(event.target.checked)}
                />
                Embed short videos
              </label>
              <span>
                {estimate != null ? `Estimated export ${formatBytes(estimate)}` : "Estimating export size…"}
              </span>
            </div>

            {unplaced.length ? (
              <section className="unplaced">
                <h2>Needs a place</h2>
                <p>These shots have no GPS. Choose one, then tap the map or search.</p>
                <div className="unplaced-list">
                  {unplaced.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={placingId === item.id ? "chip active" : "chip"}
                      onClick={() => setPlacingId(item.id)}
                    >
                      {item.name}
                    </button>
                  ))}
                </div>
                <div className="search-row">
                  <input
                    value={search}
                    placeholder="Search a place name"
                    onChange={(event) => setSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void runSearch();
                    }}
                  />
                  <button type="button" className="ghost" onClick={() => void runSearch()}>
                    Search
                  </button>
                </div>
                {hits.length ? (
                  <ul className="hits">
                    {hits.map((hit) => (
                      <li key={`${hit.lat}-${hit.lon}-${hit.label}`}>
                        <button
                          type="button"
                          onClick={() => {
                            const target = placingId ?? unplaced[0]?.id;
                            if (!target) return;
                            const media = albumRef.current.media.map((item) =>
                              item.id === target
                                ? { ...item, lat: hit.lat, lon: hit.lon, gpsSource: "user" as const }
                                : item,
                            );
                            setPlacingId(null);
                            setHits([]);
                            const next = rebuild(media, albumRef.current.stops);
                            const placeName = hit.label.split(",")[0]?.trim();
                            if (!placeName) return;
                            const named = {
                              ...next,
                              stops: next.stops.map((stop) =>
                                stop.mediaIds.includes(target)
                                  ? { ...stop, name: placeName, placeLabel: hit.label, nameLocked: true }
                                  : stop,
                              ),
                            };
                            setAlbum(named);
                            persistSoon(named);
                          }}
                        >
                          {hit.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ) : null}

            <nav className="timeline" aria-label="Trip stops">
              {album.stops.map((stop, index) => (
                <button
                  key={stop.id}
                  type="button"
                  className={stop.id === activeStop?.id ? "stop-chip active" : "stop-chip"}
                  onClick={() => setActiveStopId(stop.id)}
                >
                  <span>{index + 1}</span>
                  {stop.name}
                </button>
              ))}
            </nav>

            {activeStop ? (
              <article className="stop-card">
                <p className="eyebrow">
                  Stop {album.stops.findIndex((stop) => stop.id === activeStop.id) + 1} ·{" "}
                  {stopTimeRange(activeStop, album.media)}
                </p>
                <label className="field">
                  Stop name
                  <input
                    value={activeStop.name}
                    onChange={(event) =>
                      updateStop(activeStop.id, { name: event.target.value, nameLocked: true })
                    }
                  />
                </label>
                <p className="place-label">{activeStop.placeLabel || "Looking up this place…"}</p>
                <label className="field">
                  What happened
                  <textarea
                    rows={3}
                    value={activeStop.notes}
                    placeholder="A sentence about this stop"
                    onChange={(event) => updateStop(activeStop.id, { notes: event.target.value })}
                  />
                </label>

                <div className="facts">
                  <h3>Location highlights</h3>
                  {activeStop.factsStatus === "loading" ? <p>Gathering a couple of notes…</p> : null}
                  {activeStop.factsStatus === "empty" ? (
                    <p>No nearby write-up turned up. You can add your own.</p>
                  ) : null}
                  {activeStop.factsStatus === "error" ? (
                    <p>
                      Place notes could not be loaded.{" "}
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          updateStop(activeStop.id, { factsStatus: "idle" });
                          void enrichStops([{ ...activeStop, factsStatus: "idle" }]);
                        }}
                      >
                        Try again
                      </button>
                    </p>
                  ) : null}
                  {[0, 1].map((index) => {
                    const fact = activeStop.highlights[index] ?? { title: "", text: "" };
                    return (
                      <div className={`fact-edit tone-${index}`} key={index}>
                        <input
                          value={fact.title}
                          placeholder={`Highlight ${index + 1} title`}
                          onChange={(event) =>
                            updateHighlight(activeStop.id, index, { title: event.target.value })
                          }
                        />
                        <textarea
                          rows={3}
                          value={fact.text}
                          placeholder="A short interesting fact"
                          onChange={(event) =>
                            updateHighlight(activeStop.id, index, { text: event.target.value })
                          }
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="gallery">
                  {activeMedia.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      className="shot"
                      onClick={() =>
                        setLightbox({ ids: activeMedia.map((media) => media.id), index })
                      }
                    >
                      {item.kind === "video" ? (
                        <video
                          src={item.previewUrl}
                          poster={item.posterUrl}
                          muted
                          playsInline
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.previewUrl} alt={item.name} />
                      )}
                      <span>{formatWhen(item.takenAt)}</span>
                    </button>
                  ))}
                </div>
              </article>
            ) : (
              <p className="hint">Place the remaining photos to draw the route.</p>
            )}

            <button type="button" className="text-button" onClick={() => void clearCurrent()}>
              Start a new album
            </button>
          </aside>
        </div>
      )}

      {(status || error || busy) && (
        <div className="toast" role="status">
          {error || status || "Working…"}
        </div>
      )}

      {lightbox && lightboxItem ? (
        <div className="lightbox" role="dialog" aria-modal="true">
          <button type="button" className="close" onClick={() => setLightbox(null)}>
            Close
          </button>
          <button
            type="button"
            className="nav"
            onClick={() =>
              setLightbox((current) =>
                current
                  ? {
                      ...current,
                      index: (current.index - 1 + current.ids.length) % current.ids.length,
                    }
                  : current,
              )
            }
          >
            ‹
          </button>
          <div className="lightbox-stage">
            {lightboxItem.kind === "video" ? (
              <video src={lightboxItem.previewUrl} poster={lightboxItem.posterUrl} controls playsInline />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={lightboxItem.previewUrl} alt={lightboxItem.name} />
            )}
          </div>
          <button
            type="button"
            className="nav"
            onClick={() =>
              setLightbox((current) =>
                current
                  ? { ...current, index: (current.index + 1) % current.ids.length }
                  : current,
              )
            }
          >
            ›
          </button>
        </div>
      ) : null}
    </div>
  );
}
