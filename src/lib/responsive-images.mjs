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

const resized = (sharp, file, w) => sharp(file).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: WEBP_QUALITY });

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
            const { width } = await sharp(file).metadata();
            const widths = widthsFor(width ?? 0);
            if (!widths.length) continue;
            photos++;
            for (const w of widths) {
              const target = path.join(out, ...variantPath(src, w).split("/").filter(Boolean));
              await fs.mkdir(path.dirname(target), { recursive: true });
              await resized(sharp, file, w).toFile(target);
              made++;
            }
          }
        }
        logger.info(`${made} smaller WebP copies of ${photos} photos`);
      },
    },
  };
}
