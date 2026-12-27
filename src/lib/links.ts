// Button links as stored in the content files, shared by the pages and the site editor:
//   "contact"               a page of this site (the Spanish page links to the Spanish version)
//   "services#website"      a section of a page
//   "https://…", "mailto:…", "tel:…"   anywhere else (opens in a new tab, except mailto/tel)
import { readStructure } from "../../api/_lib/structure.js";
import { PAGES, url, type Lang, type PageKey } from "./site";

const EXTERNAL = /^(https?:\/\/|mailto:|tel:)/i;
const INTERNAL = /^([a-z]+)(?:#([a-z0-9-]+))?$/;

export const isExternal = (link: string) => EXTERNAL.test(link);
export const opensNewTab = (link: string) => /^https?:\/\//i.test(link);

/** A link the site accepts (the server checks the same rules in api/_lib/content.js). */
export function isValidLink(link: string): boolean {
  if (siteTarget(link)) return true;
  if (/^mailto:[^\s@<>"]+@[^\s@<>"]+$/i.test(link) || /^tel:\+?[0-9 ().-]{3,30}$/i.test(link)) return true;
  try {
    const url = new URL(link);
    // new URL() forgives "https:/example.com"; isExternal() and the pages don't.
    return /^https?:\/\//i.test(link) && url.hostname.includes(".") && !/[\s<>"]/.test(link);
  } catch {
    return false;
  }
}

/** The page and section of a site link, or null for a web address (or a link that isn't valid). */
export function siteTarget(link: string): { page: PageKey; anchor: string } | null {
  const m = INTERNAL.exec(link);
  return m && Object.hasOwn(PAGES, m[1]) ? { page: m[1] as PageKey, anchor: m[2] ?? "" } : null;
}

/** The href for a link on `page` in `lang`. A section of the same page is just "#section". */
export function resolveLink(link: string, lang: Lang, page: string): string {
  if (isExternal(link)) return link;
  const target = siteTarget(link);
  if (!target) throw new Error(`Invalid button link "${link}"`);
  if (target.page === page && target.anchor) return `#${target.anchor}`;
  return url(lang, target.page, target.anchor);
}

/** Parts of the pages that always have the same address. */
const FIXED_ANCHORS: Record<PageKey, string[]> = {
  home: ["services", "get-in-touch"], about: ["get-in-touch"], services: ["get-in-touch"], pricing: ["get-in-touch"], faqs: [], contact: ["contact-form", "consult"],
};

/** Every section and item of a page a link can go to, as visitors see it: without the hidden sections. */
export function anchorsOf(page: PageKey, content: object): Set<string> {
  const { sections, owners } = readStructure(page, content);
  const items = [...owners.values()].filter((o) => (o.type === "service" || o.type === "plan") && !o.hidden).map((o) => o.builtin?.anchor ?? o.id);
  return new Set([...FIXED_ANCHORS[page], ...sections.filter((s) => !s.hidden).map((s) => s.id), ...items]);
}
