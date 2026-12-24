# Trailbook

Trailbook turns geotagged photos and short videos into an interactive trip album. It reads EXIF location and time, clusters nearby shots into stops, looks up a place name and a couple of local highlights, and exports one shareable HTML page.

## Run locally

```bash
npm install
npm run dev
```

Open the local URL, then choose **Load Demo Trip** to try a Kyoto walk with map pins, location notes, and HTML export.

## What it does

- Import JPEG, PNG, WebP, and HEIC/HEIF photos, plus short MP4/WebM clips
- Read GPS and capture time from photo metadata
- Place photos that have no GPS by tapping the map or searching a place
- Group nearby photos into chronological stops and draw the route
- Choose English, Deutsch, or Magyar for the album, place names, and highlights
- Reverse-geocode each stop and fetch 1–2 Wikipedia highlights in that language
- Edit the album title, stop names, notes, and highlights
- Export a standalone HTML file with compressed photos
- Keep albums of up to 1,000 photos and clips

Demo photos are original illustrations generated for this project. Map data is © OpenStreetMap. Place notes come from Wikipedia when a nearby article is available.
