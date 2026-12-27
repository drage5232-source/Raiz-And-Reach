// Which smaller copies of a photo exist, and their addresses. src/lib/responsive-images.mjs makes
// them; the pages and the editor list them in srcset, from the width in the content file.
// On its own, without that file's Node code, because the editor uses it in the browser too.
//   /assets/img/photos/x.jpg -> /assets/img/_w/photos/x-800.webp

export const WIDTHS = [320, 480, 640, 800, 1200, 1600, 2400];
const SOURCE = /^\/assets\/img\/((?:photos|uploads)\/[\w\-./]+)\.(jpe?g|png|webp)$/i;

/** The widths made for a photo this wide (always including its own width), or [] for none. */
export function widthsFor(width) {
  if (!Number.isInteger(width) || width <= WIDTHS[0]) return [];
  return [...WIDTHS.filter((w) => w < width), width];
}

/** Address of the copy of `src` at width `w`, or null when `src` isn't a photo that gets copies. */
export function variantPath(src, w) {
  const m = SOURCE.exec(src);
  if (!m || src.includes("..")) return null;
  return `/assets/img/_w/${m[1]}-${w}.webp`;
}

/** srcset for a photo, or undefined when it has no smaller copies. */
export function srcsetFor(src, width) {
  const widths = widthsFor(width);
  if (!widths.length || !variantPath(src, widths[0])) return undefined;
  return widths.map((w) => `${variantPath(src, w)} ${w}w`).join(", ");
}
