"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clusterStops, stopTimeRange, unplacedMedia } from "@/lib/cluster";
import { formatBytes, formatWhen } from "@/lib/geo";
import {
  copyFor,
  isDefaultStopName,
  isUntitledTitle,
  LANGUAGE_LABELS,
  LANGUAGES,
  localeFor,
  parseLanguage,
  translatedDemoNote,
  translatedSubtitle,
  translatedTitle,
} from "@/lib/i18n";
import {
  buildStandaloneHtml,
  downloadHtml,
  estimateExport,
  mediaForStop,
} from "@/lib/exportHtml";
import {
  fileFromUrl,
  importMediaFile,
  MAX_ALBUM_ITEMS,
  mediaKind,
  revokeMediaUrls,
} from "@/lib/media";
import { clearAlbum, loadAlbum, saveAlbumBlobs, saveAlbumMeta } from "@/lib/persist";
import type { AlbumLanguage, AlbumState, Highlight, MediaItem, Stop } from "@/lib/types";

function MapFallback() {
  const language = typeof document === "undefined" ? "en" : parseLanguage(document.documentElement.lang);
  return <div className="map-fallback">{copyFor(language).openingMap}</div>;
}

const AlbumMap = dynamic(() => import("./AlbumMap"), {
  ssr: false,
  loading: () => <MapFallback />,
});

function emptyAlbum(language: AlbumLanguage = "en"): AlbumState {
  return {
    title: copyFor(language).untitled,
    subtitle: "",
    language,
    media: [],
    stops: [],
  };
}

const EMPTY: AlbumState = emptyAlbum("en");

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

type SearchHit = { label: string; lat: number; lon: number };

