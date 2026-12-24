import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import sharp from "sharp";
import piexif from "piexifjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "public", "demo");
fs.mkdirSync(outDir, { recursive: true });

function dms(value) {
  const abs = Math.abs(value);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = Math.round((minFloat - min) * 60 * 100);
  return [
    [deg, 1],
    [min, 1],
    [sec, 100],
  ];
}

function svgScene(kind, variant) {
  const skies = {
    inari: ["#f3c9a4", "#f7e2c8", "#c4532a"],
    nishiki: ["#f0d2b0", "#f8ead6", "#8d3b2a"],
    gion: ["#2c3148", "#6d4d62", "#e7b07a"],
    kiyomizu: ["#f2c7a0", "#f6e4cc", "#7a4632"],
    arashi: ["#d7e4c8", "#eef3df", "#3f6b45"],
  };
  const [skyTop, skyBot, accent] = skies[kind];
  const shift = variant * 18;

  const scenes = {
    inari: `
      <rect x="0" y="520" width="1200" height="380" fill="#6f8a4e"/>
      <path d="M0 560 C 220 500, 420 610, 640 540 S 980 500, 1200 560 L 1200 900 L 0 900 Z" fill="#58743f"/>
      <path d="M430 900 L 560 430 L 640 430 L 770 900 Z" fill="#d9c3a0"/>
      ${[0, 1, 2, 3, 4]
        .map((i) => {
          const y = 250 + i * 70;
          const inset = 70 + i * 28;
          return `<g>
            <rect x="${180 + inset}" y="${y}" width="28" height="${520 - i * 40}" fill="#b43324"/>
            <rect x="${992 - inset}" y="${y}" width="28" height="${520 - i * 40}" fill="#b43324"/>
            <rect x="${160 + inset}" y="${y - 18}" width="${880 - inset * 2}" height="22" fill="#c4452f"/>
            <rect x="${176 + inset}" y="${y + 8}" width="${848 - inset * 2}" height="10" fill="#8e241c"/>
          </g>`;
        })
        .join("")}
      <circle cx="${980 - shift}" cy="150" r="46" fill="#f6e2b8" opacity="0.9"/>
    `,
    nishiki: `
      <rect x="0" y="470" width="1200" height="430" fill="#cbb79a"/>
      <rect x="40" y="250" width="1120" height="280" fill="#efe2cc"/>
      <rect x="70" y="280" width="240" height="180" fill="#d96a45"/>
      <rect x="340" y="280" width="240" height="180" fill="#e0a15a"/>
      <rect x="610" y="280" width="240" height="180" fill="#c4532a"/>
      <rect x="880" y="280" width="240" height="180" fill="#b9844d"/>
      <rect x="40" y="210" width="1120" height="46" fill="#7a2f24"/>
      <circle cx="190" cy="370" r="28" fill="#f3d7a2"/>
      <circle cx="460" cy="360" r="22" fill="#f6efe4"/>
      <rect x="680" y="330" width="90" height="54" rx="8" fill="#f4e2c4"/>
      <circle cx="980" cy="365" r="26" fill="#f0c27a"/>
      <rect x="0" y="700" width="1200" height="200" fill="#b7a48a"/>
      <circle cx="${160 + shift}" cy="150" r="34" fill="#f7e7c8"/>
    `,
    gion: `
      <rect x="0" y="560" width="1200" height="340" fill="#3a3340"/>
      <rect x="80" y="300" width="280" height="320" fill="#5a4036"/>
      <rect x="400" y="250" width="340" height="370" fill="#4a342c"/>
      <rect x="780" y="290" width="320" height="330" fill="#5c4338"/>
      <rect x="120" y="360" width="70" height="110" fill="#e7b07a"/>
      <rect x="470" y="340" width="80" height="130" fill="#f0c48a"/>
      <rect x="860" y="370" width="70" height="110" fill="#e7b07a"/>
      <rect x="0" y="250" width="1200" height="18" fill="#2a2428"/>
      <circle cx="250" cy="430" r="16" fill="#f2c98a"/>
      <circle cx="620" cy="250" r="18" fill="#f2c98a"/>
      <circle cx="980" cy="250" r="16" fill="#f2c98a"/>
      <circle cx="${1040 - shift}" cy="120" r="28" fill="#f3e2c4" opacity="0.85"/>
    `,
    kiyomizu: `
      <path d="M0 620 L 280 430 L 520 560 L 820 390 L 1200 540 L 1200 900 L 0 900 Z" fill="#6d8450"/>
      <rect x="250" y="300" width="700" height="250" fill="#8a4b34"/>
      <polygon points="210,310 600,150 990,310" fill="#6e3828"/>
      <rect x="300" y="470" width="600" height="28" fill="#c4a07a"/>
      <rect x="330" y="498" width="18" height="150" fill="#7a4632"/>
      <rect x="520" y="498" width="18" height="150" fill="#7a4632"/>
      <rect x="710" y="498" width="18" height="150" fill="#7a4632"/>
      <rect x="850" y="498" width="18" height="150" fill="#7a4632"/>
      <rect x="360" y="350" width="70" height="90" fill="#f0d7b0"/>
      <rect x="560" y="350" width="70" height="90" fill="#f0d7b0"/>
      <rect x="760" y="350" width="70" height="90" fill="#f0d7b0"/>
      <circle cx="${180 + shift}" cy="140" r="40" fill="#f7e4c4"/>
    `,
    arashi: `
      <rect x="0" y="640" width="1200" height="260" fill="#cbb892"/>
      <path d="M520 900 L 575 520 L 625 520 L 700 900 Z" fill="#e4d3b0"/>
      ${Array.from({ length: 14 }, (_, i) => {
        const x = 40 + i * 84 + (i % 2) * 10;
        const w = 28 + (i % 3) * 6;
        return `<rect x="${x}" y="40" width="${w}" height="820" rx="12" fill="${i % 2 ? "#3f6b45" : "#2f5538"}"/>
          <rect x="${x + 8}" y="40" width="6" height="820" fill="#d7e4c8" opacity="0.25"/>`;
      }).join("")}
      <circle cx="${900 - shift}" cy="120" r="36" fill="#f4f0d8" opacity="0.7"/>
    `,
  };

  return `<?xml version="1.0" encoding="UTF-8"?>
  <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${skyTop}"/>
        <stop offset="1" stop-color="${skyBot}"/>
      </linearGradient>
    </defs>
    <rect width="1200" height="900" fill="url(#sky)"/>
    ${scenes[kind]}
    <rect x="36" y="800" width="280" height="54" rx="8" fill="${accent}" opacity="0.88"/>
    <text x="56" y="836" font-family="Georgia, serif" font-size="28" fill="#fff8ef">${labelFor(kind, variant)}</text>
  </svg>`;
}

