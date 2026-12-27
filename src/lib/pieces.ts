// One content file in one language, the way everything that draws it reads it: the pages, the
// structured data, and the editor (which holds a draft). So it takes the content as an argument and
// doesn't import any: src/lib/content.ts has the published files.
import { readStructure } from "../../api/_lib/structure.js";
import type { LayoutContentFile, Localized, PageContentFile } from "./content";
import { LAYOUT_PREFIX } from "./layout-key";
import { opensNewTab, resolveLink } from "./links";
import type { Lang, PageKey } from "./site";
import { textToHtml } from "./text";

/** An item of a list, such as a question or a price card (api/_lib/sections.js defines them). */
export interface Item {
  /** Its texts, photos and buttons are under "<id>.<field>", or the id itself for a one-part item. */
  id: string;
  /** Key in ITEM_TYPES. */
  type: string;
  /** The list it is in, e.g. "faqs" or "plan1.lines". */
  list: string;
  options: Record<string, any>;
  /** The section or item its list is in; null for the page's own lists. */
  parent: Item | AddedSectionItem | null;
  /** How it was designed, for the items the site came with. */
  builtin?: { id: string; anchor?: string; also?: string[]; page?: PageKey; menu?: string };
}
/** A section an editor added. */
export interface AddedSectionItem {
  id: string;
  /** Key in SECTION_TYPES. */
  type: string;
  options: Record<string, any>;
  hidden: boolean;
}

/** A content file's text, photos, buttons and lists. Missing entries fail the build instead of rendering blank. */
function pieces(data: LayoutContentFile, file: string, name: string, lang: Lang, prefix: string) {
  const structure = readStructure(file, data);
  const pick = (value: Localized | undefined, where: string) => {
    const s = value?.[lang];
    if (s === undefined) throw new Error(`Missing ${lang} content for ${name}: ${where}`);
    return s;
  };
  const text = (key: string) => pick(data.text[key], `text "${key}"`);
  return {
    lang,
    /** Put before a key in data-edit, so the editor knows which file it belongs to. */
    prefix,
    pick,
    text,
    html: (key: string) => textToHtml(text(key)),
    image(key: string) {
      const img = data.images[key];
      if (!img) throw new Error(`Missing image for ${name}: "${key}"`);
      return { ...img, alt: pick(img.alt, `image "${key}" alt`) };
    },
    button(key: string) {
      const b = data.buttons[key];
      if (!b) throw new Error(`Missing button for ${name}: "${key}"`);
      return { text: pick(b.text, `button "${key}"`), href: resolveLink(b.link, lang, file), newTab: opensNewTab(b.link) };
    },
    /** Every section's id in page order, the added ones included. */
    order: structure.order,
    /** The sections an editor added. */
    sections: structure.sections as AddedSectionItem[],
    /** The items of a list, in order. */
    list(key: string): Item[] {
      const list = structure.lists.get(key);
      if (!list) throw new Error(`Unknown list for ${name}: "${key}"`);
      return list.items;
    },
  };
}

/** What draws text, photos, buttons and lists: a page's content, or the header and footer's. */
export type Pieces = ReturnType<typeof pieces>;

/** A page's content in one language. */
export function readPage(data: PageContentFile, page: PageKey, lang: Lang) {
  const p = pieces(data, page, page, lang, "");
  return {
    ...p,
    page,
    title: p.pick(data.seo.title, "seo.title"),
    description: p.pick(data.seo.description, "seo.description"),
  };
}

export type Content = ReturnType<typeof readPage>;

/** The header and footer's content in one language. */
export const readLayout = (data: LayoutContentFile, lang: Lang): Pieces => pieces(data, "layout", "the header and footer", lang, LAYOUT_PREFIX);
