import type { AlbumLanguage } from "./types";

export const LANGUAGES: AlbumLanguage[] = ["en", "de", "hu"];

export const LANGUAGE_LABELS: Record<AlbumLanguage, string> = {
  en: "English",
  de: "Deutsch",
  hu: "Magyar",
};

export function parseLanguage(value: string | null | undefined): AlbumLanguage {
  if (value === "de" || value === "hu" || value === "en") return value;
  return "en";
}

export function localeFor(language: AlbumLanguage): string {
  if (language === "de") return "de";
  if (language === "hu") return "hu";
  return "en";
}

type Copy = {
  travelJournal: string;
  albumTitle: string;
  albumSubtitle: string;
  subtitlePlaceholder: string;
  addPhotos: string;
  loadDemo: string;
  exportHtml: string;
  choosePhotos: string;
  emptyEyebrow: string;
  postcard: string;
  emptyTitle: string;
  emptyBody: string;
  emptyHint: string;
  language: string;
  embedVideos: string;
  items: (count: number) => string;
  stops: (count: number) => string;
  aboutSize: (size: string) => string;
  needsPlace: string;
  needsPlaceBody: string;
  showMoreUnplaced: (left: number) => string;
  searchPlace: string;
  search: string;
  tripStops: string;
  stop: string;
  stopName: string;
  lookingUp: string;
  whatHappened: string;
  notesPlaceholder: string;
  highlights: string;
  gathering: string;
  noWriteup: string;
  notesFailed: string;
  tryAgain: string;
  highlightTitle: (index: number) => string;
  highlightFact: string;
  showMorePhotos: (left: number) => string;
  placeRemaining: string;
  newAlbum: string;
  close: string;
  previous: string;
  next: string;
  working: string;
  opening: string;
  openingMap: string;
  mapBanner: string;
  untitled: string;
  photoAlbum: string;
  defaultStop: (index: number) => string;
  unnamedPlace: string;
  timeUnknown: string;
  reading: (index: number, total: number, name: string) => string;
  added: (count: number) => string;
  albumFull: string;
  skipped: (count: number) => string;
  unsupported: (name: string) => string;
  heicFailed: (name: string) => string;
  photoFailed: (name: string) => string;
  readFailed: (name: string) => string;
  filesFailed: (count: number, detail: string) => string;
  loadingDemo: string;
  demoFailed: string;
  locationSaved: string;
  searching: string;
  noPlaces: string;
  searchUnavailable: string;
  exportNeedsPlace: string;
  waitingNotes: (left: number) => string;
  compressing: string;
  inliningMap: string;
  downloaded: (filename: string, size: string) => string;
  exportFailed: string;
  demoTitle: string;
  demoSubtitle: string;
  demoNotes: string[];
  exportEyebrow: string;
  madeWith: string;
  tripMap: string;
  noLocationNotes: string;
  highlightFallback: string;
  videoStill: string;
};

