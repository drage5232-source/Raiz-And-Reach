// Whole sections: a "+" between all sections of the page, and on every added one buttons to move,
// duplicate, hide, set up and delete it. Like the items' buttons (items.ts) they lie over the page.
// The page's own sections stay where they are; the added ones are drawn between them.
import { MAX_ADDED_SECTIONS, PAGE_STRUCTURE, SECTION_TYPES } from "../../api/_lib/sections.js";
import { duplicateSection, newId, readStructure } from "../../api/_lib/structure.js";
import { siteTarget } from "../lib/links";
import type { AddedSectionItem, Content } from "../lib/pieces";
import { drawSection } from "../lib/sections/render";
import { finishButtonEditing } from "./buttons";
import { bin, changeStructure, point, replacePage, settle, skeleton, toElements } from "./draw";
import type { Editor } from "./editor";
import { readLayout } from "../lib/pieces";
import { splitContent, type LayoutContent } from "./layout";
import { openLibrary, TYPES } from "./library";
import type { SequenceChange } from "./model";
import { closeOptions, openOptions, type OptionDefs } from "./options";
import { editText, finishTextEditing } from "./text";
import { closePanel, confirmDialog, h, root, toast } from "./ui";

interface Bar {
  section: AddedSectionItem;
  target: HTMLElement;
  el: HTMLElement;
}
interface Slot {
  target: HTMLElement;
  el: HTMLElement;
}

let ed: Editor;
let main: HTMLElement;
/** The page's own sections, by id. Empty if the page isn't as expected: then sections can't be added. */
const own = new Map<string, HTMLElement>();
let order: string[] = [];
let bars: Bar[] = [];
let slots: Slot[] = [];
const layer = h("div", { class: "rr-items rr-sections" });

export function startSections(editor: Editor) {
  ed = editor;
  main = document.getElementById("main")!;
  const ids: string[] = PAGE_STRUCTURE[ed.page as keyof typeof PAGE_STRUCTURE].sections ?? [];
  const found = [...main.children].filter((el): el is HTMLElement => el.tagName === "SECTION" && !el.classList.contains("added"));
  if (found.length === ids.length) ids.forEach((id, i) => own.set(id, found[i]));
  root.prepend(layer);
  document.addEventListener("pointerover", (e) => showFor(e.target as Element | null));
  document.documentElement.addEventListener("pointerleave", () => showFor(null));
  // A video section without a video yet: a click on it asks for the address.
  document.addEventListener("click", (e) => {
    const section = (e.target as Element | null)?.closest?.(".video--empty")?.closest(".added");
    if (section) settings(section.id, ".video-frame");
  });
}

export const sectionEl = (id: string) => own.get(id) ?? (document.getElementById(id) as HTMLElement | null);

/** Put the added sections on the page as they are in the content: drawn, in their place, hidden ones faded. */
export function syncSections(c: Content, structure: any, fill: (scope: ParentNode) => void) {
  if (!own.size) return;
  order = structure.order;
  const sections: AddedSectionItem[] = structure.sections;
  for (const el of [...main.querySelectorAll(":scope > .added")]) if (!order.includes(el.id)) el.remove();
  const layout = readLayout(splitContent(ed.current).layout as LayoutContent, ed.lang);
  let last: Element | null = null;
  for (const id of order) {
    const section = sections.find((s) => s.id === id);
    let el = sectionEl(id);
    if (section) {
      const drawn = toElements(drawSection(c, id, layout, { showHidden: true }));
      if (!el || skeleton(el) !== skeleton(drawn.firstElementChild!)) {
        settle(drawn);
        fill(drawn);
        const next = drawn.firstElementChild as HTMLElement;
        el?.remove();
        el = next;
      }
      el.classList.toggle("rr-hidden", section.hidden);
      // Only added ones are ever moved: a form in the page's own sections would load again.
      if (last && last.nextElementSibling !== el) last.after(el);
    }
    last = el;
  }
  build(sections);
}

// --- The buttons ------------------------------------------------------------------------------

/** What people call a section: its heading. */
const headingOf = (el: Element | null) => (el?.querySelector("h1, h2")?.textContent ?? "").replace(/\s+/g, " ").trim();

