// The card with an item's options: its icon, its color, whether it's highlighted. What each kind of
// item has is in api/_lib/sections.js.
import { ICON_CHOICES, ITEM_TYPES } from "../../api/_lib/sections.js";
import { icon } from "../lib/icons";
import type { Item } from "../lib/pieces";
import { h, isEditorUi, placeNear, root } from "./ui";

/** Short names, for the button that opens the card. */
const SHORT: Record<string, string> = { icon: "Icon", tone: "Color", full: "Ring", featured: "Highlight" };
/** What the icons show, for tooltips and screen readers. */
const ICON_NAMES: Record<string, string> = {
  chat: "Chat", audit: "Report", map: "Route", sliders: "Profile", layers: "Calendar", website: "Website", search: "Search", sprout: "Plant",
  heart: "Story", video: "Phone video", globe: "Languages", pin: "Online", phone: "Phone", mail: "Email", clock: "Timer", form: "Form", steps: "Steps",
};
const CHOICE_NAMES: Record<string, string> = { plain: "White", green: "Green", gold: "Gold", dark: "Dark" };
const nameOf = (value: string) => ICON_NAMES[value] ?? CHOICE_NAMES[value] ?? value[0].toUpperCase() + value.slice(1).replace("-", " ");

type Option = { kind: string; label: string; default: unknown; values?: string[] };
const optionsOf = (item: Item) => Object.entries(((ITEM_TYPES as Record<string, { options?: Record<string, Option> }>)[item.type].options ?? {}));

/** "Icon & color", or nothing when the item has no options. */
export function optionsLabel(item: Item): string {
  const names = optionsOf(item).map(([name, def]) => SHORT[name] ?? def.label);
  return names.map((n, i) => (i ? n.toLowerCase() : n)).join(" & ");
}

interface Target {
  /** The item as it is now. */
  item: () => Item | undefined;
  near: () => Element | undefined;
  set: (options: Record<string, unknown>, group: string) => void;
  /** After closing it with the keyboard. */
  closed: () => void;
}

let open: { card: HTMLElement; stop: () => void } | null = null;

export function closeOptions() {
  if (!open) return;
  const { card, stop } = open;
  open = null;
  stop();
  card.remove();
}

export function openOptions(target: Target) {
  closeOptions();
  const item = target.item();
  const near = target.near();
  if (!item || !near) return;
  const group = `options:${item.id}:${Date.now()}`;
  const updates: (() => void)[] = [];
  const now = (name: string) => target.item()?.options[name];
  const set = (name: string, value: unknown) => {
    if (now(name) !== value) target.set({ [name]: value }, `${group}:${name}`);
    updates.forEach((update) => update());
  };

  const fields = optionsOf(item).map(([name, def]) => {
    if (def.kind === "switch") {
      const box = h("input", { type: "checkbox", onchange: () => set(name, box.checked) });
      updates.push(() => { box.checked = now(name) === true; });
      return h("label", { class: "rr-check" }, box, def.label);
    }
    const values = def.kind === "icon" ? ICON_CHOICES : def.values ?? [];
    const buttons = values.map((value: string) => {
      const b = h("button", { class: def.kind === "icon" ? "rr-icons__btn" : `rr-tones__btn rr-tones__btn--${value}`, type: "button", title: nameOf(value), "aria-label": nameOf(value), onclick: () => set(name, value) });
      if (def.kind === "icon") b.innerHTML = icon(value);
      else b.textContent = nameOf(value);
      updates.push(() => b.setAttribute("aria-pressed", String(now(name) === value)));
      return b;
    });
    return h("div", { class: "rr-field", role: "group", "aria-label": def.label }, h("span", { class: "rr-field__label" }, def.label), h("div", { class: def.kind === "icon" ? "rr-icons" : "rr-tones" }, ...buttons));
  });
  updates.forEach((update) => update());

  const finish = () => {
    closeOptions();
    target.closed();
  };
  const card = h(
    "div",
    { class: "rr-card", role: "dialog", "aria-label": optionsLabel(item) },
    ...fields,
    h("div", { class: "rr-card__actions" }, h("button", { class: "rr-btn rr-btn--primary", type: "button", onclick: finish }, "Done")),
  );
  card.addEventListener("keydown", (e) => { if (e.key === "Escape") finish(); });
  const outside = (e: MouseEvent) => { if (!isEditorUi(e.target)) closeOptions(); };
  const place = () => {
    const el = target.near();
    if (!el) return;
    placeNear(card, el);
    // Next to a tall item there may be no room above or below it: then over it, clear of the toolbar.
    const over = card.getBoundingClientRect().bottom - (window.innerHeight - 76);
    if (over > 0) card.style.top = `${parseFloat(card.style.top) - over}px`;
  };
  document.addEventListener("mousedown", outside, true);
  window.addEventListener("resize", place);
  open = {
    card,
    stop: () => {
      document.removeEventListener("mousedown", outside, true);
      window.removeEventListener("resize", place);
    },
  };
  root.append(card);
  place();
  (card.querySelector<HTMLElement>('[aria-pressed="true"]') ?? card.querySelector<HTMLElement>("input, button"))?.focus({ preventScroll: true });
}
