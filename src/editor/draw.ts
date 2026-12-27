// Redrawing parts of the page while editing, with the same code as the build.
import { applyStructure, renumber } from "../../api/_lib/structure.js";
import type { Editor } from "./editor";
import { finishButtonEditing } from "./buttons";
import { LAYOUT, LAYOUT_PREFIX, mergeLayout, splitContent } from "./layout";
import type { SequenceChange } from "./model";
import { finishTextEditing } from "./text";

/** Tags, classes, icons and which content goes where; not the texts, photos and links themselves (but which video). */
export function skeleton(el: Element): string {
  if (el.tagName.toLowerCase() === "svg") return el.innerHTML;
  const cls = [...el.classList].filter((c) => !/^(is-|rr-)/.test(c)).join(" ");
  const { edit, editImage, editButton, video } = (el as HTMLElement).dataset;
  const inside = edit !== undefined ? "" : [...el.children].map(skeleton).join("");
  return `<${el.tagName} ${cls}|${edit ?? ""}|${editImage ?? ""}|${editButton ?? ""}|${video ?? ""}>${inside}</>`;
}
export const skeletons = (el: ParentNode) => [...el.children].map(skeleton).join("");

/** While editing everything is shown at once: no fading in, every answer open, no counting up. */
export function settle(scope: ParentNode) {
  scope.querySelectorAll("[data-reveal]").forEach((el) => el.classList.add("is-in"));
  scope.querySelectorAll(".faq-item").forEach((el) => {
    el.classList.add("is-open");
    el.querySelector(".faq-q")?.setAttribute("aria-expanded", "true");
  });
  scope.querySelectorAll("[data-stat]").forEach((el) => el.setAttribute("data-static", ""));
}

/** HTML as elements that aren't on the page yet: nothing loads, so photos that aren't published don't give errors. */
export function toElements(html: string): DocumentFragment {
  const next = document.createElement("template");
  next.innerHTML = html;
  return next.content;
}

/**
 * Change the page's sections or lists, as one step to undo (or part of the step `group`), and
 * redraw. Steps are numbered again. Lists of the header and footer have "layout:" before their name.
 */
export function changeStructure(ed: Editor, change: { sections?: SequenceChange; lists?: Record<string, SequenceChange> }, group?: string) {
  finishTextEditing();
  finishButtonEditing(true);
  const { page, layout } = splitContent(ed.current);
  const lists = (inLayout: boolean) =>
    Object.fromEntries(Object.entries(change.lists ?? {}).filter(([name]) => name.startsWith(LAYOUT_PREFIX) === inLayout).map(([name, c]) => [inLayout ? name.slice(LAYOUT_PREFIX.length) : name, c]));
  const next = renumber(ed.page, applyStructure(ed.page, page, { ...change, lists: lists(false) }).content);
  replacePage(ed, next, applyStructure(LAYOUT, layout, { lists: lists(true) }).content, group);
}

/** Put a page's new content in place, as one step to undo, and redraw. */
export function replacePage(ed: Editor, next: any, layout = splitContent(ed.current).layout, group?: string) {
  ed.change((c) => {
    for (const key of ["order", "sections", "lists"] as const) delete c[key];
    Object.assign(c, mergeLayout(next, layout));
  }, group);
  ed.render();
}

/** Bring something into view if it isn't, and mark it for a moment. */
export function point(el: Element | null | undefined) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.top < 110 || r.bottom > window.innerHeight - 90) el.scrollIntoView({ block: r.height > window.innerHeight - 200 ? "start" : "center", behavior: "smooth" });
  el.classList.add("rr-flash");
  setTimeout(() => el.classList.remove("rr-flash"), 1400);
}

const svg = (paths: string) => toElements(`<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`);
export const bin = () => svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>');