function build(sections: AddedSectionItem[]) {
  const focused = focusSpot();
  layer.replaceChildren();
  const full = sections.length >= MAX_ADDED_SECTIONS;
  bars = [];
  slots = [];
  for (const id of order) {
    const target = sectionEl(id);
    if (!target) continue;
    const section = sections.find((s) => s.id === id);
    if (section) {
      const bar = { section, target, el: barFor(section) };
      bars.push(bar);
      layer.append(bar.el);
    }
    const name = headingOf(target);
    const el = h(
      "button",
      {
        class: "rr-slot", type: "button", "data-after": id, disabled: full,
        "aria-label": `Add section${name ? ` after “${name}”` : ""}`,
        title: full ? `A page can have up to ${MAX_ADDED_SECTIONS} added sections` : undefined,
        onclick: () => choose(id),
      },
      h("span", { class: "rr-slot__pill" }, h("span", { class: "rr-slot__plus" }, "+"), h("span", { class: "rr-slot__label" }, "Add section")),
    );
    slots.push({ target, el });
    layer.append(el);
  }
  if (focused) focusOn(focused.id, focused.what);
}

function barFor(section: AddedSectionItem): HTMLElement {
  const { id, hidden, type } = section;
  const { name, once } = TYPES[type];
  const at = order.indexOf(id);
  const button = (what: string, text: string | Node, title: string, onclick: () => void, disabled = false) =>
    h("button", { class: "rr-item__btn", type: "button", "data-do": what, title, "aria-label": `${name} section: ${title}`, disabled, onclick }, text);
  return h(
    "div",
    { class: `rr-item rr-section${hidden ? " rr-section--hidden" : ""}`, role: "group", "aria-label": `${name} section`, "data-section": id },
    h("span", { class: "rr-section__name" }, hidden ? `${name} · hidden` : name),
    button("up", "↑", "Move up", () => move(id, -1), at <= 1),
    button("down", "↓", "Move down", () => move(id, 1), at === order.length - 1),
    once ? null : button("duplicate", "Duplicate", "Duplicate", () => duplicate(id), order.length - own.size >= MAX_ADDED_SECTIONS),
    button("hide", hidden ? "Show" : "Hide", hidden ? "Show on the website again" : "Hide from the website, but keep it here", () => hide(section)),
    "options" in TYPES[type] ? button("settings", "Settings", "Settings", () => settings(id)) : null,
    button("delete", bin(), "Delete", () => remove(id)),
  );
}

/** Put every button at its section. `taken`: the "+ Add" buttons of lists; a "+" that would touch one goes beside it. */
export function placeSections(taken: DOMRect[]) {
  const { scrollX, scrollY } = window;
  const width = document.documentElement.clientWidth;
  for (const { target, el } of bars) {
    const r = target.getBoundingClientRect();
    el.style.left = `${r.right - el.offsetWidth - 14 + scrollX}px`;
    el.style.top = `${r.top + 14 + scrollY}px`;
  }
  for (const { target, el } of slots) {
    const half = 18;
    let y = target.getBoundingClientRect().bottom;
    const near = taken.find((t) => t.top < y + half + 4 && t.bottom > y - half - 4 && t.left < width / 2 + half && t.right > width / 2 - half);
    if (near) y = (near.top + near.bottom) / 2;
    el.classList.toggle("rr-slot--beside", Boolean(near));
    if (near) el.style.setProperty("--x", `${near.right + 10}px`);
    el.style.left = `${scrollX}px`;
    el.style.width = `${width}px`;
    el.style.top = `${y - half + scrollY}px`;
  }
}

let hiding = 0;
function showFor(el: Element | null) {
  if (el && layer.contains(el)) return clearTimeout(hiding);
  // Over the items' buttons: they belong to the section that is shown already.
  if (el && root.contains(el) && el.closest(".rr-items")) return clearTimeout(hiding);
  clearTimeout(hiding);
  const under = el?.closest(".added");
  const show = () => bars.forEach((b) => b.el.classList.toggle("is-on", b.target === under));
  if (bars.some((b) => b.el.classList.contains("is-on") && b.target !== under)) hiding = window.setTimeout(show, 300);
  else show();
}

function focusSpot(): { id: string; what: string } | null {
  const el = document.activeElement as HTMLElement | null;
  const id = el && layer.contains(el) ? el.closest<HTMLElement>("[data-section]")?.dataset.section : undefined;
  return id && el!.dataset.do ? { id, what: el!.dataset.do! } : null;
}

function focusOn(id: string, what: string) {
  const bar = bars.find((b) => b.section.id === id)?.el;
  (bar?.querySelector<HTMLButtonElement>(`[data-do="${what}"]:not(:disabled)`) ?? bar?.querySelector<HTMLButtonElement>("button:not(:disabled)"))?.focus({ preventScroll: true });
}

// --- What they do -----------------------------------------------------------------------------

const change = (sections: SequenceChange, group?: string) => changeStructure(ed, { sections }, group);

