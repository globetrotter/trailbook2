export type AlbumLanguage = "en" | "de" | "hu";

export type MediaKind = "photo" | "video";

export type GpsSource = "exif" | "user" | "demo";

export type MediaItem = {
  id: string;
  kind: MediaKind;
  name: string;
  mime: string;
  previewUrl: string;
  displayUrl: string;
  posterUrl?: string;
  takenAt: string | null;
  lat: number | null;
  lon: number | null;
  gpsSource: GpsSource | null;
  duration?: number;
  byteSize: number;
};

export type Highlight = {
  title: string;
  text: string;
  dist?: number;
};

export type StopFactsStatus = "idle" | "loading" | "ready" | "empty" | "error";

export type Stop = {
  id: string;
  name: string;
  placeLabel: string;
  lat: number;
  lon: number;
  mediaIds: string[];
  notes: string;
  highlights: Highlight[];
  factsStatus: StopFactsStatus;
  nameLocked: boolean;
  highlightsLocked: boolean;
};

export type AlbumState = {
  title: string;
  subtitle: string;
  language: AlbumLanguage;
  media: MediaItem[];
  stops: Stop[];
};
