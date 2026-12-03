import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import sharp from "sharp";

const manifest = JSON.parse(readFileSync("docs/design/nhs-chapter2-assets.json", "utf8"));
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
assert.equal(manifest.master.sha256, "ff59fd21098e6d5eb79aa17db4419f30b8fa58c7f3fb08c1a5c9e02af42e88dd");
assert.equal(hash(readFileSync(manifest.master.file)), manifest.master.sha256, "Approved master must remain byte-identical");
assert.equal(manifest.assets.length, 3);
const dimensions = { desktop: [2560, 1440], tablet: [1536, 2048], mobile: [941, 1972] };
assert.deepEqual(manifest.assets.map(asset => asset.device), Object.keys(dimensions));
for (const asset of manifest.assets) {
  assert.equal(asset.file, `nhs-command-chapter2-${asset.device}.webp`);
  const bytes = readFileSync("public/visuals/" + asset.file);
  assert.equal(hash(bytes), asset.sha256, "Chapter II asset changed: " + asset.file);
  assert.equal(bytes.length, asset.bytes);
  assert.ok(bytes.length < 220_000, "Keep responsive wallpaper download under 220KB");
  const meta = await sharp(bytes).metadata();
  assert.equal(meta.format, "webp");
  assert.deepEqual([meta.width, meta.height], dimensions[asset.device]);
  assert.equal(meta.exif, undefined, "Do not ship source metadata");
}
console.log("PASS: exact Chapter II master and three optimized, hash-verified WebP exports at approved dimensions.");
