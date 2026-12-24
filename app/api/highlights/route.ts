import { NextRequest, NextResponse } from "next/server";
import {
  allowRequest,
  clientKey,
  clipFact,
  parseCoord,
  readCache,
  wikiJson,
  writeCache,
} from "@/lib/server/geoProxy";

type Highlight = { title: string; text: string; dist?: number };

type GeoHit = { title: string; dist: number };

function isWeakTitle(title: string): boolean {
  return /\b(station|university|faculty|college|high school|elementary|junction|interchange)\b/i.test(
    title,
  );
}

async function geosearch(lat: number, lon: number, radius: number): Promise<GeoHit[]> {
  const url =
    "https://en.wikipedia.org/w/api.php?action=query&list=geosearch" +
    `&gscoord=${lat}|${lon}&gsradius=${radius}&gslimit=12&format=json`;
  const data = (await wikiJson(url)) as {
    query?: { geosearch?: Array<{ title: string; dist: number }> };
  };
  return (data.query?.geosearch ?? []).map((hit) => ({
    title: hit.title,
    dist: hit.dist,
  }));
}

async function summary(title: string, dist?: number): Promise<Highlight | null> {
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
  const data = (await wikiJson(url)) as {
    type?: string;
    title?: string;
    extract?: string;
  };
  if (data.type && data.type !== "standard") return null;
  const extract = data.extract?.trim() ?? "";
  if (extract.length < 60) return null;
  return {
    title: data.title || title,
    text: clipFact(extract),
    dist,
  };
}

async function collect(lat: number, lon: number): Promise<Highlight[]> {
  const radii = [1200, 4000];
  const seen = new Set<string>();
  const preferred: Highlight[] = [];
  const fallback: Highlight[] = [];

  for (const radius of radii) {
    const hits = await geosearch(lat, lon, radius);
    for (const hit of hits) {
      if (seen.has(hit.title)) continue;
      seen.add(hit.title);
      try {
        const fact = await summary(hit.title, hit.dist);
        if (!fact) continue;
        if (isWeakTitle(hit.title)) fallback.push(fact);
        else preferred.push(fact);
      } catch {
        // Skip a single page and keep looking.
      }
      if (preferred.length >= 2) return preferred.slice(0, 2);
    }
    if (preferred.length + fallback.length >= 2) break;
  }

  return [...preferred, ...fallback].slice(0, 2);
}

export async function GET(request: NextRequest) {
  if (!allowRequest(clientKey(request))) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const coords = parseCoord(
    request.nextUrl.searchParams.get("lat"),
    request.nextUrl.searchParams.get("lon"),
  );
  if (!coords) {
    return NextResponse.json({ error: "Valid lat and lon are required" }, { status: 400 });
  }

  const cacheKey = `highlights:${coords.lat.toFixed(4)}:${coords.lon.toFixed(4)}`;
  const cached = readCache<{ highlights: Highlight[] }>(cacheKey);
  if (cached) return NextResponse.json(cached);

  try {
    const highlights = await collect(coords.lat, coords.lon);
    const payload = { highlights };
    if (highlights.length) writeCache(cacheKey, payload, highlights.length >= 2 ? undefined : 1000 * 60 * 10);
    return NextResponse.json(payload);
  } catch {
    return NextResponse.json({ highlights: [], error: "Highlights unavailable" }, { status: 502 });
  }
}
