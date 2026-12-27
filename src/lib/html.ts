// The building blocks of the pages as HTML: one text, photo or button of a content file, marked
// for the site editor (data-edit...). The components Text, Img and Button use these, and so does
// everything an editor can add (src/lib/sections/render.ts), which is also drawn in the browser.
import { icon } from "./icons";
import { srcsetFor } from "./photo-sizes.mjs";
import type { Pieces } from "./pieces";
import { brandHtml } from "./text";

export type Attrs = Record<string, unknown>;

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" };
export const escapeHtml = (s: string) => s.replace(/[&<>'"]/g, (ch) => ESCAPES[ch]);
const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/** ` name="value"` for each attribute. true gives just the name; undefined, null and false leave it out. */
export function attrs(all: Attrs): string {
  return Object.entries(all)
    .filter(([, value]) => value !== undefined && value !== null && value !== false)
    .map(([name, value]) => (value === true || value === "" ? ` ${name}` : ` ${name}="${escapeAttr(String(value))}"`))
    .join("");
}

/** One text. as: the element (default span). brand: the "&" in the serif font, as in the business name. */
export function drawText(c: Pieces, key: string, { as = "span", brand = false, ...rest }: Attrs & { as?: string; brand?: boolean } = {}): string {
  const marks = attrs({ ...rest, "data-edit": c.prefix + key, "data-brand": brand });
  return `<${as}${marks}>${brand ? brandHtml(c.text(key)) : c.html(key)}</${as}>`;
}

/**
 * One photo: file, size, crop position and alt text. Photos get a srcset of smaller WebP copies;
 * sizes says how wide the photo shows at each screen size, so the browser picks one.
 */
export function drawImage(c: Pieces, key: string, { sizes = "(max-width: 960px) 100vw, 50vw", ...rest }: Attrs & { sizes?: string } = {}): string {
  const img = c.image(key);
  const srcset = srcsetFor(img.src, img.width);
  const own = attrs({
    src: img.src,
    alt: img.alt,
    width: img.width,
    height: img.height,
    srcset,
    sizes: srcset ? sizes : undefined,
    style: img.position ? `object-position:${img.position}` : undefined,
    "data-edit-image": c.prefix + key,
    ...rest,
  });
  return `<img${own}>`;
}

/**
 * One button or "Learn more" link: its text and where it goes. arrow: after the text (default yes).
 * context: for a short label like "Learn More", what it's about. Screen readers and search engines
 * read it but it isn't shown ("Learn More: Strategic Audits"); the editor changes only the label.
 */
export function drawButton(c: Pieces, key: string, { class: cls, arrow = true, context }: { class: string; arrow?: boolean; context?: string }): string {
  const b = c.button(key);
  const about = context?.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  const own = attrs({ class: cls, href: b.href, target: b.newTab ? "_blank" : undefined, rel: b.newTab ? "noopener" : undefined, "data-edit-button": c.prefix + key });
  return `<a${own}><span data-button-text>${escapeHtml(b.text)}</span>${about ? `<span class="sr-only">: ${escapeHtml(about)}</span>` : ""}${arrow ? ` ${icon("arrow")}` : ""}</a>`;
}
