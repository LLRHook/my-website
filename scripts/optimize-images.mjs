// Generates 1x (120px) and 2x (240px) AVIF and WebP variants of public/victor-profile.jpg.
// Metadata (EXIF/XMP) is stripped by default. Run via `npm run optimize-images`.
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const publicDir = fileURLToPath(new URL("../public", import.meta.url));
const sourcePath = join(publicDir, "victor-profile.jpg");

const VARIANTS = [
  { width: 120, format: "avif", file: "victor-profile-120.avif", options: { quality: 60, effort: 6 } },
  { width: 240, format: "avif", file: "victor-profile-240.avif", options: { quality: 60, effort: 6 } },
  { width: 120, format: "webp", file: "victor-profile-120.webp", options: { quality: 82, effort: 6 } },
  { width: 240, format: "webp", file: "victor-profile-240.webp", options: { quality: 82, effort: 6 } },
];

const sourceSize = (await stat(sourcePath)).size;
const meta = await sharp(sourcePath).metadata();
const maxWidth = meta.width ?? 240;

console.log(`Source: victor-profile.jpg (${meta.width}x${meta.height}, ${sourceSize} B)`);

for (const variant of VARIANTS) {
  const targetWidth = Math.min(variant.width, maxWidth);
  const outPath = join(publicDir, variant.file);
  let pipeline = sharp(sourcePath).resize({ width: targetWidth, height: targetWidth, fit: "cover", withoutEnlargement: true });
  pipeline = variant.format === "avif" ? pipeline.avif(variant.options) : pipeline.webp(variant.options);
  await pipeline.toFile(outPath);
  const size = (await stat(outPath)).size;
  const pct = (((sourceSize - size) / sourceSize) * 100).toFixed(1);
  console.log(`Wrote ${variant.file}: ${size} B (-${pct}%)`);
}
