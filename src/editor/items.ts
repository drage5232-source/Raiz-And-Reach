// The lists on the page (questions, cards, plans, photos...): "+ Add" at the end of each, and on
// every item buttons to move it, change its icon or other options, and delete it. The buttons lie
// over the page, not in it: the page stays exactly what the build makes, and is redrawn by the same
// code (src/lib/sections/render.ts) whenever a list changes.
import { applyStructure, newId, readStructure, renumber } from "../../api/_lib/structure.js";
import { readPage, type Item } from "../lib/pieces";
import { drawList } from "../lib/sections/render";
import type { PageKey } from "../lib/site";
import { finishButtonEditing } from "./buttons";
import type { Editor } from "./editor";
import { openPhoto } from "./images";
import { mergeLayout, splitContent } from "./layout";
import type { SequenceChange } from "./model";
import { closeOptions, openOptions, optionsLabel } from "./options";
import { editText, finishTextEditing } from "./text";
import { closePanel, h, root, toast } from "./ui";

/** Where each list is on the page. `small`: lines of text, with their buttons beside them. */
interface Place {
  selector: string;
  upDown?: boolean;
  small?: boolean;
}
const PLACES: Record<string, Place> = {
  cards: { selector: ".bento" },
  values: { selector: ".values" },
  photos: { selector: ".roots-gallery" },
  stats: { selector: ".stats" },
  features: { selector: ".features" },
  steps: { selector: ".steps" },
  plans: { selector: ".pricing" },
  faqs: { selector: ".faq-list", upDown: true },
  hours: { selector: ".hours", upDown: true, small: true },
  // Inside an item:
  lines: { selector: ".price-card__incl ul", upDown: true, small: true },
  paragraphs: { selector: ".faq-a__inner", upDown: true, small: true },
};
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
  // Before the toolbar, so the Tab key comes here first.
  root.prepend(layer);
  document.addEventListener("pointerover", (e) => showFor(e.target as Element | null));
  document.documentElement.addEventListener("pointerleave", () => showFor(null));
  window.addEventListener("resize", placeSoon);
  // Cards that fade in or lift up under the mouse aren't in their place until that ends.
  document.addEventListener("animationend", placeSoon);
  document.addEventListener("transitionend", (e) => { if (e.propertyName === "transform") placeSoon(); });
}

// --- Keeping the page in step with the content ------------------------------------------------

/** What the page's lists look like, apart from texts and photos: when it changes, they're redrawn. */
const shapeOf = (structure: any) => JSON.stringify([...structure.lists].map(([name, l]) => [name, l.items.map((i: Item) => [i.id, i.options])]));

/** Tags, classes, icons and which content goes where; not the texts, photos and links themselves. */
function skeleton(el: Element): string {
  if (el.tagName.toLowerCase() === "svg") return el.innerHTML;
  const cls = [...el.classList].filter((c) => !/^(is-|rr-)/.test(c)).join(" ");
  const { edit, editImage, editButton } = (el as HTMLElement).dataset;
  const inside = edit !== undefined ? "" : [...el.children].map(skeleton).join("");
  return `<${el.tagName} ${cls}|${edit ?? ""}|${editImage ?? ""}|${editButton ?? ""}>${inside}</>`;
}
const skeletons = (el: ParentNode) => [...el.children].map(skeleton).join("");

/**
 * Redraw the lists that aren't on the page as they are in the content: after adding, moving or
 * deleting, Undo, a restore, or when a saved draft isn't live yet. `fill` puts in the draft's
 * photos and links before anything is shown.
 */
export function syncItems(fill: (scope: ParentNode) => void) {
  const structure = readStructure(ed.page, ed.current);
  const shape = shapeOf(structure);
  if (shape === drawn) return;
  // Nothing may be in the middle of being edited while its element is replaced.
  finishTextEditing();
  finishButtonEditing(true);
  drawn = shape;
  const c = readPage(ed.current, ed.page as PageKey, ed.lang);
  for (const [name, list] of structure.lists) {
    if (list.parent) continue;
    const el = PLACES[name] && document.querySelector(PLACES[name].selector);
    if (!el) continue;
    // In a template nothing loads yet, so photos that aren't published don't give errors.
    const next = document.createElement("template");
    next.innerHTML = drawList(c, name);
    if (skeletons(next.content) === skeletons(el)) continue;
    settle(next.content);
    fill(next.content);
    el.replaceChildren(next.content);
  }
  build(structure);
}

/** While editing everything is shown at once: no fading in, every answer open, no counting up. */
export function settle(scope: ParentNode) {
  scope.querySelectorAll("[data-reveal]").forEach((el) => el.classList.add("is-in"));
  scope.querySelectorAll(".faq-item").forEach((el) => {
    el.classList.add("is-open");
    el.querySelector(".faq-q")?.setAttribute("aria-expanded", "true");
  });
  scope.querySelectorAll("[data-stat]").forEach((el) => el.setAttribute("data-static", ""));
}

