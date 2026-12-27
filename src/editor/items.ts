// The lists on the page (questions, cards, plans, photos...): "+ Add" at the end of each, and on
// every item buttons to move it, change its icon or other options, and delete it. The buttons lie
// over the page, not in it: the page stays exactly what the build makes, and is redrawn by the same
// code (src/lib/sections/render.ts) whenever a list changes.
import { newId, readStructure } from "../../api/_lib/structure.js";
import { readLayout, readPage, type AddedSectionItem, type Item, type Pieces } from "../lib/pieces";
import { drawList } from "../lib/sections/render";
import type { PageKey } from "../lib/site";
import { editButton, finishButtonEditing } from "./buttons";
import { bin, changeStructure, point, settle, skeletons, toElements } from "./draw";
import type { Editor } from "./editor";
import { openPhoto } from "./images";
import { LAYOUT, LAYOUT_PREFIX, splitContent } from "./layout";
import type { SequenceChange } from "./model";
import { closeOptions, itemOptions, openOptions, optionsLabel } from "./options";
import { placeSections, sectionEl, startSections, syncSections } from "./sections";
import { syncMenu } from "./services";
import { editText, finishTextEditing } from "./text";
import { closePanel, h, root, toast } from "./ui";

/** Where each list is on the page. `small`: lines of text, with their buttons beside them. */
interface Place {
  selector: string;
  upDown?: boolean;
  small?: boolean;
  /** Lines in columns: their buttons go at the end of the line, not over the next column. */
  inside?: boolean;
  /** Put their buttons right after this part of the line. */
  after?: string;
}
const PLACES: Record<string, Place> = {
  cards: { selector: ".bento" },
  values: { selector: ".values" },
  photos: { selector: ".roots-gallery" },
  stats: { selector: ".stats" },
  features: { selector: ".features" },
  services: { selector: ".service-list", upDown: true },
  steps: { selector: ".steps" },
  plans: { selector: ".pricing" },
  faqs: { selector: ".faq-list", upDown: true },
  hours: { selector: ".hours", upDown: true, small: true },
  // On every page:
  "layout:footer_company": { selector: ".footer-links .footer-col:nth-child(1) ul", upDown: true, small: true, after: "a" },
  "layout:footer_links": { selector: ".footer-links .footer-col:nth-child(2) ul", upDown: true, small: true, after: "a" },
  // Inside an item:
  lines: { selector: ".price-card__incl ul", upDown: true, small: true },
  paragraphs: { selector: ".faq-a__inner", upDown: true, small: true },
};
/** The same for the lists of an added section. */
const SECTION_PLACES: Record<string, Place> = {
  paragraphs: { selector: ".text-block__body, .consult-feature__text", upDown: true, small: true },
  cards: { selector: ".features" },
  steps: { selector: ".steps" },
  stats: { selector: ".stats" },
  photos: { selector: ".roots-gallery" },
  plans: { selector: ".pricing" },
  lines: { selector: ".checklist", upDown: true, small: true, inside: true },
  quotes: { selector: ".quotes" },
  logos: { selector: ".logo-row" },
  questions: { selector: ".faq-list", upDown: true },
};
/** The page's own element, not one like it in an added section. */
const ownEl = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].find((el) => !el.closest(".added"));
/** The full circle of a number's ring (see .stat__ring in styles.css). */
const RING = 402;
/** How long an item's buttons stay after the mouse leaves it, to get to them. */
const LINGER = 300;

interface List {
  name: string;
  place: Place;
  def: { min: number; max: number };
  type: string;
  /** What an item is called: "Question". */
  label: string;
  items: Item[];
  /** Its items are the children of this. */
  el: HTMLElement;
  add?: HTMLButtonElement;
}
interface Bar {
  item: Item;
  list: List;
  target: HTMLElement;
  el: HTMLElement;
}

let ed: Editor;
let lists: List[] = [];
let bars: Bar[] = [];
let drawn = "";
const layer = h("div", { class: "rr-items" });
const moved = new ResizeObserver(() => placeSoon());

