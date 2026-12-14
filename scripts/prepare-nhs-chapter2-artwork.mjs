import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";

// Mechanical export only: never redraw, stretch, or substitute approved art.
const root = resolve(import.meta.dirname, "..");
const master = "docs/design/source/3D04F366-E993-48D8-ABB2-EB0A93670E3F.jpeg";
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const source = readFileSync(resolve(root, master));
const expected = "ff59fd21098e6d5eb79aa17db4419f30b8fa58c7f3fb08c1a5c9e02af42e88dd";
if (sha256(source) !== expected) throw new Error("Approved Chapter II master checksum mismatch");
const meta = await sharp(source).metadata();
if (meta.width !== 1536 || meta.height !== 864) throw new Error("Unexpected master dimensions");

async function portrait(width, height) {
  // Split at the empty central reading field. Keep every source row, scale
  // uniformly, and move the intact upper/lower frame to the portrait edges.
  // Feather only the central seams into a longer, plain dark reading field.
  const bandHeight = Math.round(432 * width / 1536);
  const feather = Math.round(96 * width / 1536);
  const bands = [];
  for (const lower of [false, true]) {
    const alpha = Buffer.alloc(width * bandHeight * 4, 255);
    for (let y = 0; y < bandHeight; y++) {
      const edgeDistance = lower ? y : bandHeight - 1 - y;
      const opacity = Math.round(255 * Math.min(1, edgeDistance / feather));
      for (let x = 0; x < width; x++) alpha[(y * width + x) * 4 + 3] = opacity;
    }
    const mask = await sharp(alpha, { raw: { width, height: bandHeight, channels: 4 } }).png().toBuffer();
    const input = await sharp(source)
      .extract({ left: 0, top: lower ? 432 : 0, width: 1536, height: 432 })
      .resize({ width })
      .ensureAlpha()
      .composite([{ input: mask, blend: "dest-in" }])
      .png().toBuffer();
    bands.push({ input, left: 0, top: lower ? height - bandHeight : 0 });
  }
  return sharp({ create: { width, height, channels: 3, background: "#040510" } })
    .composite(bands).webp({ quality: 88, effort: 6 }).toBuffer();
}

const assets = [];
for (const [device, width, height] of [["desktop", 2560, 1440], ["tablet", 1536, 2048], ["mobile", 941, 1972]]) {
  const bytes = device === "desktop"
    ? await sharp(source).resize({ width }).webp({ quality: 88, effort: 6 }).toBuffer()
    : await portrait(width, height);
  const file = `nhs-command-chapter2-${device}.webp`;
  writeFileSync(resolve(root, "public/visuals", file), bytes);
  assets.push({ device, file, width, height, bytes: bytes.length, sha256: sha256(bytes) });
}
writeFileSync(resolve(root, "docs/design/nhs-chapter2-assets.json"), JSON.stringify({
  master: { file: master, width: 1536, height: 864, sha256: expected },
  method: "Desktop: uniform upscale. Portrait: uniformly scaled original upper/lower halves, feathered at the empty central seam around an extended dark reading field. No generated artwork, cropping, or stretching.",
  assets,
}, null, 2) + "\n");
console.log(assets);
