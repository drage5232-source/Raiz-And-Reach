// Small UI building blocks for the editor: elements, toasts, confirm dialogs, side panels.

type Attrs = Record<string, string | number | boolean | EventListener | undefined>;
type Child = Node | string | null | undefined | false;

/** h("button", { class: "x", onclick: fn }, "Label") */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = String(v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

/** Everything the editor adds to the page lives under this root, so it is easy to tell apart. */
export const root = h("div", { class: "rr-root", "data-rr-editor": true });
document.body.append(root);

export const isEditorUi = (target: EventTarget | null) => target instanceof Node && root.contains(target);

/**
 * Many people double-click everything. After the first click things move or open, so the second one
 * lands on something else: the next card's bin, a kind of section in the library, a text. The second
 * click of a double click only counts on the button that got the first.
 */
export function ignoreStrayClicks() {
  let first: Element | null = null;
  const control = (t: EventTarget | null) => (t instanceof Element ? (t.closest("button, a, input, select, textarea, label") ?? t) : null);
  const check = (e: MouseEvent) => {
    const now = control(e.target);
    if (e.detail > 1 && now !== first && (isEditorUi(now) || inEditor)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (e.type !== "click") return;
    first = now;
    inEditor = isEditorUi(now);
  };
  let inEditor = false;
  // On the window: before anything on the page sees it.
  window.addEventListener("mousedown", check, true);
  window.addEventListener("click", check, true);
}

const toasts = h("div", { class: "rr-toasts", role: "status", "aria-live": "polite" });
root.append(toasts);

export function toast(message: string, kind: "ok" | "error" | "info" = "ok", ms = kind === "error" ? 7000 : 4000) {
  const t = h("div", { class: `rr-toast rr-toast--${kind}` }, message);
  toasts.append(t);
  setTimeout(() => {
    t.classList.add("is-leaving");
    setTimeout(() => t.remove(), 300);
  }, ms);
}

/** A window over the page. Escape or a click outside closes it. The Tab key stays inside. */
export function dialog(title: string, body: (string | Node)[], opts: { wide?: boolean; medium?: boolean; onClose?: () => void } = {}) {
  const before = document.activeElement as HTMLElement | null;
  const close = () => {
    if (!overlay.isConnected) return;
    overlay.remove();
    document.removeEventListener("keydown", onKey, true);
    if (before?.isConnected) before.focus({ preventScroll: true });
    opts.onClose?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") {
      const all = [...overlay.querySelectorAll<HTMLElement>("button:not(:disabled)")];
      const at = all.indexOf(document.activeElement as HTMLElement);
      if (at < 0 || at === (e.shiftKey ? 0 : all.length - 1)) {
        e.preventDefault();
        all.at(e.shiftKey ? -1 : 0)?.focus();
      }
    }
  };
  const overlay = h(
    "div",
    { class: "rr-overlay", onclick: (e: Event) => e.target === overlay && close() },
    h(
      "div",
      { class: `rr-dialog${opts.wide ? " rr-dialog--wide" : opts.medium ? " rr-dialog--medium" : ""}`, role: "dialog", "aria-modal": "true", "aria-label": title },
      h("h2", {}, title),
      ...body.map((b) => (typeof b === "string" ? h("p", {}, b) : b)),
    ),
  );
  root.append(overlay);
  document.addEventListener("keydown", onKey, true);
  overlay.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  return { close };
}

/** A yes/no dialog. Resolves true when confirmed. */
export function confirmDialog(opts: { title: string; body: (string | Node)[]; confirm: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = false;
    const ok = h("button", { class: `rr-btn ${opts.danger ? "rr-btn--danger" : "rr-btn--primary"}`, onclick: () => { answer = true; close(); } }, opts.confirm);
    const { close } = dialog(opts.title, [
      ...opts.body,
      h("div", { class: "rr-dialog__actions" }, h("button", { class: "rr-btn", onclick: () => close() }, "Cancel"), ok),
    ], { onClose: () => resolve(answer) });
    ok.focus();
  });
}