export function startItems(editor: Editor) {
  ed = editor;
  startSections(ed);
  // Before the toolbar, so the Tab key comes here first.
  root.prepend(layer);
  document.addEventListener("pointerover", (e) => showFor(e.target as Element | null));
  document.documentElement.addEventListener("pointerleave", () => showFor(null));
  window.addEventListener("resize", placeSoon);
  // A longer text moves what is under it, also when the section stays as high (beside a photo).
  document.addEventListener("input", placeSoon);
  // Cards that fade in or lift up under the mouse aren't in their place until that ends.
  document.addEventListener("animationend", placeSoon);
  document.addEventListener("transitionend", (e) => { if (e.propertyName === "transform") placeSoon(); });
}

// --- Keeping the page in step with the content ------------------------------------------------

/** What the page's sections and lists look like, apart from texts and photos: when it changes, they're redrawn. */
const shapeOf = (structure: any) =>
  JSON.stringify([
    structure.order,
    structure.sections.map((s: AddedSectionItem) => [s.id, s.options, s.hidden]),
    [...structure.lists].map(([name, l]) => [name, l.items.map((i: Item) => [i.id, i.options])]),
  ]);

/**
 * Redraw the added sections and the lists that aren't on the page as they are in the content: after adding, moving or
 * deleting, Undo, a restore, or when a saved draft isn't live yet. `fill` puts in the draft's
 * photos and links before anything is shown.
 */
export function syncItems(fill: (scope: ParentNode) => void) {
  const { layout } = splitContent(ed.current);
  const structure = readStructure(ed.page, ed.current);
  const shared = readStructure(LAYOUT, layout);
  const shape = shapeOf(structure) + shapeOf(shared);
  if (shape === drawn) return placeSoon();
  // Nothing may be in the middle of being edited while its element is replaced.
  finishTextEditing();
  finishButtonEditing(true);
  drawn = shape;
  const c = readPage(ed.current, ed.page as PageKey, ed.lang);
  syncSections(c, structure, fill);
  // The page's own lists, and the footer's.
  const redraw = (content: Pieces, all: Map<string, any>, prefix = "") => {
    for (const [name, list] of all) {
      if (list.parent) continue;
      const place = PLACES[prefix + name];
      const el = place && ownEl(place.selector);
      if (!el) continue;
      const next = toElements(drawList(content, name));
      if (skeletons(next) === skeletons(el)) continue;
      settle(next);
      fill(next);
      el.replaceChildren(next);
    }
  };
  redraw(c, structure.lists);
  redraw(readLayout(layout, ed.lang), shared.lists, LAYOUT_PREFIX);
  syncMenu(fill);
  build(new Map([...structure.lists, ...[...shared.lists].map(([name, list]): [string, any] => [LAYOUT_PREFIX + name, list])]));
}

/** Fill each number's ring up to its number, also while it's being changed. */
export function drawRings() {
  for (const stats of lists.filter((l) => l.type === "stat"))
    stats.items.forEach((item, i) => {
      const bar = stats.el.children[i]?.querySelector<SVGElement>(".bar");
      const n = item.options.full ? 100 : parseInt(ed.current.text[`${item.id}.value`]?.[ed.lang] ?? "", 10) || 0;
      if (bar) bar.style.strokeDashoffset = String(RING - (RING * Math.min(n, 100)) / 100);
    });
}

// --- The buttons ------------------------------------------------------------------------------

function build(all: Map<string, any>) {
  const focused = focusSpot();
  moved.disconnect();
  layer.replaceChildren();
  lists = [];
  bars = [];
  const find = (name: string, parent: Element | null) => {
    const def = all.get(name);
    const place = (def.parent?.kind === "section" ? SECTION_PLACES : PLACES)[name.slice(name.lastIndexOf(".") + 1)];
    const box = place && (parent ? parent.querySelector<HTMLElement>(place.selector) : ownEl(place.selector));
    if (!box) return;
    const el = box.querySelector<HTMLElement>(":scope > ul") ?? box; // an answer of several parts
    const list: List = { name, place, def: def.def, type: def.def.item, label: nameOf(def.def.item), items: def.items, el };
    lists.push(list);
    moved.observe(el);
    list.items.forEach((item, i) => {
      const target = el.children[i] as HTMLElement | undefined;
      if (!target) return;
      moved.observe(target);
      const bar: Bar = { item, list, target, el: barFor(list, item, i) };
      bars.push(bar);
      layer.append(bar.el);
      for (const inner of all.keys()) if (inner.startsWith(`${item.id}.`)) find(inner, target);
    });
    list.add = addButton(list);
    layer.append(list.add);
  };
  for (const [name, list] of all) {
    if (!list.parent) find(name, null);
    else if (list.parent.kind === "section") find(name, sectionEl(list.parent.id));
  }
  // A section can also change height without its lists (longer text): the "+" under it follows.
  for (const el of document.querySelectorAll("#main > section")) moved.observe(el);
  placeAll();
  drawRings();
  if (focused) focusOn(focused.item, focused.what);
}

