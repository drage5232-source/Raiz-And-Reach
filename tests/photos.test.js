// The smaller copies of photos made after the build: whatever someone uploads, the build finishes
// and every copy the pages ask for is there.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { srcsetFor } from "../src/lib/photo-sizes.mjs";
import { responsiveImages } from "../src/lib/responsive-images.mjs";

const picture = (width, height) => sharp({ create: { width, height, channels: 3, background: "#888", noise: { type: "gaussian", mean: 128, sigma: 30 } } }).jpeg({ quality: 60 });

test("photos: on their side, with a fault in the file, too tall, or not a photo at all", async () => {
  const dist = await mkdtemp(join(tmpdir(), "rr-photos-"));
  try {
    const faulty = await picture(1000, 800).toBuffer();
    const scan = faulty.indexOf(Buffer.from([0xff, 0xda]));
    faulty[scan + 2 + faulty.readUInt16BE(scan + 2) - 2] = 0; // some Samsung phones write this wrong
    await assert.rejects(sharp(faulty).resize(100).toBuffer(), "sharp alone refuses it");
    // name: [file, size as a browser sees it]
    const photos = {
      "normal.jpg": [await picture(1000, 800).toBuffer(), 1000],
      "phone.jpg": [await picture(2048, 1536).withMetadata({ orientation: 6 }).toBuffer(), 1536],
      "faulty.jpg": [faulty, 1000],
      "tall.png": [await sharp({ create: { width: 1080, height: 17000, channels: 3, background: "#fff" } }).png().toBuffer(), 1080],
      "broken.jpg": [Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]), 700],
    };
    const folder = join(dist, "assets", "img", "uploads", "2026-12");
    await mkdir(folder, { recursive: true });
    await mkdir(join(dist, "about"));
    const srcsets = [];
    for (const [name, [bytes, width]] of Object.entries(photos)) {
      await writeFile(join(folder, name), bytes);
      srcsets.push(srcsetFor(`/assets/img/uploads/2026-12/${name}`, width));
    }
    await writeFile(join(dist, "about", "index.html"), srcsets.map((s) => `<img srcset="${s}">`).join(""));
    await responsiveImages().hooks["astro:build:done"]({ dir: pathToFileURL(`${dist}/`), logger: { info() {}, warn() {} } });
    for (const srcset of srcsets)
      for (const part of srcset.split(", ")) {
        const [url, w] = part.split(" ");
        const copy = await readFile(join(dist, ...url.split("/").filter(Boolean)));
        assert.ok(copy.length, url);
        if (/normal|phone|faulty/.test(url)) assert.equal((await sharp(copy).metadata()).width, parseInt(w, 10), url);
      }
    const made = await readdir(join(dist, "assets", "img", "_w", "uploads", "2026-12"));
    assert.ok(!made.includes("phone-2048.webp"), "sizes as seen, not as stored");
  } finally {
    await rm(dist, { recursive: true, force: true });
  }
});
