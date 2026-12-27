// What the SEO check looks for (health.ts shows it). On its own, without the panel, for the tests.
// Three levels:
//   fix      something search engines or screen readers will miss (empty title, photo without a description),
//            or something added that isn't finished (example text, no Spanish)
//   improve  worth changing (length, the same title on two pages, a hidden page, focus phrase not in the title,
//            a button to a part of a page that was removed)
//   check    may be fine (text that's the same in English and Spanish, a hidden section): "It's fine" hides it on this computer
import { readStructure, unfinished } from "../../api/_lib/structure.js";
import { anchorsOf, siteTarget } from "../lib/links";
import type { PageKey } from "../lib/site";
import type { AllContent } from "./drafts";
import type { Target } from "./goto";
import { LAYOUT, LAYOUT_PREFIX } from "./layout";
import { PAGE_NAMES, type ContentButton, type Lang } from "./model";

export type Level = "fix" | "improve" | "check";
export interface Issue {
  id: string;
  level: Level;
  page: PageKey | "layout" | "site";
  lang?: Lang;
  message: string;
  target: Target;
}

const PAGE_KEYS = Object.keys(PAGE_NAMES) as PageKey[];
const LANGS: Lang[] = ["en", "es"];
const TITLE: [number, number] = [30, 60];
const DESCRIPTION: [number, number] = [70, 155];

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\*\*/g, "").toLowerCase().replace(/\s+/g, " ").trim();
/** Text with at least two real words: numbers, prices and single names don't count as "untranslated". */
const wordy = (s: string) => (s.match(/\p{L}{3,}/gu) ?? []).length >= 2;