const NAMES: Record<string, string> = {
  home_card: "Card", card: "Card", value: "Card", feature: "Card", photo: "Photo", stat: "Number", step: "Step", plan: "Plan",
  question: "Question", paragraph: "Paragraph", line: "Line", quote: "Quote", logo: "Logo", service: "Service",
  footer_link: "Link",
};
const nameOf = (type: string) => NAMES[type] ?? "Item";

function barFor(list: List, item: Item, i: number): HTMLElement {
  const { label, items, def } = list;
  const what = `${label} ${i + 1}`;
  const [back, on] = list.place.upDown ? ["↑", "↓"] : ["←", "→"];
  const [before, after] = list.place.upDown ? ["up", "down"] : ["earlier", "later"];
  const button = (name: string, text: string | Node, title: string, disabled: boolean, onclick: () => void) =>
    h("button", { class: "rr-item__btn", type: "button", "data-do": name, title, "aria-label": `${what}: ${title}`, disabled, onclick }, text);
  const options = optionsLabel(item);
  const fewest = items.length <= def.min;
  return h(
    "div",
    { class: `rr-item${list.place.small ? " rr-item--small" : ""}`, role: "group", "aria-label": what, "data-item": item.id },
    items.length > 1 ? button("back", back, `Move ${before}`, i === 0, () => move(list, i, -1)) : null,
    items.length > 1 ? button("on", on, `Move ${after}`, i === items.length - 1, () => move(list, i, 1)) : null,
    options ? button("options", options, `Change: ${options.toLowerCase()}`, false, () => showOptions(item)) : null,
    button("delete", bin(), fewest ? `Can't be deleted: at least ${def.min} ${def.min > 1 ? "are" : "is"} needed here` : "Delete", fewest, () => remove(list, i)),
  );
}

/** Whether a list is inside an item (the lines of a plan). An added section's lists are like the page's own. */
const inItem = (list: List) => Boolean(list.items[0]?.parent && "list" in list.items[0].parent);

function addButton(list: List): HTMLButtonElement {
  const { label, items, def } = list;
  const full = items.length >= def.max;
  const inner = inItem(list);
  return h(
    "button",
    {
      class: `rr-add${list.place.small ? " rr-add--small" : ""}${inner ? " rr-add--inner" : ""}`,
      type: "button", "data-list": list.name, disabled: full,
      title: full ? `There can be up to ${def.max} here` : undefined,
      onclick: () => add(list),
    },
    `+ Add ${label.toLowerCase()}`,
  );
}

let placing = 0;
function placeSoon() {
  cancelAnimationFrame(placing);
  placing = requestAnimationFrame(placeAll);
}

/** Put every button at its item. They scroll with the page. */
function placeAll() {
  for (const bar of bars) placeBar(bar);
  for (const { el, add, place } of lists) {
    if (!add) continue;
    const r = el.getBoundingClientRect();
    // Lines: right under the last one, not under the space around them.
    const bottom = place.small ? (el.lastElementChild ?? el).getBoundingClientRect().bottom : r.bottom;
    add.style.top = `${bottom + window.scrollY + (place.small ? 4 : 16)}px`;
    // Lines that are centered have it in the middle, like the other lists.
    const middle = !place.small || getComputedStyle(el).textAlign === "center";
    add.classList.toggle("rr-add--middle", middle);
    add.style.left = `${(middle ? r.left + r.width / 2 : r.left) + window.scrollX}px`;
  }
  placeSections(lists.flatMap((l) => (l.add && !inItem(l) ? [l.add.getBoundingClientRect()] : [])));
}

