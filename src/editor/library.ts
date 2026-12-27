// The library: the kinds of section that can be added, each with a small drawing. What they are is
// in api/_lib/sections.js, and their design in src/lib/sections/render.ts.
import { PAGE_STRUCTURE, SECTION_TYPES } from "../../api/_lib/sections.js";
import { DRAWN_SECTIONS } from "../lib/sections/render";
import { toElements } from "./draw";
import { dialog, h } from "./ui";

type SectionType = { name: string; about: string; options?: object; pages?: string[]; once?: boolean };
export const TYPES = SECTION_TYPES as unknown as Record<string, SectionType>;

// Drawings, on 120 x 72. Dark, light and accent parts follow the site's colors.
const box = (x: number, y: number, w: number, hgt: number, cls = "card", r = 4) => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${hgt}" rx="${r}"/>`;
const bar = (x: number, y: number, w: number, cls = "line") => box(x, y, w, 3, cls, 1.5);
const heading = (cls = "head") => box(38, 8, 44, 5, cls, 2.5);
const hills = (x: number, y: number, w: number, hgt: number) => `${box(x, y, w, hgt, "photo")}<path class="hill" d="M${x + w * 0.15} ${y + hgt * 0.75}l${w * 0.22}-${hgt * 0.35} ${w * 0.16} ${hgt * 0.2} ${w * 0.12}-${hgt * 0.12} ${w * 0.2} ${hgt * 0.27}z"/>`;
const DRAWINGS: Record<string, string> = {
  text: box(34, 14, 52, 6, "head", 3) + bar(24, 30, 72) + bar(24, 38, 72) + bar(24, 46, 72) + bar(38, 54, 44),
  "text-photo": box(8, 10, 50, 52) + box(15, 19, 32, 5, "head", 2.5) + bar(15, 31, 34) + bar(15, 38, 34) + box(15, 47, 20, 8, "accent", 3) + hills(63, 10, 49, 52),
  cards: heading() + [8, 45, 82].map((x) => box(x, 22, 31, 40) + box(x + 5, 28, 8, 8, "accent", 2) + bar(x + 5, 42, 20, "head") + bar(x + 5, 49, 20) + bar(x + 5, 55, 14)).join(""),
  steps: box(4, 4, 112, 64, "dark", 6) + heading("pale") + bar(26, 33, 68, "faint") + [26, 60, 94].map((x) => `<circle class="gold" cx="${x}" cy="34" r="7"/>` + bar(x - 11, 47, 22, "pale") + bar(x - 9, 54, 18, "faint")).join(""),
  numbers: box(8, 24, 36, 5, "head", 2.5) + bar(8, 36, 34) + bar(8, 43, 26) + [[56, 6], [87, 6], [56, 38], [87, 38]].map(([x, y]) => box(x, y, 27, 28) + `<circle class="ring" cx="${x + 13.5}" cy="${y + 11}" r="6.5"/>` + bar(x + 6, y + 21, 15)).join(""),
  gallery: heading() + hills(8, 20, 66, 22) + hills(8, 45, 31, 20) + hills(42, 45, 32, 20) + hills(77, 20, 35, 45),
  questions: heading() + [22, 37, 52].map((y) => box(20, y, 80, 11) + bar(26, y + 4, 40, "head") + `<path class="plus" d="M91 ${y + 2.5}v6M88 ${y + 5.5}h6"/>`).join(""),
  prices: heading() + [8, 45, 82].map((x, i) => { const on = i === 1; return box(x, on ? 19 : 22, 31, on ? 46 : 40, on ? "accent" : "card") + bar(x + 5, 28, 14, on ? "pale" : "head") + box(x + 5, 34, 17, 8, on ? "gold" : "head", 2) + bar(x + 5, 47, 21, on ? "pale" : "line") + bar(x + 5, 53, 16, on ? "pale" : "line"); }).join(""),
  checklist: heading() + [[14, 24], [64, 24], [14, 39], [64, 39], [14, 54], [64, 54]].map(([x, y]) => `<circle class="accent" cx="${x + 4}" cy="${y + 2}" r="4.5"/><path class="tick" d="M${x + 2} ${y + 2}l1.6 1.6 2.8-3.2"/>` + bar(x + 13, y, 30)).join(""),
  testimonials: heading() + box(22, 20, 76, 44) + `<text class="quote" x="54" y="43">“</text>` + bar(32, 40, 56, "head") + bar(38, 47, 44, "head") + bar(50, 56, 20),
  logos: bar(42, 20, 36) + [10, 37, 64, 91].map((x, i) => box(x, 34, 20, 10, "line", i % 2 ? 5 : 2)).join(""),
  video: heading() + box(18, 19, 84, 47, "accent", 5) + `<circle class="gold" cx="60" cy="42.5" r="9"/><path class="dark" d="M57.5 38l7 4.5-7 4.5z"/>`,
  "contact-form": box(8, 8, 62, 56) + box(14, 14, 26, 5, "head", 2.5) + box(14, 25, 23, 7, "photo", 2) + box(41, 25, 23, 7, "photo", 2) + box(14, 36, 50, 14, "photo", 2) + box(46, 54, 18, 6, "gold", 3) + box(75, 8, 37, 56, "dark") + `<circle class="gold" cx="86" cy="20" r="5"/>` + bar(81, 34, 25, "pale") + bar(81, 42, 25, "pale") + bar(81, 53, 14, "faint"),
  cta: box(8, 22, 104, 28, "card", 6) + box(15, 29, 14, 14, "gold", 4) + box(35, 30, 34, 5, "head", 2.5) + bar(35, 40, 28) + box(82, 30, 23, 11, "accent", 4),
};

/** Ask which kind of section to add to `page`. `present`: the types already added there. */
export function openLibrary(page: string, present: string[], choose: (type: string) => void) {
  const own = PAGE_STRUCTURE[page as keyof typeof PAGE_STRUCTURE];
  const types = DRAWN_SECTIONS.filter((type) => {
    const { pages, once } = TYPES[type];
    return own.sections && (!pages || pages.includes(page)) && !(once && present.includes(type));
  });
  const { close } = dialog("Add a section", [
    h("p", {}, "It starts with example text and only goes live once you've replaced that and clicked Publish."),
    h(
      "div",
      { class: "rr-library" },
      ...types.map((type) => {
        const { name, about } = TYPES[type];
        const drawing = toElements(`<svg class="rr-library__drawing" viewBox="0 0 120 72" aria-hidden="true">${DRAWINGS[type] ?? ""}</svg>`);
        return h(
          "button",
          { class: "rr-library__type", type: "button", "data-type": type, onclick: () => { close(); choose(type); } },
          drawing,
          h("strong", {}, name),
          h("span", {}, about),
        );
      }),
    ),
  ], { wide: true });
}