function labelFor(kind, variant) {
  const labels = {
    inari: ["Torii path", "Stone lantern", "Upper shrine"],
    nishiki: ["Market lane", "Pickle stall"],
    gion: ["Lantern street", "Machiya dusk"],
    kiyomizu: ["Temple stage", "Hillside view"],
    arashi: ["Bamboo walk", "Grove light"],
  };
  return labels[kind][variant] ?? labels[kind][0];
}

const shots = [
  { file: "inari-1.jpg", kind: "inari", variant: 0, lat: 34.96714, lon: 135.77267, when: "2025:04:12 08:12:00" },
  { file: "inari-2.jpg", kind: "inari", variant: 1, lat: 34.96742, lon: 135.77291, when: "2025:04:12 08:28:00" },
  { file: "inari-3.jpg", kind: "inari", variant: 2, lat: 34.96691, lon: 135.77318, when: "2025:04:12 08:51:00" },
  { file: "nishiki-1.jpg", kind: "nishiki", variant: 0, lat: 35.00502, lon: 135.76486, when: "2025:04:12 11:08:00" },
  { file: "nishiki-2.jpg", kind: "nishiki", variant: 1, lat: 35.00484, lon: 135.76522, when: "2025:04:12 11:31:00" },
  { file: "gion-1.jpg", kind: "gion", variant: 0, lat: 35.00365, lon: 135.77502, when: "2025:04:12 13:14:00" },
  { file: "gion-2.jpg", kind: "gion", variant: 1, lat: 35.00341, lon: 135.77548, when: "2025:04:12 13:39:00" },
  { file: "kiyomizu-1.jpg", kind: "kiyomizu", variant: 0, lat: 34.99486, lon: 135.78505, when: "2025:04:12 15:06:00" },
  { file: "kiyomizu-2.jpg", kind: "kiyomizu", variant: 1, lat: 34.99452, lon: 135.78471, when: "2025:04:12 15:44:00" },
  { file: "arashi-1.jpg", kind: "arashi", variant: 0, lat: 35.01702, lon: 135.67174, when: "2025:04:12 17:18:00" },
  { file: "arashi-2.jpg", kind: "arashi", variant: 1, lat: 35.01674, lon: 135.67211, when: "2025:04:12 17:36:00" },
];

for (const shot of shots) {
  const jpeg = await sharp(Buffer.from(svgScene(shot.kind, shot.variant)))
    .jpeg({ quality: 84, mozjpeg: true })
    .toBuffer();
  const exifObj = {
    "0th": {
      [piexif.ImageIFD.Make]: "Trailbook Demo",
      [piexif.ImageIFD.Software]: "Trailbook",
    },
    Exif: {
      [piexif.ExifIFD.DateTimeOriginal]: shot.when,
      [piexif.ExifIFD.DateTimeDigitized]: shot.when,
    },
    GPS: {
      [piexif.GPSIFD.GPSLatitudeRef]: shot.lat >= 0 ? "N" : "S",
      [piexif.GPSIFD.GPSLatitude]: dms(shot.lat),
      [piexif.GPSIFD.GPSLongitudeRef]: shot.lon >= 0 ? "E" : "W",
      [piexif.GPSIFD.GPSLongitude]: dms(shot.lon),
    },
  };
  const inserted = piexif.insert(piexif.dump(exifObj), jpeg.toString("binary"));
  fs.writeFileSync(path.join(outDir, shot.file), Buffer.from(inserted, "binary"));
}

const videoSrc = path.join(outDir, "arashi-1.jpg");
const videoOut = path.join(outDir, "arashi-walk.mp4");
const ff = spawnSync(
  "ffmpeg",
  [
    "-y",
    "-loop",
    "1",
    "-i",
    videoSrc,
    "-t",
    "3",
    "-vf",
    "scale=960:720:force_original_aspect_ratio=decrease,pad=960:720:(ow-iw)/2:(oh-ih)/2,format=yuv420p",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    videoOut,
  ],
  { encoding: "utf8" },
);
if (ff.status !== 0) {
  console.error(ff.stderr);
  process.exit(1);
}

fs.writeFileSync(
  path.join(outDir, "manifest.json"),
  JSON.stringify(
    {
      title: "Kyoto Spring Walk",
      subtitle: "A day from Fushimi Inari to the Arashiyama bamboo grove",
      files: [...shots.map((s) => s.file), "arashi-walk.mp4"],
      videoTakenAt: "2025-04-12T17:28:00",
      videoLat: 35.0169,
      videoLon: 135.6719,
    },
    null,
    2,
  ),
);

console.log("Wrote demo assets to", outDir);