function choose(after: string) {
  finishTextEditing();
  finishButtonEditing(true);
  closeOptions();
  closePanel();
  openLibrary(ed.page, bars.map((b) => b.section.type), (type) => {
    const id = newId("s");
    try {
      change({ add: [{ id, type }], order: order.flatMap((x) => (x === after ? [x, id] : [x])) });
    } catch (err) {
      return ed.handleError(err);
    }
    show(id);
    // Ready to type: the heading, with the starter text selected.
    const own = `[data-edit^="${id}"]`;
    const first = sectionEl(id)?.querySelector<HTMLElement>(`h2 ${own}`) ?? sectionEl(id)?.querySelector<HTMLElement>(own);
    if (first) editText(first);
  });
}

/** Bring a section into view, and mark it. */
function show(id: string) {
  const el = sectionEl(id);
  point(el);
  bars.forEach((b) => b.el.classList.toggle("is-on", b.section.id === id));
}

function move(id: string, by: -1 | 1) {
  closeOptions();
  const next = [...order];
  const from = next.indexOf(id);
  next.splice(from, 1);
  next.splice(from + by, 0, id);
  change({ order: next, moved: true });
  show(id);
}

function duplicate(id: string) {
  closeOptions();
  finishTextEditing();
  finishButtonEditing(true);
  try {
    const copy = duplicateSection(ed.page, splitContent(ed.current).page, id);
    replacePage(ed, copy.content);
    show(copy.id);
    toast("Section duplicated, right under the first one.");
  } catch (err) {
    ed.handleError(err);
  }
}

function hide({ id, hidden }: AddedSectionItem) {
  closeOptions();
  change({ set: { [id]: { hidden: !hidden } } });
  toast(hidden ? "The section is shown again." : "Hidden: visitors won't see it once you publish. You can keep working on it here.");
}

/** Buttons on this page that go to a section. */
const buttonsTo = (id: string) =>
  Object.values(ed.current.buttons).filter(({ link }) => {
    const target = siteTarget(link);
    return target?.page === ed.page && target.anchor === id;
  });

async function remove(id: string) {
  closeOptions();
  closePanel(); // it may show a photo of this section
  finishTextEditing();
  finishButtonEditing(true);
  const linked = buttonsTo(id);
  if (linked.length) {
    const ok = await confirmDialog({
      title: "Delete this section?",
      body: [`A button on this page goes to it: “${linked[0].text[ed.lang]}”. After deleting, that button takes visitors to the top of the page until you change where it goes.`],
      confirm: "Delete section",
      danger: true,
    });
    if (!ok) return;
  }
  const at = order.indexOf(id);
  const keyboard = focusSpot() !== null;
  change({ remove: [id] });
  if (keyboard) slots[at - 1]?.el.focus({ preventScroll: true });
  toast("Section deleted. Undo brings it back.");
}

/** Bring a section into view, and ask for its video if that is still missing. */
export function openSection(id: string) {
  show(id);
  if (sectionEl(id)?.querySelector(".video--empty")) settings(id, ".video-frame");
}

/** at: the part of the section to open them at, instead of its buttons. */
function settings(id: string, at?: string) {
  finishTextEditing();
  finishButtonEditing(true);
  const section = () => bars.find((b) => b.section.id === id)?.section;
  const type = section()?.type;
  if (!type) return;
  openOptions({
    id,
    label: `${TYPES[type].name} section settings`,
    defs: (SECTION_TYPES as unknown as Record<string, { options?: OptionDefs }>)[type].options ?? {},
    now: () => section()?.options,
    near: () => (at ? sectionEl(id)?.querySelector(at) ?? undefined : bars.find((b) => b.section.id === id)?.el),
    set: (options, group) => changeStructure(ed, { sections: { set: { [id]: { options } } }, ...(options.style === "colors" ? withColors(id) : {}) }, group),
    closed: () => focusOn(id, "settings"),
  });
}

/** "Colors" for cards that are all still white: give them some, so the choice shows. */
function withColors(id: string): { lists?: Record<string, SequenceChange> } {
  const name = `${id}.cards`;
  const cards = readStructure(ed.page, ed.current).lists.get(name)?.items ?? [];
  if (cards.some((card) => card.options.tone !== "plain")) return {};
  const tones = ["green", "plain", "gold"];
  return { lists: { [name]: { set: Object.fromEntries(cards.map((card, i) => [card.id, { tone: tones[i % 3] }])) } } };
}

/** The added sections a button can go to, by their heading. */
export const sectionTargets = (): [link: string, label: string][] =>
  bars.filter((b) => !b.section.hidden).map(({ section, target }) => [`${ed.page}#${section.id}`, `${headingOf(target) || TYPES[section.type].name}`]);