function LanguagePicker({
  language,
  onChange,
}: {
  language: AlbumLanguage;
  onChange: (language: AlbumLanguage) => void;
}) {
  const copy = copyFor(language);
  return (
    <label className="language-picker">
      <span>{copy.language}</span>
      <select
        value={language}
        aria-label={copy.language}
        onChange={(event) => onChange(parseLanguage(event.target.value))}
      >
        {LANGUAGES.map((option) => (
          <option key={option} value={option}>
            {LANGUAGE_LABELS[option]}
          </option>
        ))}
      </select>
    </label>
  );
}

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
  const thumbsRef = useRef(new Map<string, Blob>());
  const postersRef = useRef(new Map<string, Blob>());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const enrichingRef = useRef(new Set<string>());
  const lookupCacheRef = useRef(
    new Map<
      string,
      {
        place: { name?: string; label?: string };
        highlights: Highlight[];
        placeOk: boolean;
        factsOk: boolean;
      }
    >(),
  );
  const albumRef = useRef(album);
  const persistTimer = useRef<number | null>(null);
  const enrichGen = useRef(0);
  albumRef.current = album;
  const copy = copyFor(album.language);
  const locale = localeFor(album.language);
  const [galleryLimit, setGalleryLimit] = useState(36);
  const [unplacedLimit, setUnplacedLimit] = useState(40);

  const unplaced = useMemo(() => unplacedMedia(album.media), [album.media]);
  const activeStop = album.stops.find((stop) => stop.id === activeStopId) ?? album.stops[0] ?? null;
  const activeMedia = activeStop ? mediaForStop(activeStop.mediaIds, album.media) : [];

  const persistSoon = useCallback((next: AlbumState) => {
    if (persistTimer.current) window.clearTimeout(persistTimer.current);
    persistTimer.current = window.setTimeout(() => {
      void saveAlbumMeta(next).catch(() => {
        // Persistence is best-effort; the album still works in this session.
      });
    }, 280);
  }, []);

  const persistBlobs = useCallback((media: MediaItem[]) => {
    void saveAlbumBlobs(media, blobsRef.current, thumbsRef.current, postersRef.current).catch(
      () => undefined,
    );
  }, []);

  const applyAlbum = useCallback(
    (updater: (current: AlbumState) => AlbumState) => {
      setAlbum((current) => {
        const next = updater(current);
        albumRef.current = next;
        persistSoon(next);
        return next;
      });
    },
    [persistSoon],
  );

  const commitAlbum = useCallback((next: AlbumState) => {
    albumRef.current = next;
    setAlbum(next);
  }, []);

  const enrichStops = useCallback(async (stops: Stop[]) => {
    const language = albumRef.current.language;
    const generation = enrichGen.current;
    const pending = stops.filter((stop) => {
      if (stop.factsStatus === "ready" || stop.factsStatus === "empty") return false;
      if (enrichingRef.current.has(stop.id)) return false;
      enrichingRef.current.add(stop.id);
      return true;
    });

    async function enrichOne(stop: Stop) {
      try {
      if (generation !== enrichGen.current || albumRef.current.language !== language) return;
      setAlbum((current) => {
        const next = {
          ...current,
          stops: current.stops.map((item) =>
            item.id === stop.id ? { ...item, factsStatus: "loading" as const } : item,
          ),
        };
        albumRef.current = next;
        return next;
      });

      const cacheKey = `${language}:${stop.lat.toFixed(4)}:${stop.lon.toFixed(4)}`;
      const cached = lookupCacheRef.current.get(cacheKey);
      const placeResult = cached
        ? { ok: cached.placeOk, value: cached.place }
        : await fetchJsonRetry<{ name?: string; label?: string }>(
            `/api/reverse?lat=${stop.lat}&lon=${stop.lon}&lang=${language}`,
          ).then(
            (value) => ({ ok: true as const, value }),
            () => ({ ok: false as const, value: { name: "", label: "" } }),
          );
      const factsResult = cached
        ? { ok: cached.factsOk, value: { highlights: cached.highlights } }
        : await fetchJsonRetry<{ highlights?: Highlight[] }>(
            `/api/highlights?lat=${stop.lat}&lon=${stop.lon}&lang=${language}`,
          ).then(
            (value) => ({ ok: true as const, value }),
            () => ({ ok: false as const, value: { highlights: [] as Highlight[] } }),
          );
      if (generation !== enrichGen.current || albumRef.current.language !== language) {
        return;
      }
      if (!cached) {
        lookupCacheRef.current.set(cacheKey, {
          place: placeResult.value,
          highlights: factsResult.value.highlights ?? [],
          placeOk: placeResult.ok,
          factsOk: factsResult.ok,
        });
      }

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
        albumRef.current = next;
        persistSoon(next);
        return next;
      });
      } finally {
        if (generation === enrichGen.current) enrichingRef.current.delete(stop.id);
      }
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
      const stops = clusterStops(media, previous).map((stop, index) =>
        stop.nameLocked || !isDefaultStopName(stop.name)
          ? stop
          : { ...stop, name: copyFor(albumRef.current.language).defaultStop(index + 1) },
      );
      const next: AlbumState = {
        title: title ?? albumRef.current.title,
        subtitle: subtitle ?? albumRef.current.subtitle,
        language: albumRef.current.language,
        media,
        stops,
      };
      commitAlbum(next);
      persistSoon(next);
      setActiveStopId((current) => stops.find((stop) => stop.id === current)?.id ?? stops[0]?.id ?? null);
      void enrichStops(stops);
      return next;
    },
    [commitAlbum, enrichStops, persistSoon],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const stored = await loadAlbum();
        if (cancelled || !stored) {
          const language = parseLanguage(navigator.language.slice(0, 2));
          commitAlbum(emptyAlbum(language));
          document.documentElement.lang = language;
          setReady(true);
          return;
        }
        blobsRef.current = stored.blobs;
        thumbsRef.current = stored.thumbs;
        postersRef.current = stored.posters;
        commitAlbum(stored.album);
        document.documentElement.lang = stored.album.language;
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
  }, [commitAlbum, enrichStops]);

  useEffect(() => {
    setGalleryLimit(36);
  }, [activeStop?.id]);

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
    const incoming = Array.from(fileList);
    if (!incoming.length) return;
    const room = demo ? MAX_ALBUM_ITEMS : Math.max(0, MAX_ALBUM_ITEMS - albumRef.current.media.length);
    const files = incoming.slice(0, room);
    const skipped = incoming.length - files.length;
    const copyNow = copyFor(albumRef.current.language);
    if (!files.length) {
      setError(copyNow.albumFull);
      return;
    }
    setBusy(true);
    setError("");
    const imported: MediaItem[] = [];
    const problems: string[] = [];
    const baseMedia = demo ? [] : albumRef.current.media;

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      setStatus(copyNow.reading(index + 1, files.length, file.name));
      if (!(await mediaKind(file))) {
        problems.push(copyNow.unsupported(file.name));
        continue;
      }
      try {
        const result = await importMediaFile(
          file,
          baseMedia.length + imported.length + 1,
          albumRef.current.language,
        );
        blobsRef.current.set(result.item.id, result.blob);
        if (result.thumbBlob) thumbsRef.current.set(result.item.id, result.thumbBlob);
        if (result.posterBlob) postersRef.current.set(result.item.id, result.posterBlob);
        imported.push(result.item);
      } catch (err) {
        problems.push(err instanceof Error ? err.message : copyNow.readFailed(file.name));
      }
      if (index % 12 === 11) {
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
    }
    if (skipped) {
      problems.push(copyNow.skipped(skipped));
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
    const title = demo
      ? copyNow.demoTitle
      : isUntitledTitle(albumRef.current.title) && imported.length
        ? copyNow.photoAlbum
        : albumRef.current.title;
    const subtitle = demo ? copyNow.demoSubtitle : albumRef.current.subtitle;
    const next = rebuild(media, demo ? [] : albumRef.current.stops, title, subtitle);
    const saved = demo
      ? {
          ...next,
          stops: next.stops.map((stop, index) => ({
            ...stop,
            notes: copyNow.demoNotes[index] ?? stop.notes,
          })),
        }
      : next;
    if (demo) commitAlbum(saved);
    persistBlobs(saved.media);
    persistSoon(saved);
    setBusy(false);
    setStatus(imported.length ? copyNow.added(imported.length) : "");
    if (problems.length === 1) setError(problems[0]);
    else if (problems.length) {
      setError(copyNow.filesFailed(problems.length, problems.slice(0, 3).join(" ")));
    }
  }

  async function loadDemo() {
    setBusy(true);
    setError("");
    setStatus(copyFor(albumRef.current.language).loadingDemo);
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
      setError(err instanceof Error ? err.message : copyFor(albumRef.current.language).demoFailed);
    }
  }

  async function clearCurrent(resetMessage = true) {
    if (persistTimer.current) window.clearTimeout(persistTimer.current);
    for (const item of albumRef.current.media) revokeMediaUrls(item);
    blobsRef.current.clear();
    thumbsRef.current.clear();
    postersRef.current.clear();
    lookupCacheRef.current.clear();
    commitAlbum(emptyAlbum(albumRef.current.language));
    setActiveStopId(null);
    setPlacingId(null);
    setEstimate(null);
    setHits([]);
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
    setStatus(copyFor(albumRef.current.language).locationSaved);
  }

  async function runSearch() {
    const query = search.trim();
    if (query.length < 2) return;
    const copyNow = copyFor(albumRef.current.language);
    setStatus(copyNow.searching);
    try {
      const response = await fetch(
        `/api/search?q=${encodeURIComponent(query)}&lang=${albumRef.current.language}`,
      );
      const data = (await response.json()) as { results?: SearchHit[] };
      setHits(data.results ?? []);
      setStatus(data.results?.length ? "" : copyNow.noPlaces);
    } catch {
      setError(copyNow.searchUnavailable);
    }
  }

  function changeLanguage(language: AlbumLanguage) {
    if (language === albumRef.current.language) return;
    enrichGen.current += 1;
    enrichingRef.current.clear();
    lookupCacheRef.current.clear();
    const nextCopy = copyFor(language);
    const current = albumRef.current;
    const next: AlbumState = {
      ...current,
      language,
      title: translatedTitle(current.title, language),
      subtitle: translatedSubtitle(current.subtitle, language),
      stops: current.stops.map((stop, index) => {
        const refreshName = !stop.nameLocked;
        const refreshFacts = !stop.highlightsLocked;
        return {
          ...stop,
          name: refreshName ? nextCopy.defaultStop(index + 1) : stop.name,
          placeLabel: refreshName ? "" : stop.placeLabel,
          highlights: refreshFacts ? emptyHighlights() : stop.highlights,
          notes: translatedDemoNote(stop.notes, language),
          factsStatus: refreshName || refreshFacts ? "idle" : stop.factsStatus,
        };
      }),
    };
    document.documentElement.lang = language;
    setHits([]);
    commitAlbum(next);
    persistSoon(next);
    if (next.stops.length) {
      void enrichStops(next.stops).then(() => {
        const unfinished = albumRef.current.stops.filter(
          (stop) => stop.factsStatus === "idle" || stop.factsStatus === "loading",
        );
        if (unfinished.length && albumRef.current.language === language) {
          void enrichStops(unfinished.map((stop) => ({ ...stop, factsStatus: "idle" })));
        }
      });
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
      setError(copyFor(albumRef.current.language).exportNeedsPlace);
      return;
    }
    setExporting(true);
    setError("");
    try {
      const failed = albumRef.current.stops.filter((stop) => stop.factsStatus === "error");
      if (failed.length) await enrichStops(failed);
      const waitingSince = Date.now();
      const waitMs = Math.min(180000, 30000 + albumRef.current.stops.length * 800);
      while (
        albumRef.current.stops.some(
          (stop) => stop.factsStatus === "idle" || stop.factsStatus === "loading",
        ) &&
        Date.now() - waitingSince < waitMs
      ) {
        const remaining = albumRef.current.stops.filter(
          (stop) => stop.factsStatus === "idle" || stop.factsStatus === "loading",
        ).length;
        setStatus(copyFor(albumRef.current.language).waitingNotes(remaining));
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
      setStatus(copyFor(albumRef.current.language).downloaded(result.filename, formatBytes(result.bytes)));
    } catch (err) {
      setError(err instanceof Error ? err.message : copyFor(albumRef.current.language).exportFailed);
    } finally {
      setExporting(false);
    }
  }

  const lightboxItem = lightbox
    ? album.media.find((item) => item.id === lightbox.ids[lightbox.index])
    : null;

  if (!ready) {
    return <div className="boot">{copy.opening}</div>;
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
            <span className="stamp">{copy.travelJournal}</span>
          </div>
          <input
            className="title-input"
            value={album.title}
            aria-label={copy.albumTitle}
            onChange={(event) =>
              applyAlbum((current) => ({ ...current, title: event.target.value }))
            }
          />
          <textarea
            className="subtitle-input"
            value={album.subtitle}
            placeholder={copy.subtitlePlaceholder}
            aria-label={copy.albumSubtitle}
            rows={2}
            onChange={(event) =>
              applyAlbum((current) => ({ ...current, subtitle: event.target.value }))
            }
          />
        </div>
        <div className="top-actions">
          <LanguagePicker language={album.language} onChange={changeLanguage} />
          <button type="button" className="ghost" onClick={() => fileInputRef.current?.click()}>
            {copy.addPhotos}
          </button>
          <button type="button" className="ghost" onClick={() => void loadDemo()} disabled={busy}>
            {copy.loadDemo}
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => void exportAlbum()}
            disabled={exporting || !album.stops.length}
          >
            {copy.exportHtml}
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
              <p className="eyebrow">{copy.emptyEyebrow}</p>
              <span className="stamp">{copy.postcard}</span>
            </div>
            <h1>{copy.emptyTitle}</h1>
            <p>{copy.emptyBody}</p>
            <div className="empty-actions">
              <LanguagePicker language={album.language} onChange={changeLanguage} />
              <button type="button" className="primary" onClick={() => fileInputRef.current?.click()}>
                {copy.choosePhotos}
              </button>
              <button type="button" className="ghost" onClick={() => void loadDemo()} disabled={busy}>
                {copy.loadDemo}
              </button>
            </div>
            <p className="hint">{copy.emptyHint}</p>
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
              <p className="map-banner">{copy.mapBanner}</p>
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
                {copy.embedVideos}
              </label>
              <span>
                {copy.items(album.media.length)}
                {album.stops.length ? ` · ${copy.stops(album.stops.length)}` : ""}
                {estimate != null ? ` · ${copy.aboutSize(formatBytes(estimate))}` : ""}
              </span>
            </div>

            {unplaced.length ? (
              <section className="unplaced">
                <h2>{copy.needsPlace}</h2>
                <p>{copy.needsPlaceBody}</p>
                <div className="unplaced-list">
                  {unplaced.slice(0, unplacedLimit).map((item) => (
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
                {unplaced.length > unplacedLimit ? (
                  <button type="button" className="text-button" onClick={() => setUnplacedLimit((count) => count + 40)}>
                    {copy.showMoreUnplaced(unplaced.length - unplacedLimit)}
                  </button>
                ) : null}
                <div className="search-row">
                  <input
                    value={search}
                    placeholder={copy.searchPlace}
                    onChange={(event) => setSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void runSearch();
                    }}
                  />
                  <button type="button" className="ghost" onClick={() => void runSearch()}>
                    {copy.search}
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
                            commitAlbum(named);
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

            <nav className="timeline" aria-label={copy.tripStops}>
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
                  {copy.stop} {album.stops.findIndex((stop) => stop.id === activeStop.id) + 1} ·{" "}
                  {stopTimeRange(activeStop, album.media, locale, copy.timeUnknown)}
                </p>
                <label className="field">
                  {copy.stopName}
                  <input
                    value={activeStop.name}
                    onChange={(event) =>
                      updateStop(activeStop.id, { name: event.target.value, nameLocked: true })
                    }
                  />
                </label>
                <p className="place-label">{activeStop.placeLabel || copy.lookingUp}</p>
                <label className="field">
                  {copy.whatHappened}
                  <textarea
                    rows={3}
                    value={activeStop.notes}
                    placeholder={copy.notesPlaceholder}
                    onChange={(event) => updateStop(activeStop.id, { notes: event.target.value })}
                  />
                </label>

                <div className="facts">
                  <h3>{copy.highlights}</h3>
                  {activeStop.factsStatus === "loading" ? <p>{copy.gathering}</p> : null}
                  {activeStop.factsStatus === "empty" ? (
                    <p>{copy.noWriteup}</p>
                  ) : null}
                  {activeStop.factsStatus === "error" ? (
                    <p>
                      {copy.notesFailed}{" "}
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          updateStop(activeStop.id, { factsStatus: "idle" });
                          void enrichStops([{ ...activeStop, factsStatus: "idle" }]);
                        }}
                      >
                        {copy.tryAgain}
                      </button>
                    </p>
                  ) : null}
                  {[0, 1].map((index) => {
                    const fact = activeStop.highlights[index] ?? { title: "", text: "" };
                    return (
                      <div className={`fact-edit tone-${index}`} key={index}>
                        <input
                          value={fact.title}
                          placeholder={copy.highlightTitle(index + 1)}
                          onChange={(event) =>
                            updateHighlight(activeStop.id, index, { title: event.target.value })
                          }
                        />
                        <textarea
                          rows={3}
                          value={fact.text}
                          placeholder={copy.highlightFact}
                          onChange={(event) =>
                            updateHighlight(activeStop.id, index, { text: event.target.value })
                          }
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="gallery">
                  {activeMedia.slice(0, galleryLimit).map((item, index) => (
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
                          src={item.displayUrl || item.previewUrl}
                          poster={item.posterUrl}
                          muted
                          playsInline
                          preload="none"
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.previewUrl} alt={item.name} loading="lazy" decoding="async" />
                      )}
                      <span>{formatWhen(item.takenAt, locale, copy.timeUnknown)}</span>
                    </button>
                  ))}
                </div>
                {activeMedia.length > galleryLimit ? (
                  <button type="button" className="text-button" onClick={() => setGalleryLimit((count) => count + 36)}>
                    {copy.showMorePhotos(activeMedia.length - galleryLimit)}
                  </button>
                ) : null}
              </article>
            ) : (
              <p className="hint">{copy.placeRemaining}</p>
            )}

            <button type="button" className="text-button" onClick={() => void clearCurrent()}>
              {copy.newAlbum}
            </button>
          </aside>
        </div>
      )}

      {(status || error || busy) && (
        <div className="toast" role="status">
          {error || status || copy.working}
        </div>
      )}

      {lightbox && lightboxItem ? (
        <div className="lightbox" role="dialog" aria-modal="true">
          <button type="button" className="close" onClick={() => setLightbox(null)}>
            {copy.close}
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
              <video src={lightboxItem.displayUrl || lightboxItem.previewUrl} poster={lightboxItem.posterUrl} controls playsInline />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={lightboxItem.displayUrl || lightboxItem.previewUrl} alt={lightboxItem.name} />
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
