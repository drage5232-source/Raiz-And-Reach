// Smaller copies of the page photos, so phones don't download 1600px photos for a 400px space.
//
// At build time (astro.config.mjs) every photo in public/assets/img/photos and .../uploads that is
// wider than the smallest size gets WebP copies at the sizes in src/lib/photo-sizes.mjs that are
// narrower than it, plus one at its own width. The pages list the same copies in srcset; the
// original stays as src for anything that can't use them.
import { variantPath, widthsFor } from "./photo-sizes.mjs";

export const WEBP_QUALITY = 78;
/** Folders (under public/assets/img) whose photos get smaller copies. */
export const FOLDERS = ["photos", "uploads"];

// failOn "none": browsers show photos with small faults in the file, so they get copies too.
const resized = (sharp, file, w) => sharp(file, { failOn: "none" }).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: WEBP_QUALITY });

/** The photo a copy is made from ("/assets/img/_w/photos/x-800.webp" -> name "photos/x", width 800), or null. */
export function variantSource(url) {
  const m = /^\/assets\/img\/_w\/((?:photos|uploads)\/[\w\-./]+)-(\d{1,4})\.webp$/.exec(url);
  return m && !url.includes("..") ? { name: m[1], width: Number(m[2]) } : null;
}

/**
 * Astro integration: write the copies into the built site (dist/) after the pages are built.
 * `npm run dev` has no built site, so there each copy is made when the page asks for it.
 */
export function responsiveImages() {
  return {
    name: "responsive-images",
    hooks: {
      "astro:server:setup": ({ server }) => {
        server.middlewares.use(async (req, res, next) => {
          try {
            const wanted = variantSource((req.url ?? "").split("?")[0]);
            if (!wanted) return next();
            const fs = await import("node:fs/promises");
            const path = await import("node:path");
            const photo = path.join(server.config.publicDir, "assets", "img", ...wanted.name.split("/"));
            const names = await fs.readdir(path.dirname(photo)).catch(() => []);
            const file = names.find((f) => path.parse(f).name === path.basename(photo) && /\.(jpe?g|png|webp)$/i.test(f));
            if (!file) return next();
            const { default: sharp } = await import("sharp");
            const image = await resized(sharp, path.join(path.dirname(photo), file), wanted.width).toBuffer();
            res.setHeader("Content-Type", "image/webp");
            res.end(image);
          } catch (err) {
            next(err);
          }
        });
      },
      "astro:build:done": async ({ dir, logger }) => {
        const { default: sharp } = await import("sharp");
        const fs = await import("node:fs/promises");
        const path = await import("node:path");
        const { fileURLToPath } = await import("node:url");
        const out = fileURLToPath(dir);
        let made = 0;
        let photos = 0;
        for (const folder of FOLDERS) {
          const root = path.join(out, "assets", "img", folder);
          const files = await fs.readdir(root, { recursive: true }).catch(() => []);
          for (const rel of files) {
            const src = `/assets/img/${folder}/${rel.split(path.sep).join("/")}`;
            if (!variantPath(src, 1)) continue;
            const file = path.join(root, rel);
            try {
              // Phones save an upright photo on its side with a note to turn it: the page has its size as seen.
              const { width, height, orientation = 1 } = await sharp(file, { failOn: "none" }).metadata();
              const widths = widthsFor((orientation >= 5 ? height : width) ?? 0);
              if (!widths.length) continue;
              photos++;
              for (const w of widths) {
                const target = path.join(out, ...variantPath(src, w).split("/").filter(Boolean));
                await fs.mkdir(path.dirname(target), { recursive: true });
                await fs.writeFile(target, await resized(sharp, file, w).toBuffer());
                made++;
              }
            } catch (err) {
              // One photo must not stop everyone's changes from going live.
              logger.warn(`${src}: ${err.message}`);
            }
          }
        }
        // A copy a page asks for that couldn't be made: the photo itself (browsers look at what's in
        // the file, not at its name). Without it, visitors would see a broken photo.
        const pages = (await fs.readdir(out, { recursive: true })).filter((f) => f.endsWith(".html"));
        const wanted = new Set();
        for (const page of pages) for (const [url] of (await fs.readFile(path.join(out, page), "utf8")).matchAll(/\/assets\/img\/_w\/[\w\-./]+\.webp/g)) wanted.add(url);
        for (const url of wanted) {
          const target = path.join(out, ...url.split("/").filter(Boolean));
          if (await fs.stat(target).catch(() => null)) continue;
          const photo = path.join(out, "assets", "img", ...(variantSource(url)?.name ?? "").split("/"));
          const name = (await fs.readdir(path.dirname(photo)).catch(() => [])).find((f) => path.parse(f).name === path.basename(photo) && /\.(jpe?g|png|webp|gif|avif)$/i.test(f));
          if (!name) {
            logger.warn(`${url}: no photo for it`);
            continue;
          }
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.copyFile(path.join(path.dirname(photo), name), target);
          logger.warn(`${url}: used the photo as it is`);
        }
        logger.info(`${made} smaller WebP copies of ${photos} photos`);
      },
    },
  };
}
