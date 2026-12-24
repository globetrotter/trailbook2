import { NextRequest, NextResponse } from "next/server";
import { parseLanguage } from "@/lib/i18n";
import {
  allowRequest,
  clientKey,
  nominatimJson,
  readCache,
  writeCache,
} from "@/lib/server/geoProxy";

type SearchHit = {
  label: string;
  lat: number;
  lon: number;
};

export async function GET(request: NextRequest) {
  if (!allowRequest(clientKey(request))) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const query = (request.nextUrl.searchParams.get("q") ?? "").trim();
  if (query.length < 2 || query.length > 120) {
    return NextResponse.json({ error: "Search query must be 2–120 characters" }, { status: 400 });
  }

  const language = parseLanguage(request.nextUrl.searchParams.get("lang"));
  const cacheKey = `search:${language}:${query.toLowerCase()}`;
  const cached = readCache<{ results: SearchHit[] }>(cacheKey);
  if (cached) return NextResponse.json(cached);

  try {
    const url =
      `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=${language}&q=` +
      encodeURIComponent(query);
    const data = (await nominatimJson(url, language)) as Array<Record<string, string>>;
    const results = (Array.isArray(data) ? data : [])
      .map((item) => ({
        label: item.display_name ?? "",
        lat: Number(item.lat),
        lon: Number(item.lon),
      }))
      .filter((item) => item.label && Number.isFinite(item.lat) && Number.isFinite(item.lon));
    const payload = { results };
    writeCache(cacheKey, payload, 1000 * 60 * 30);
    return NextResponse.json(payload);
  } catch {
    return NextResponse.json({ results: [], error: "Search unavailable" });
  }
}
