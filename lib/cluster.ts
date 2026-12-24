import { haversineMeters } from "./geo";
import type { MediaItem, Stop } from "./types";

const CLUSTER_METERS = 320;
const REVISIT_GAP_MS = 5 * 60 * 60 * 1000;

function mediaTime(item: MediaItem, index: number): number {
  if (item.takenAt) {
    const time = Date.parse(item.takenAt);
    if (!Number.isNaN(time)) return time;
  }
  return index;
}

function centroid(items: MediaItem[]): { lat: number; lon: number } {
  const lat = items.reduce((sum, item) => sum + (item.lat ?? 0), 0) / items.length;
  const lon = items.reduce((sum, item) => sum + (item.lon ?? 0), 0) / items.length;
  return { lat, lon };
}

function overlapScore(a: string[], b: string[]): number {
  const set = new Set(a);
  return b.filter((id) => set.has(id)).length;
}

export function placedMedia(media: MediaItem[]): MediaItem[] {
  return media.filter((item) => item.lat != null && item.lon != null);
}

export function unplacedMedia(media: MediaItem[]): MediaItem[] {
  return media.filter((item) => item.lat == null || item.lon == null);
}

export function clusterStops(media: MediaItem[], previous: Stop[] = []): Stop[] {
  const located = placedMedia(media)
    .map((item, index) => ({ item, index, time: mediaTime(item, index) }))
    .sort((a, b) => a.time - b.time || a.index - b.index);

  const groups: MediaItem[][] = [];
  for (const entry of located) {
    const current = groups[groups.length - 1];
    if (!current) {
      groups.push([entry.item]);
      continue;
    }
    const center = centroid(current);
    const distance = haversineMeters(center.lat, center.lon, entry.item.lat!, entry.item.lon!);
    const last = current[current.length - 1];
    const gap = Math.abs(entry.time - mediaTime(last, 0));
    const samePlace = distance <= CLUSTER_METERS;
    const revisit = gap > REVISIT_GAP_MS && distance > 80;
    if (samePlace && !revisit) current.push(entry.item);
    else groups.push([entry.item]);
  }

  const used = new Set<string>();
  return groups.map((group, index) => {
    const center = centroid(group);
    const mediaIds = group.map((item) => item.id);
    const match = previous
      .filter((stop) => !used.has(stop.id))
      .map((stop) => ({ stop, score: overlapScore(stop.mediaIds, mediaIds) }))
      .sort((a, b) => b.score - a.score)[0];
    const prior = match && match.score > 0 ? match.stop : null;
    if (prior) used.add(prior.id);

    return {
      id: prior?.id ?? `stop-${index + 1}-${mediaIds[0]}`,
      name: prior?.nameLocked ? prior.name : prior?.name || `Stop ${index + 1}`,
      placeLabel: prior?.placeLabel ?? "",
      lat: center.lat,
      lon: center.lon,
      mediaIds,
      notes: prior?.notes ?? "",
      highlights: prior?.highlights?.length
        ? prior.highlights
        : [
            { title: "", text: "" },
            { title: "", text: "" },
          ],
      factsStatus: prior?.factsStatus ?? "idle",
      nameLocked: prior?.nameLocked ?? false,
      highlightsLocked: prior?.highlightsLocked ?? false,
    };
  });
}

export function stopTimeRange(
  stop: Stop,
  media: MediaItem[],
  locale = "en",
  unknown = "Time unknown",
): string {
  const times = stop.mediaIds
    .map((id) => media.find((item) => item.id === id)?.takenAt)
    .filter((value): value is string => Boolean(value))
    .map((value) => Date.parse(value))
    .filter((value) => !Number.isNaN(value))
    .sort((a, b) => a - b);
  if (!times.length) return unknown;
  const start = new Date(times[0]).toISOString();
  const end = new Date(times[times.length - 1]).toISOString();
  if (times.length === 1 || start === end) {
    return new Intl.DateTimeFormat(locale, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "UTC",
    }).format(new Date(times[0]));
  }
  const fmt = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  });
  return `${fmt.format(new Date(times[0]))} – ${fmt.format(new Date(times[times.length - 1]))}`;
}
