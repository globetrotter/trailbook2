import { NextRequest, NextResponse } from "next/server";
import { parseLanguage } from "@/lib/i18n";
import {
  allowRequest,
  clientKey,
  nominatimJson,
  parseCoord,
  placeNameFromNominatim,
  readCache,
  writeCache,
} from "@/lib/server/geoProxy";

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

  const language = parseLanguage(request.nextUrl.searchParams.get("lang"));
  const cacheKey = `reverse:${language}:${coords.lat.toFixed(4)}:${coords.lon.toFixed(4)}`;
  const cached = readCache<{ name: string; label: string }>(cacheKey);
  if (cached) return NextResponse.json(cached);

  try {
    const url =
      `https://nominatim.openstreetmap.org/reverse?lat=${coords.lat}` +
      `&lon=${coords.lon}&format=jsonv2&zoom=18&addressdetails=1&accept-language=${language}`;
    const data = (await nominatimJson(url, language)) as Record<string, unknown>;
    const name = placeNameFromNominatim(data);
    const label = typeof data.display_name === "string" ? data.display_name : name;
    const unnamed = language === "de" ? "Unbenannter Ort" : language === "hu" ? "Névtelen hely" : "Unnamed place";
    const payload = { name: name || unnamed, label };
    writeCache(cacheKey, payload);
    return NextResponse.json(payload);
  } catch {
    return NextResponse.json(
      { name: "", label: "", error: "Place lookup unavailable" },
      { status: 502 },
    );
  }
}
