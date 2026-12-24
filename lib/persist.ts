import type { AlbumState, MediaItem } from "./types";

const DB_NAME = "trailbook-album";
const DB_VERSION = 1;

type StoredMedia = Omit<MediaItem, "previewUrl" | "posterUrl">;

type StoredAlbum = {
  title: string;
  subtitle: string;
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

async function withStore<T>(
  storeName: "album" | "blobs",
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => Promise<T> | T,
): Promise<T> {
  const db = await openDb();
  try {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    const result = await run(store);
    await done;
    return result;
  } finally {
    db.close();
  }
}

export async function saveAlbum(
  album: AlbumState,
  blobs: Map<string, Blob>,
  posters: Map<string, Blob>,
): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(["album", "blobs"], "readwrite");
    const albumStore = tx.objectStore("album");
    const blobStore = tx.objectStore("blobs");
    blobStore.clear();
    const stored: StoredAlbum = {
      title: album.title,
      subtitle: album.subtitle,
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
    albumStore.put(stored, "current");
    for (const item of album.media) {
      const blob = blobs.get(item.id);
      if (blob) blobStore.put(blob, item.id);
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

export async function loadAlbum(): Promise<{
  album: AlbumState;
  blobs: Map<string, Blob>;
  posters: Map<string, Blob>;
} | null> {
  const stored = await withStore("album", "readonly", (store) =>
    requestToPromise(store.get("current") as IDBRequest<StoredAlbum | undefined>),
  );
  if (!stored?.media?.length) return null;

  const blobs = new Map<string, Blob>();
  const posters = new Map<string, Blob>();
  const media: MediaItem[] = [];

  for (const item of stored.media) {
    const blob = await withStore("blobs", "readonly", (store) =>
      requestToPromise(store.get(item.id) as IDBRequest<Blob | undefined>),
    );
    if (!blob) continue;
    blobs.set(item.id, blob);
    let posterUrl: string | undefined;
    if (item.kind === "video") {
      const poster = await withStore("blobs", "readonly", (store) =>
        requestToPromise(store.get(`${item.id}:poster`) as IDBRequest<Blob | undefined>),
      );
      if (poster) {
        posters.set(item.id, poster);
        posterUrl = URL.createObjectURL(poster);
      }
    }
    media.push({
      ...item,
      previewUrl: URL.createObjectURL(blob),
      posterUrl,
    });
  }

  if (!media.length) return null;
  return {
    album: {
      title: stored.title,
      subtitle: stored.subtitle,
      media,
      stops: stored.stops ?? [],
    },
    blobs,
    posters,
  };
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