function placeBar({ target, list, el }: Bar) {
  const r = target.getBoundingClientRect();
  const width = el.offsetWidth;
  const height = el.offsetHeight;
  // Lines: just outside, level with the first line of text. Others: on the top edge, at the right.
  const small = list.place.small;
  const end = list.place.after ? (target.querySelector(list.place.after) ?? target).getBoundingClientRect().right : r.right;
  const left = small ? (list.place.inside ? r.right - width : end + 6) : r.right - width - 14;
  const top = small ? r.top + Math.min(r.height, 26) / 2 - height / 2 : list.type === "photo" ? r.top + 12 : r.top - height / 2;
  el.style.left = `${Math.min(left, document.documentElement.clientWidth - width - 8) + window.scrollX}px`;
  el.style.top = `${top + window.scrollY}px`;
}

// The item under the mouse shows its buttons, and so does the plan or question around it.
let hiding = 0;
function showFor(el: Element | null) {
  clearTimeout(hiding);
  if (el && layer.contains(el)) return;
  const under = bars.filter((b) => el && b.target.contains(el));
  const show = () => {
    for (const bar of bars) {
      const on = under.includes(bar);
      if (on && !bar.el.classList.contains("is-on")) placeBar(bar);
      bar.el.classList.toggle("is-on", on);
    }
    for (const list of lists) list.add?.classList.toggle("is-on", under.some((b) => b.item.id === list.items[0]?.parent?.id));
  };
  // Leaving an item: give the mouse time to reach the buttons beside it.
  if (bars.some((b) => b.el.classList.contains("is-on") && !under.includes(b))) hiding = window.setTimeout(show, LINGER);
  else show();
}

/** Which button has the keyboard, to give it back after a redraw. */
function focusSpot(): { item: string; what: string } | null {
  const el = document.activeElement as HTMLElement | null;
  const item = el && layer.contains(el) ? el.closest<HTMLElement>("[data-item]")?.dataset.item : undefined;
  return item && el!.dataset.do ? { item, what: el!.dataset.do! } : null;
}

function focusOn(item: string, what: string) {
  const bar = bars.find((b) => b.item.id === item);
  const button = bar?.el.querySelector<HTMLButtonElement>(`[data-do="${what}"]:not(:disabled)`) ?? bar?.el.querySelector<HTMLButtonElement>("button:not(:disabled)");
  button?.focus({ preventScroll: true });
}

// --- What they do -----------------------------------------------------------------------------

/** Change one list, as one step to undo (or part of the step `group`). */
const changeList = (name: string, change: SequenceChange, group?: string) => changeStructure(ed, { lists: { [name]: change } }, group);

const itemEl = (id: string) => bars.find((b) => b.item.id === id)?.target;

function add(list: List) {
  closeOptions();
  closePanel();
  const id = newId("x");
  changeList(list.name, { add: [{ id }], order: [...list.items.map((x) => x.id), id] });
  point(itemEl(id));
  const el = itemEl(id);
  if (!el) return;
  if (list.type === "photo" || list.type === "logo") return openPhoto(id);
  if (list.type === "footer_link") return editButton(el.querySelector<HTMLElement>("[data-edit-button]")!);
  // Ready to type: the first text, with the starter text selected.
  const text = el.matches("[data-edit]") ? el : list.type === "stat" ? el.querySelector<HTMLElement>(".stat__value") : el.querySelector<HTMLElement>("h2[data-edit], h3[data-edit], [data-edit]");
  if (text) editText(text);
}

function move(list: List, from: number, by: -1 | 1) {
  closeOptions();
  const order = list.items.map((x) => x.id);
  const [id] = order.splice(from, 1);
  order.splice(from + by, 0, id);
  changeList(list.name, { order, moved: true });
  point(itemEl(id));
}

function remove(list: List, i: number) {
  closeOptions();
  closePanel(); // it may show this photo
  const id = list.items[i].id;
  const neighbour = (list.items[i + 1] ?? list.items[i - 1])?.id;
  const keyboard = focusSpot() !== null;
  changeList(list.name, { remove: [id] });
  if (keyboard && neighbour) focusOn(neighbour, "delete");
  toast(`${list.label} deleted${list.type === "service" ? ", also from the Services menu" : ""}. Undo brings it back.`);
}

function showOptions(item: Item) {
  finishTextEditing();
  finishButtonEditing(true);
  const now = () => bars.find((b) => b.item.id === item.id)?.item;
  openOptions({
    id: item.id,
    label: optionsLabel(item),
    defs: itemOptions(item),
    now: () => now()?.options,
    near: () => itemEl(item.id),
    set: (options, group) => changeList(item.list, { set: { [item.id]: options } }, group),
    closed: () => focusOn(item.id, "options"),
  });
}