/** A side panel on the right. Only one is open at a time. */
let openPanel: { el: HTMLElement; onClose?: () => void } | null = null;

export function panel(title: string, body: Node[], onClose?: () => void) {
  closePanel();
  const el = h(
    "aside",
    { class: "rr-panel", "aria-label": title },
    h("header", { class: "rr-panel__head" }, h("h2", {}, title), h("button", { class: "rr-icon-btn", "aria-label": "Close", title: "Close", onclick: () => closePanel() }, "✕")),
    h("div", { class: "rr-panel__body" }, ...body),
  );
  root.append(el);
  openPanel = { el, onClose };
  return el;
}

export function closePanel() {
  if (!openPanel) return;
  const { el, onClose } = openPanel;
  openPanel = null;
  el.remove();
  onClose?.();
}

/** A labelled text field with an optional live character counter. */
export function field(opts: {
  label: string;
  value: string;
  multiline?: boolean;
  rows?: number;
  hint?: string;
  /** Grey text shown while the field is empty. */
  placeholder?: string;
  /** Live length counter; `empty` is what an empty optional field means (e.g. "Uses the SEO title"). */
  counter?: { good: [number, number]; empty?: string };
  oninput: (value: string) => void;
}) {
  const input = opts.multiline
    ? h("textarea", { rows: opts.rows ?? 3, class: "rr-input", placeholder: opts.placeholder })
    : h("input", { type: "text", class: "rr-input", placeholder: opts.placeholder });
  input.value = opts.value;
  const count = opts.counter ? h("span", { class: "rr-count" }) : null;
  const update = () => {
    if (!count || !opts.counter) return;
    const n = input.value.trim().length;
    const [min, max] = opts.counter.good;
    count.textContent = `${n} / ${max}`;
    const empty = opts.counter.empty;
    if (n === 0 && empty) {
      count.textContent = empty;
      count.className = "rr-count";
      count.title = "";
      return;
    }
    count.className = `rr-count ${n === 0 ? "is-bad" : n > max ? "is-warn" : n < min ? "is-warn" : "is-good"}`;
    count.title = n === 0 ? "Can't be empty" : n > max ? "Google may cut this off" : n < min ? "A little short" : "Good length";
  };
  input.addEventListener("input", () => {
    update();
    opts.oninput(input.value);
  });
  update();
  return {
    input,
    el: h("label", { class: "rr-field" }, h("span", { class: "rr-field__label" }, opts.label, count), input, opts.hint ? h("span", { class: "rr-field__hint" }, opts.hint) : null),
  };
}

/** Whether `el` stays put on screen while the page scrolls (the sticky header and its menus). */
function pinned(el: Element | null): boolean {
  for (let e = el; e && e !== document.body; e = e.parentElement) {
    const p = getComputedStyle(e).position;
    if (p === "fixed" || p === "sticky") return true;
  }
  return false;
}

/** Put a card under `target` (or above it when there's no room below), within the window. A card
 * for something in the sticky header stays on screen with it. */
export function placeNear(card: HTMLElement, target: Element) {
  const r = target.getBoundingClientRect();
  const fixed = pinned(target);
  card.style.position = fixed ? "fixed" : "";
  const scrollX = fixed ? 0 : window.scrollX;
  const scrollY = fixed ? 0 : window.scrollY;
  const width = Math.min(420, window.innerWidth - 32);
  card.style.width = `${width}px`;
  card.style.left = `${Math.max(16, Math.min(r.left, window.innerWidth - width - 16)) + scrollX}px`;
  const below = r.bottom + 12;
  const cardHeight = card.offsetHeight;
  // The toolbar takes the bottom of the screen.
  const top = below + cardHeight > window.innerHeight - 80 && r.top - cardHeight - 12 > 80 ? r.top - cardHeight - 12 : below;
  card.style.top = `${top + scrollY}px`;
}

export function formatDate(iso: string) {
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
