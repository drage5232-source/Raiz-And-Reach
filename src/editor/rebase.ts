// While a save is on its way the editor goes on working. When the answer comes, what changed since
// is put on top of what the server now has, so nothing typed or added in those seconds gets lost.
import { applyStructure } from "../../api/_lib/structure.js";
import { isEmptyPatch, LAYOUT, mergeLayout, splitContent, splitPatch } from "./layout";
import { diff, type ImageChange, type PageContent, type Patch } from "./model";

/** `base`, with everything on top that changed between `sent` and `now`. */
export function rebase(page: string, base: PageContent, sent: PageContent, now: PageContent): PageContent {
  const { patch } = diff(sent, now, page);
  if (isEmptyPatch(patch)) return base;
  const parts = splitPatch(patch);
  const files = splitContent(base);
  try {
    return mergeLayout(put(page, files.page, parts.page), put(LAYOUT, files.layout, parts.layout));
  } catch {
    // It doesn't fit any more (a list that is full now): keep the editor's version. The next save tells.
    return now;
  }
}

/** Whether someone else's changes came back with a save (more than the server tidying up spaces). */
export function othersChanged(page: string, sent: PageContent, base: PageContent): boolean {
  const plain = (c: PageContent): PageContent => JSON.parse(JSON.stringify(c, (_, v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : v)));
  return !isEmptyPatch(diff(plain(sent), plain(base), page).patch);
}

/** Put a change in a page's (or the header and footer's) content, as the server does but without its checks. */
function put(name: string, content: any, patch: Patch): any {
  const out = applyStructure(name, content, patch).content;
  // A part that isn't there was deleted by someone else meanwhile.
  for (const [key, change] of Object.entries(patch.text ?? {})) if (out.text[key]) Object.assign(out.text[key], change);
  for (const [key, { alt, ...change }] of Object.entries<ImageChange>(patch.images ?? {})) {
    const img = out.images[key];
    if (!img) continue;
    Object.assign(img, change);
    if (img.position === null) delete img.position;
    Object.assign(img.alt, alt);
  }
  for (const [key, { text, ...change }] of Object.entries(patch.buttons ?? {})) {
    if (!out.buttons[key]) continue;
    Object.assign(out.buttons[key], change);
    Object.assign(out.buttons[key].text, text);
  }
  for (const [field, change] of Object.entries(patch.seo ?? {})) out.seo[field] = typeof change === "object" ? { ...out.seo[field], ...change } : change;
  return out;
}
