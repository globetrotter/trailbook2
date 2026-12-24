const UA =
  "TrailbookPhotoAlbum/1.0 (interactive photo album; educational demo)";

type CacheEntry = { expires: number; value: unknown };

const cache = new Map<string, CacheEntry>();
const hits = new Map<string, { count: number; reset: number }>();

let nominatimChain: Promise<unknown> = Promise.resolve();
let lastNominatim = 0;

export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || "local";
}

export function allowRequest(key: string, limit = 800): boolean {
  const now = Date.now();
  const current = hits.get(key);
  if (!current || now > current.reset) {
    hits.set(key, { count: 1, reset: now + 60_000 });
    return true;
  }
  if (current.count >= limit) return false;
  current.count += 1;
  return true;
}

export function parseCoord(latRaw: string | null, lonRaw: string | null) {
  const lat = Number(latRaw);
  const lon = Number(lonRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

export function readCache<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expires) {
    cache.delete(key);
    return null;
  }
  return entry.value as T;
}

export function writeCache(key: string, value: unknown, ttlMs = 1000 * 60 * 60 * 12) {
  cache.set(key, { value, expires: Date.now() + ttlMs });
}

async function fetchJson(url: string, language = "en"): Promise<unknown> {
  const response = await fetch(url, {
    headers: {
      "User-Agent": UA,
      Accept: "application/json",
      "Accept-Language": language,
    },
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (response.status === 429) {
    await new Promise((resolve) => setTimeout(resolve, 1600));
    const retry = await fetch(url, {
      headers: {
        "User-Agent": UA,
        Accept: "application/json",
        "Accept-Language": language,
      },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!retry.ok) throw new Error(`Upstream ${retry.status}`);
    return retry.json();
  }
  if (!response.ok) {
    throw new Error(`Upstream ${response.status}`);
  }
  return response.json();
}

function isUpstreamError(data: unknown): boolean {
  return Boolean(data && typeof data === "object" && "error" in data);
}

export function nominatimJson(url: string, language = "en"): Promise<unknown> {
  const run = nominatimChain.then(async () => {
    const wait = Math.max(0, 1100 - (Date.now() - lastNominatim));
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    lastNominatim = Date.now();
    return fetchJson(url, language);
  });
  nominatimChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

let wikiChain: Promise<unknown> = Promise.resolve();
let lastWiki = 0;

export function wikiJson(url: string, language = "en"): Promise<unknown> {
  const run = wikiChain.then(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const wait = Math.max(0, 220 - (Date.now() - lastWiki));
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      lastWiki = Date.now();
      try {
        const data = await fetchJson(url, language);
        if (isUpstreamError(data)) {
          throw new Error("Wikipedia unavailable");
        }
        return data;
      } catch (error) {
        lastError = error;
        await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
      }
    }
    throw lastError instanceof Error ? lastError : new Error("Wikipedia unavailable");
  });
  wikiChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function clipFact(text: string, max = 240): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  if (stop > 90) return cut.slice(0, stop + 1);
  return `${cut.trim()}…`;
}

export function placeNameFromNominatim(data: Record<string, unknown>): string {
  const address = (data.address ?? {}) as Record<string, string>;
  const primary =
    (typeof data.name === "string" && data.name) ||
    address.tourism ||
    address.attraction ||
    address.amenity ||
    address.building ||
    address.suburb ||
    address.neighbourhood ||
    address.quarter ||
    address.road ||
    "";
  const city =
    address.city ||
    address.town ||
    address.village ||
    address.municipality ||
    address.county ||
    "";
  const parts = [primary, city].filter(Boolean);
  const unique = parts.filter((part, index) => parts.indexOf(part) === index);
  if (unique.length) return unique.join(", ");
  if (typeof data.display_name === "string") {
    return data.display_name.split(",").slice(0, 2).join(",").trim();
  }
  return "";
}
