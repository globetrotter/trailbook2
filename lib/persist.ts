import { parseLanguage } from "./i18n";
import type { AlbumState, MediaItem } from "./types";

const DB_NAME = "trailbook-album";
const DB_VERSION = 1;

type StoredMedia = Omit<MediaItem, "previewUrl" | "displayUrl" | "posterUrl">;

type StoredAlbum = {
  title: string;
  subtitle: string;
  language?: string;
  media: StoredMedia[];
  stops: AlbumState["stops"];
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("album")) db.createObjectStore("album");
      if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function storedMedia(album: AlbumState): StoredAlbum {
  return {
    title: album.title,
    subtitle: album.subtitle,
    language: album.language,
    stops: album.stops,
    media: album.media.map((item) => ({
      id: item.id,
      kind: item.kind,
      name: item.name,
      mime: item.mime,
      takenAt: item.takenAt,
      lat: item.lat,
      lon: item.lon,
      gpsSource: item.gpsSource,
      duration: item.duration,
      byteSize: item.byteSize,
    })),
  };
}

export async function saveAlbumMeta(album: AlbumState): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction("album", "readwrite");
    tx.objectStore("album").put(storedMedia(album), "current");
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function saveAlbumBlobs(
  media: MediaItem[],
  blobs: Map<string, Blob>,
  thumbs: Map<string, Blob>,
  posters: Map<string, Blob>,
): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction("blobs", "readwrite");
    const blobStore = tx.objectStore("blobs");
    blobStore.clear();
    for (const item of media) {
      const blob = blobs.get(item.id);
      if (blob) blobStore.put(blob, item.id);
      const thumb = thumbs.get(item.id);
      if (thumb) blobStore.put(thumb, `${item.id}:thumb`);
      const poster = posters.get(item.id);
      if (poster) blobStore.put(poster, `${item.id}:poster`);
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function saveAlbum(
  album: AlbumState,
  blobs: Map<string, Blob>,
  thumbs: Map<string, Blob>,
  posters: Map<string, Blob>,
): Promise<void> {
  await saveAlbumBlobs(album.media, blobs, thumbs, posters);
  await saveAlbumMeta(album);
}

export async function loadAlbum(): Promise<{
  album: AlbumState;
  blobs: Map<string, Blob>;
  thumbs: Map<string, Blob>;
  posters: Map<string, Blob>;
} | null> {
  const db = await openDb();
  try {
    const tx = db.transaction(["album", "blobs"], "readonly");
    const albumStore = tx.objectStore("album");
    const blobStore = tx.objectStore("blobs");
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    const stored = await requestToPromise(
      albumStore.get("current") as IDBRequest<StoredAlbum | undefined>,
    );
    if (!stored?.media?.length) {
      await done;
      return null;
    }

    const blobReads = stored.media.map((item) =>
      requestToPromise(blobStore.get(item.id) as IDBRequest<Blob | undefined>),
    );
    const thumbReads = stored.media.map((item) =>
      requestToPromise(blobStore.get(`${item.id}:thumb`) as IDBRequest<Blob | undefined>),
    );
    const posterReads = stored.media.map((item) =>
      requestToPromise(blobStore.get(`${item.id}:poster`) as IDBRequest<Blob | undefined>),
    );
    const [blobValues, thumbValues, posterValues] = await Promise.all([
      Promise.all(blobReads),
      Promise.all(thumbReads),
      Promise.all(posterReads),
    ]);
    await done;

    const blobs = new Map<string, Blob>();
    const thumbs = new Map<string, Blob>();
    const posters = new Map<string, Blob>();
    const media: MediaItem[] = [];

    stored.media.forEach((item, index) => {
      const blob = blobValues[index];
      if (!blob) return;
      blobs.set(item.id, blob);
      const thumb = thumbValues[index];
      if (thumb) thumbs.set(item.id, thumb);
      const displayUrl = URL.createObjectURL(blob);
      let posterUrl: string | undefined;
      const poster = posterValues[index];
      if (item.kind === "video" && poster) {
        posters.set(item.id, poster);
        posterUrl = URL.createObjectURL(poster);
      }
      media.push({
        ...item,
        previewUrl: item.kind === "photo" && thumb ? URL.createObjectURL(thumb) : displayUrl,
        displayUrl,
        posterUrl,
      });
    });

    if (!media.length) return null;
    return {
      album: {
        title: stored.title,
        subtitle: stored.subtitle,
        language: parseLanguage(stored.language),
        media,
        stops: stored.stops ?? [],
      },
      blobs,
      thumbs,
      posters,
    };
  } finally {
    db.close();
  }
}

export async function clearAlbum(): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(["album", "blobs"], "readwrite");
    tx.objectStore("album").clear();
    tx.objectStore("blobs").clear();
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