/** Every issue in the content. Exported for the tests. */
export function findIssues(all: AllContent): Issue[] {
  const issues: Issue[] = [];
  const add = (level: Level, page: PageKey | "layout", lang: Lang, open: string, id: string, message: string) =>
    issues.push({ id: `${page}:${lang}:${id}`, level, page, lang, message, target: { page, lang, open } });

  // Parts that were added: finished, and still there. The header and footer have only links.
  const anchors = Object.fromEntries(PAGE_KEYS.map((page) => [page, anchorsOf(page, all.pages[page])]));
  for (const page of [...PAGE_KEYS, LAYOUT] as (PageKey | "layout")[]) {
    const c = page === "layout" ? all.layout : all.pages[page];
    const prefix = page === "layout" ? LAYOUT_PREFIX : "";
    const { sections, keys } = readStructure(page, c);
    // One line per section or item and language, not one for each of its texts.
    const listed = new Set<string>();
    for (const p of unfinished(page, c) as { id: string; name: string; key: string; kind: string; lang?: Lang; section?: { id: string; name: string } }[]) {
      const line = `${p.id} ${p.kind} ${p.lang}`;
      if (listed.has(line)) continue;
      listed.add(line);
      const what = p.section?.id === p.id ? `The ${p.section.name} section` : p.section ? `${p.name} in the ${p.section.name} section` : p.name;
      const open = p.kind === "photo" ? "image" : p.kind === "video" ? "section" : "text";
      add("fix", page, p.lang ?? "en", `${open}:${prefix}${p.key}`, `${p.kind}:${p.key}`, `${what} ${UNFINISHED[p.kind]}.`);
    }
    for (const s of sections as { id: string; name: string; hidden: boolean }[]) {
      const title = c.text[`${s.id}.title`]?.en;
      if (s.hidden) add("check", page, "en", `section:${s.id}`, `hidden:${s.id}`, `Hidden section: ${s.name}${title ? ` “${cut(title)}”` : ""}. Visitors don't see it.`);
    }
    for (const [key, { text, link }] of Object.entries(c.buttons ?? {}) as [string, ContentButton][]) {
      const to = keys.buttons.get(key)?.shown === false ? null : siteTarget(link);
      if (to?.anchor && !anchors[to.page].has(to.anchor))
        add("improve", page, "en", `text:${prefix}${key}`, `gone:${key}`, `The button “${cut(text.en)}” goes to a part of the ${PAGE_NAMES[to.page]} page that isn't there any more, so it opens the top of the page.`);
    }
  }

  for (const page of PAGE_KEYS) {
    const c = all.pages[page];
    // Texts and photos of hidden sections and switched-off parts aren't on the website.
    const { keys } = readStructure(page, c);
    const live = (part: "text" | "images") => (Object.entries(c[part]) as [string, any][]).filter(([key]) => keys[part].get(key)?.shown !== false);
    if (c.seo.noindex) add("improve", page, "en", "seo", "noindex", "Hidden from Google: this page isn't in search results.");
    for (const l of LANGS) {
      const length = (v: string, [min, max]: [number, number], what: string, id: string) => {
        const n = v.trim().length;
        if (!n) add("fix", page, l, "seo", id, `${what} is empty.`);
        else if (n > max) add("improve", page, l, "seo", id, `${what} is ${n} characters; Google shows about ${max}.`);
        else if (n < min) add("improve", page, l, "seo", id, `${what} is short (${n} characters); aim for ${min}–${max}.`);
      };
      length(c.seo.title[l], TITLE, "SEO title", "title");
      length(c.seo.description[l], DESCRIPTION, "Meta description", "description");

      const focus = norm(c.seo.focus[l]);
      if (focus && !norm(c.seo.title[l]).includes(focus)) add("improve", page, l, "seo", "focus-title", `Focus phrase "${c.seo.focus[l]}" isn't in the SEO title.`);
      if (focus && !norm(c.seo.description[l]).includes(focus)) add("check", page, l, "seo", "focus-description", `Focus phrase "${c.seo.focus[l]}" isn't in the meta description.`);

      if (c.seo.schema_override?.[l]?.trim())
        add("check", page, l, "schema", "schema-override", "Structured data is edited by hand, so changes to the business details or this page's text don't reach it.");

      for (const [key, img] of live("images")) {
        if (!img.alt[l].trim()) add("fix", page, l, `image:${key}`, `alt:${key}`, "A photo has no description (alt text).");
      }
      for (const [key, text] of live("text")) {
        if (l === "es" && text.en === text.es && wordy(text.en)) add("check", page, l, `text:${key}`, `same:${key}`, `Same in English and Spanish: "${cut(text.es)}"`);
      }
    }
    for (const [key, img] of live("images")) {
      if (img.alt.en.trim() && img.alt.en === img.alt.es && wordy(img.alt.en)) add("check", page, "es", `image:${key}`, `same-alt:${key}`, `Photo description is the same in English and Spanish: "${cut(img.alt.es)}"`);
    }
  }

  // The same title or description on two pages: Google may treat them as the same page.
  for (const l of LANGS) {
    for (const field of ["title", "description"] as const) {
      const seen = new Map<string, PageKey>();
      for (const page of PAGE_KEYS) {
        const v = norm(all.pages[page].seo[field][l]);
        if (!v) continue;
        const first = seen.get(v);
        if (first) add("improve", page, l, "seo", `dup-${field}`, `Same ${field === "title" ? "SEO title" : "meta description"} as the ${PAGE_NAMES[first]} page.`);
        else seen.set(v, page);
      }
    }
  }

  // Business settings.
  const s = all.settings;
  const site = (level: Level, id: string, message: string) =>
    issues.push({ id: `site:${id}`, level, page: "site", message, target: { page: "home", lang: "en", open: "business" } });
  const profiles = Object.values(s.social).filter(Boolean).length;
  if (profiles < 2) site("improve", "social", "Add your social profiles in Business settings: they help Google connect them to your business.");
  if (!s.social.google_business) site("check", "gbp", "No Google Business Profile link in Business settings. Add it if you have one.");
  if (!s.founder.linkedin) site("check", "founder-linkedin", "No personal LinkedIn for the founder in Business settings.");
  return issues;
}

/** What `unfinished` finds in something added, in words. */
const UNFINISHED: Record<string, string> = {
  starter: "still has the example text", empty: "has no text in this language", photo: "needs a photo", video: "needs a video", missing: "is incomplete",
};

const cut = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