/** Fill each number's ring up to its number, also while it's being changed. */
export function drawRings() {
  const stats = lists.find((l) => l.type === "stat");
  stats?.items.forEach((item, i) => {
    const bar = stats.el.children[i]?.querySelector<SVGElement>(".bar");
    const n = item.options.full ? 100 : parseInt(ed.current.text[`${item.id}.value`]?.[ed.lang] ?? "", 10) || 0;
    if (bar) bar.style.strokeDashoffset = String(RING - (RING * Math.min(n, 100)) / 100);
  });
}

// --- The buttons ------------------------------------------------------------------------------

function build(structure: any) {
  const focused = focusSpot();
  moved.disconnect();
  layer.replaceChildren();
  lists = [];
  bars = [];
  const find = (name: string, parent: Element | null) => {
    const place = PLACES[name.slice(name.lastIndexOf(".") + 1)];
    const def = structure.lists.get(name);
    const box = place && (parent ?? document).querySelector<HTMLElement>(place.selector);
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
      for (const inner of structure.lists.keys()) if (inner.startsWith(`${item.id}.`)) find(inner, target);
    });
    list.add = addButton(list);
    layer.append(list.add);
  };
  for (const [name, list] of structure.lists) if (!list.parent) find(name, null);
  placeAll();
  drawRings();
  if (focused) focusOn(focused.item, focused.what);
}

const NAMES: Record<string, string> = {
  home_card: "Card", value: "Card", feature: "Card", photo: "Photo", stat: "Number", step: "Step", plan: "Plan",
  question: "Question", paragraph: "Paragraph", line: "Line",
};
const nameOf = (type: string) => NAMES[type] ?? "Item";

const bin = () => {
  const t = document.createElement("template");
  t.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';
  return t.content;
};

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

function addButton(list: List): HTMLButtonElement {
  const { label, items, def } = list;
  const full = items.length >= def.max;
  const parent = items[0]?.parent;
  return h(
    "button",
    {
      class: `rr-add${list.place.small ? " rr-add--small" : ""}${parent ? " rr-add--inner" : ""}`,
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
    add.style.left = `${(place.small ? r.left : r.left + r.width / 2) + window.scrollX}px`;
  }
}

function placeBar({ target, list, el }: Bar) {
  const r = target.getBoundingClientRect();
  const width = el.offsetWidth;
  const height = el.offsetHeight;
  // Lines: just outside, level with the first line of text. Others: on the top edge, at the right.
  const small = list.place.small;
  const left = small ? r.right + 6 : r.right - width - 14;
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

/** Change one list, as one step to undo (or part of the step `group`). Steps are numbered again. */
export function changeList(name: string, change: SequenceChange, group?: string) {
  finishTextEditing();
  finishButtonEditing(true);
  const { page, layout } = splitContent(ed.current);
  const next = renumber(ed.page, applyStructure(ed.page, page, { lists: { [name]: change } }).content);
  ed.change((c) => {
    for (const key of ["order", "sections", "lists"] as const) delete c[key];
    Object.assign(c, mergeLayout(next, layout));
  }, group);
  ed.render();
}

const itemEl = (id: string) => bars.find((b) => b.item.id === id)?.target;

/** Bring an item into view if it isn't, and mark it for a moment. */
function point(id: string) {
  const el = itemEl(id);
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.top < 110 || r.bottom > window.innerHeight - 90) el.scrollIntoView({ block: r.height > window.innerHeight - 200 ? "start" : "center", behavior: "smooth" });
  el.classList.add("rr-flash");
  setTimeout(() => el.classList.remove("rr-flash"), 1400);
}

function add(list: List) {
  closeOptions();
  closePanel();
  const id = newId("x");
  changeList(list.name, { add: [{ id }], order: [...list.items.map((x) => x.id), id] });
  point(id);
  const el = itemEl(id);
  if (!el) return;
  if (list.type === "photo") return openPhoto(id);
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
  point(id);
}

function remove(list: List, i: number) {
  closeOptions();
  closePanel(); // it may show this photo
  const id = list.items[i].id;
  const neighbour = (list.items[i + 1] ?? list.items[i - 1])?.id;
  const keyboard = focusSpot() !== null;
  changeList(list.name, { remove: [id] });
  if (keyboard && neighbour) focusOn(neighbour, "delete");
  toast(`${list.label} deleted. Undo brings it back.`);
}

function showOptions(item: Item) {
  finishTextEditing();
  finishButtonEditing(true);
  openOptions({
    item: () => bars.find((b) => b.item.id === item.id)?.item,
    near: () => itemEl(item.id),
    set: (options, group) => changeList(item.list, { set: { [item.id]: options } }, group),
    closed: () => focusOn(item.id, "options"),
  });
}