const COPY: Record<AlbumLanguage, Copy> = {
  en: {
    travelJournal: "Travel journal",
    albumTitle: "Album title",
    albumSubtitle: "Album subtitle",
    subtitlePlaceholder: "A short line about the trip",
    addPhotos: "Add photos",
    loadDemo: "Load Demo Trip",
    exportHtml: "Export Shareable HTML",
    choosePhotos: "Choose photos",
    emptyEyebrow: "Photo album from the places you walked",
    postcard: "Postcard",
    emptyTitle: "Drop a trip onto the map.",
    emptyBody:
      "Add geotagged photos and short clips. Trailbook reads the location and time, gathers nearby shots into stops, and writes a page you can send.",
    emptyHint: "JPEG, PNG, WebP, and HEIC photos, plus short MP4 or WebM clips. Albums can hold up to 1,000 items.",
    language: "Language",
    embedVideos: "Embed short videos",
    items: (count) => `${count} item${count === 1 ? "" : "s"}`,
    stops: (count) => `${count} stop${count === 1 ? "" : "s"}`,
    aboutSize: (size) => `about ${size}`,
    needsPlace: "Needs a place",
    needsPlaceBody: "These shots have no GPS. Choose one, then tap the map or search.",
    showMoreUnplaced: (left) => `Show more unplaced photos (${left} left)`,
    searchPlace: "Search a place name",
    search: "Search",
    tripStops: "Trip stops",
    stop: "Stop",
    stopName: "Stop name",
    lookingUp: "Looking up this place…",
    whatHappened: "What happened",
    notesPlaceholder: "A sentence about this stop",
    highlights: "Location highlights",
    gathering: "Gathering a couple of notes…",
    noWriteup: "No nearby write-up turned up. You can add your own.",
    notesFailed: "Place notes could not be loaded.",
    tryAgain: "Try again",
    highlightTitle: (index) => `Highlight ${index} title`,
    highlightFact: "A short interesting fact",
    showMorePhotos: (left) => `Show more photos (${left} left)`,
    placeRemaining: "Place the remaining photos to draw the route.",
    newAlbum: "Start a new album",
    close: "Close",
    previous: "Previous",
    next: "Next",
    working: "Working…",
    opening: "Opening Trailbook…",
    openingMap: "Opening the map…",
    mapBanner: "Tap the map to place this photo, or search for a place.",
    untitled: "Untitled album",
    photoAlbum: "Photo album",
    defaultStop: (index) => `Stop ${index}`,
    unnamedPlace: "Unnamed place",
    timeUnknown: "Time unknown",
    reading: (index, total, name) => `Reading ${index} of ${total}: ${name}`,
    added: (count) => `Added ${count} item${count === 1 ? "" : "s"}.`,
    albumFull: "This album already has 1,000 photos and clips.",
    skipped: (count) =>
      `${count} file${count === 1 ? "" : "s"} skipped because an album holds up to 1,000 items.`,
    unsupported: (name) => `${name} is not a supported photo or video.`,
    heicFailed: (name) => `${name} is HEIC/HEIF and could not be converted.`,
    photoFailed: (name) => `${name} could not be read as a photo.`,
    readFailed: (name) => `Could not read ${name}`,
    filesFailed: (count, detail) => `${count} files could not be added. ${detail}`,
    loadingDemo: "Loading the Kyoto demo trip…",
    demoFailed: "Could not load the demo trip.",
    locationSaved: "Location saved.",
    searching: "Searching places…",
    noPlaces: "No places found.",
    searchUnavailable: "Place search is unavailable right now.",
    exportNeedsPlace: "Add at least one located photo before exporting.",
    waitingNotes: (left) => `Waiting for place notes (${left} left)…`,
    compressing: "Compressing photos",
    inliningMap: "Inlining the map",
    downloaded: (filename, size) => `Downloaded ${filename} · ${size}`,
    exportFailed: "Export failed.",
    demoTitle: "Kyoto Spring Walk",
    demoSubtitle: "A day from Fushimi Inari to the Arashiyama bamboo grove",
    demoNotes: [
      "Climbed the vermilion gates before the path filled with visitors.",
      "Lunch along the covered market street.",
      "Lanterns coming on between the wooden houses.",
      "The temple stage looking out over the hillside.",
      "A quiet walk under the bamboo.",
    ],
    exportEyebrow: "Trailbook album",
    madeWith: "Made with Trailbook",
    tripMap: "Trip map",
    noLocationNotes: "No location notes for this stop.",
    highlightFallback: "Highlight",
    videoStill: "Video kept as a still so this file stays easy to share.",
  },
  de: {
    travelJournal: "Reisetagebuch",
    albumTitle: "Albumtitel",
    albumSubtitle: "Untertitel",
    subtitlePlaceholder: "Ein kurzer Satz über die Reise",
    addPhotos: "Fotos hinzufügen",
    loadDemo: "Demo-Reise laden",
    exportHtml: "Teilbares HTML exportieren",
    choosePhotos: "Fotos auswählen",
    emptyEyebrow: "Fotoalbum von den Orten, die du gegangen bist",
    postcard: "Postkarte",
    emptyTitle: "Leg eine Reise auf die Karte.",
    emptyBody:
      "Füge Fotos mit Standort und kurze Clips hinzu. Trailbook liest Ort und Zeit, fasst nahe Aufnahmen zu Stationen zusammen und schreibt eine Seite zum Versenden.",
    emptyHint: "JPEG, PNG, WebP und HEIC, dazu kurze MP4- oder WebM-Clips. Ein Album fasst bis zu 1.000 Dateien.",
    language: "Sprache",
    embedVideos: "Kurze Videos einbetten",
    items: (count) => `${count} ${count === 1 ? "Datei" : "Dateien"}`,
    stops: (count) => `${count} ${count === 1 ? "Station" : "Stationen"}`,
    aboutSize: (size) => `etwa ${size}`,
    needsPlace: "Ort fehlt",
    needsPlaceBody: "Diese Aufnahmen haben kein GPS. Wähle eine aus und tippe auf die Karte oder suche einen Ort.",
    showMoreUnplaced: (left) => `Weitere Fotos ohne Ort zeigen (${left} übrig)`,
    searchPlace: "Ort suchen",
    search: "Suchen",
    tripStops: "Reisestationen",
    stop: "Station",
    stopName: "Name der Station",
    lookingUp: "Ort wird gesucht…",
    whatHappened: "Was passiert ist",
    notesPlaceholder: "Ein Satz zu dieser Station",
    highlights: "Hinweise zum Ort",
    gathering: "Ein paar Hinweise werden gesammelt…",
    noWriteup: "Kein Text in der Nähe gefunden. Du kannst selbst etwas schreiben.",
    notesFailed: "Die Ortshinweise konnten nicht geladen werden.",
    tryAgain: "Erneut versuchen",
    highlightTitle: (index) => `Titel von Hinweis ${index}`,
    highlightFact: "Ein kurzer interessanter Fakt",
    showMorePhotos: (left) => `Weitere Fotos zeigen (${left} übrig)`,
    placeRemaining: "Setze die übrigen Fotos, damit die Route entsteht.",
    newAlbum: "Neues Album beginnen",
    close: "Schließen",
    previous: "Zurück",
    next: "Weiter",
    working: "Arbeitet…",
    opening: "Trailbook wird geöffnet…",
    openingMap: "Karte wird geöffnet…",
    mapBanner: "Tippe auf die Karte, um dieses Foto zu setzen, oder suche einen Ort.",
    untitled: "Unbenanntes Album",
    photoAlbum: "Fotoalbum",
    defaultStop: (index) => `Station ${index}`,
    unnamedPlace: "Unbenannter Ort",
    timeUnknown: "Zeit unbekannt",
    reading: (index, total, name) => `Lese ${index} von ${total}: ${name}`,
    added: (count) => `${count} ${count === 1 ? "Datei" : "Dateien"} hinzugefügt.`,
    albumFull: "Dieses Album hat bereits 1.000 Fotos und Clips.",
    skipped: (count) =>
      `${count} ${count === 1 ? "Datei wurde" : "Dateien wurden"} übersprungen, weil ein Album höchstens 1.000 Dateien fasst.`,
    unsupported: (name) => `${name} ist kein unterstütztes Foto oder Video.`,
    heicFailed: (name) => `${name} ist HEIC/HEIF und konnte nicht umgewandelt werden.`,
    photoFailed: (name) => `${name} konnte nicht als Foto gelesen werden.`,
    readFailed: (name) => `${name} konnte nicht gelesen werden`,
    filesFailed: (count, detail) => `${count} Dateien konnten nicht hinzugefügt werden. ${detail}`,
    loadingDemo: "Die Kyoto-Demo-Reise wird geladen…",
    demoFailed: "Die Demo-Reise konnte nicht geladen werden.",
    locationSaved: "Ort gespeichert.",
    searching: "Orte werden gesucht…",
    noPlaces: "Keine Orte gefunden.",
    searchUnavailable: "Die Ortssuche ist gerade nicht verfügbar.",
    exportNeedsPlace: "Füge vor dem Export mindestens ein Foto mit Ort hinzu.",
    waitingNotes: (left) => `Warte auf Ortshinweise (${left} übrig)…`,
    compressing: "Fotos werden komprimiert",
    inliningMap: "Karte wird eingebettet",
    downloaded: (filename, size) => `${filename} heruntergeladen · ${size}`,
    exportFailed: "Export fehlgeschlagen.",
    demoTitle: "Kyoto im Frühling",
    demoSubtitle: "Ein Tag von Fushimi Inari bis zum Bambushain von Arashiyama",
    demoNotes: [
      "Die zinnoberroten Tore hinauf, bevor der Weg voller Besucher war.",
      "Mittagessen an der überdachten Marktstraße.",
      "Laternen gehen zwischen den Holzhäusern an.",
      "Die Tempelbühne mit Blick über den Hang.",
      "Ein ruhiger Spaziergang unter dem Bambus.",
    ],
    exportEyebrow: "Trailbook-Album",
    madeWith: "Erstellt mit Trailbook",
    tripMap: "Reisekarte",
    noLocationNotes: "Keine Ortshinweise für diese Station.",
    highlightFallback: "Hinweis",
    videoStill: "Das Video bleibt als Standbild, damit die Datei leicht zu teilen ist.",
  },
  hu: {
    travelJournal: "Útinapló",
    albumTitle: "Album címe",
    albumSubtitle: "Album alcíme",
    subtitlePlaceholder: "Egy rövid sor az útról",
    addPhotos: "Fotók hozzáadása",
    loadDemo: "Demóút betöltése",
    exportHtml: "Megosztható HTML exportálása",
    choosePhotos: "Fotók kiválasztása",
    emptyEyebrow: "Fotóalbum azokról a helyekről, ahol jártál",
    postcard: "Képeslap",
    emptyTitle: "Tedd az utat a térképre.",
    emptyBody:
      "Adj hozzá helyadatos fotókat és rövid klipeket. A Trailbook kiolvassa a helyet és az időt, a közeli képeket megállókba rendezi, és küldhető oldalt ír.",
    emptyHint: "JPEG, PNG, WebP és HEIC fotók, valamint rövid MP4 vagy WebM klipek. Egy album legfeljebb 1 000 elemet tartalmazhat.",
    language: "Nyelv",
    embedVideos: "Rövid videók beágyazása",
    items: (count) => `${count} elem`,
    stops: (count) => `${count} megálló`,
    aboutSize: (size) => `kb. ${size}`,
    needsPlace: "Hiányzik a hely",
    needsPlaceBody: "Ezeken a képeken nincs GPS. Válassz egyet, majd koppints a térképre vagy keress egy helyet.",
    showMoreUnplaced: (left) => `További hely nélküli fotók (${left} maradt)`,
    searchPlace: "Hely keresése",
    search: "Keresés",
    tripStops: "Az út megállói",
    stop: "Megálló",
    stopName: "Megálló neve",
    lookingUp: "A hely keresése…",
    whatHappened: "Mi történt",
    notesPlaceholder: "Egy mondat erről a megállóról",
    highlights: "Érdekességek a helyről",
    gathering: "Néhány érdekesség összegyűjtése…",
    noWriteup: "Nem találtunk közeli leírást. Írhatsz sajátot.",
    notesFailed: "A helyhez tartozó jegyzeteket nem sikerült betölteni.",
    tryAgain: "Újra",
    highlightTitle: (index) => `${index}. érdekesség címe`,
    highlightFact: "Egy rövid érdekesség",
    showMorePhotos: (left) => `További fotók (${left} maradt)`,
    placeRemaining: "Helyezd el a maradék fotókat, hogy kirajzolódjon az útvonal.",
    newAlbum: "Új album kezdése",
    close: "Bezárás",
    previous: "Előző",
    next: "Következő",
    working: "Dolgozik…",
    opening: "A Trailbook megnyitása…",
    openingMap: "A térkép megnyitása…",
    mapBanner: "Koppints a térképre a fotó elhelyezéséhez, vagy keress egy helyet.",
    untitled: "Névtelen album",
    photoAlbum: "Fotóalbum",
    defaultStop: (index) => `Megálló ${index}`,
    unnamedPlace: "Névtelen hely",
    timeUnknown: "Ismeretlen idő",
    reading: (index, total, name) => `${index}/${total} olvasása: ${name}`,
    added: (count) => `${count} elem hozzáadva.`,
    albumFull: "Ez az album már 1 000 fotót és klipet tartalmaz.",
    skipped: (count) => `${count} fájl kimaradt, mert egy album legfeljebb 1 000 elemet tartalmazhat.`,
    unsupported: (name) => `${name} nem támogatott fotó vagy videó.`,
    heicFailed: (name) => `${name} HEIC/HEIF fájl, és nem sikerült átalakítani.`,
    photoFailed: (name) => `${name} nem olvasható fotóként.`,
    readFailed: (name) => `${name} nem olvasható`,
    filesFailed: (count, detail) => `${count} fájlt nem sikerült hozzáadni. ${detail}`,
    loadingDemo: "A kiotói demóút betöltése…",
    demoFailed: "A demóutat nem sikerült betölteni.",
    locationSaved: "A hely mentve.",
    searching: "Helyek keresése…",
    noPlaces: "Nincs találat.",
    searchUnavailable: "A helykeresés most nem érhető el.",
    exportNeedsPlace: "Exportálás előtt adj hozzá legalább egy elhelyezett fotót.",
    waitingNotes: (left) => `Várakozás a helyjegyzetekre (${left} maradt)…`,
    compressing: "Fotók tömörítése",
    inliningMap: "A térkép beágyazása",
    downloaded: (filename, size) => `Letöltve: ${filename} · ${size}`,
    exportFailed: "Az exportálás nem sikerült.",
    demoTitle: "Kiotói tavaszi séta",
    demoSubtitle: "Egy nap Fusimi Inaritól az Arasijama bambuszligetéig",
    demoNotes: [
      "Felmentünk a cinóbervörös kapukon, mielőtt megtelt az ösvény.",
      "Ebéd a fedett piautcán.",
      "Lámpások gyúlnak a faházak között.",
      "A templom színpada a domboldal fölött.",
      "Csendes séta a bambusz alatt.",
    ],
    exportEyebrow: "Trailbook album",
    madeWith: "Trailbookkal készült",
    tripMap: "Útvonal térképe",
    noLocationNotes: "Ehhez a megállóhoz nincs helyjegyzet.",
    highlightFallback: "Érdekesség",
    videoStill: "A videó állóképként marad, hogy a fájl könnyen megosztható legyen.",
  },
};

export function copyFor(language: AlbumLanguage): Copy {
  return COPY[language] ?? COPY.en;
}

export function translatedTitle(title: string, language: AlbumLanguage): string {
  const copy = copyFor(language);
  for (const current of LANGUAGES) {
    const source = COPY[current];
    if (title === source.untitled) return copy.untitled;
    if (title === source.photoAlbum) return copy.photoAlbum;
    if (title === source.demoTitle) return copy.demoTitle;
  }
  return title;
}

export function translatedSubtitle(subtitle: string, language: AlbumLanguage): string {
  if (LANGUAGES.some((current) => subtitle === COPY[current].demoSubtitle)) {
    return copyFor(language).demoSubtitle;
  }
  return subtitle;
}

export function translatedDemoNote(note: string, language: AlbumLanguage): string {
  for (const current of LANGUAGES) {
    const index = COPY[current].demoNotes.indexOf(note);
    if (index >= 0) return copyFor(language).demoNotes[index] ?? note;
  }
  return note;
}

export function isDefaultStopName(name: string): boolean {
  return /^(Stop|Station|Megálló) \d+$/.test(name.trim());
}

export function isUntitledTitle(title: string): boolean {
  return LANGUAGES.some((language) => title === COPY[language].untitled);
}
