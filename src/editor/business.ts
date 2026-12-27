// Business settings: name, contact details, social profiles, founder and service area, shared by
// every page (footer, contact card) and by the structured data search engines read.
// Saved to src/content/site.json through /api/settings, as a draft like page edits; Publish puts it live.
import { api, type SiteSettings } from "./api";
import type { Editor } from "./editor";
import { openHistory } from "./history";
import { LANG_NAMES, clone, type Lang } from "./model";
import { closePanel, confirmDialog, field, h, panel, toast } from "./ui";
import { phoneHref } from "../lib/site";

const SOCIAL: { key: keyof SiteSettings["social"]; label: string; hint: string }[] = [
  { key: "facebook", label: "Facebook", hint: "https://www.facebook.com/…" },
  { key: "linkedin", label: "LinkedIn (business page)", hint: "https://www.linkedin.com/company/…" },
  { key: "tiktok", label: "TikTok", hint: "https://www.tiktok.com/@…" },
  { key: "instagram", label: "Instagram", hint: "https://www.instagram.com/…" },
  { key: "youtube", label: "YouTube", hint: "https://www.youtube.com/@…" },
  { key: "google_business", label: "Google Business Profile", hint: "The share link of your profile on Google Maps. Not shown on the site; it tells Google the profile is yours." },
];
const LANGS: Lang[] = ["en", "es"];

type Changes = Partial<SiteSettings>;
/** What was changed when the panel closed without saving: it's there again the next time it opens. */
let kept: Changes | null = null;
/** Settings with changes (from diff) on top. */
const withChanges = (settings: SiteSettings, changes: Changes): SiteSettings =>
  Object.fromEntries(Object.entries(clone(settings)).map(([key, now]) => {
    const change = clone((changes as Record<string, unknown>)[key]);
    if (change === undefined) return [key, now];
    return [key, change && typeof change === "object" && !Array.isArray(change) ? { ...(now as object), ...change } : change];
  })) as unknown as SiteSettings;
let unsaved = () => false;
/** Whether there are changes to the business settings that aren't saved. */
export const businessUnsaved = () => Boolean(kept) || unsaved();
export const forgetBusiness = () => { kept = null; unsaved = () => false; };

/** The settings the page shows now. */
let shown: SiteSettings | null = null;
/** The same for a part of the page that was just drawn (an added contact form). */
export const previewAgain = (scope: ParentNode) => { if (shown) previewSettings(shown, scope); };

/** Show phone, email and the HoneyBook link from these settings wherever the page shows them (a preview until published). */
export function previewSettings(s: SiteSettings, scope: ParentNode = document) {
  shown = s;
  scope.querySelectorAll<HTMLAnchorElement>('[data-link-setting="honeybook"]').forEach((a) => { a.href = s.honeybook; });
  scope.querySelectorAll<HTMLFormElement>("form[data-mailto-form]").forEach((f) => {
    f.dataset.to = s.email;
    f.action = `mailto:${s.email}`;
  });
  scope.querySelectorAll<HTMLAnchorElement>('[data-setting="phone"]').forEach((a) => {
    setLabel(a, s.phone);
    a.href = phoneHref(s.phone);
  });
  scope.querySelectorAll<HTMLAnchorElement>('[data-setting="email"]').forEach((a) => {
    setLabel(a, s.email);
    a.href = `mailto:${s.email}`;
  });
}

function setLabel(a: HTMLElement, text: string) {
  const target = a.querySelector("span") ?? a;
  if (target.textContent !== text) target.textContent = text;
}

/** One text per line <-> list. */
const toLines = (list: string[]) => list.join("\n");
const fromLines = (text: string) => text.split("\n").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);

function diff(saved: SiteSettings, current: SiteSettings): Partial<SiteSettings> {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(current) as (keyof SiteSettings)[]) {
    const a = saved[key];
    const b = current[key];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    if (b && typeof b === "object" && !Array.isArray(b)) {
      // Send only the changed parts of a group (social, founder, description).
      const part: Record<string, unknown> = {};
      for (const sub of Object.keys(b)) {
        const x = (a as Record<string, unknown>)[sub];
        const y = (b as Record<string, unknown>)[sub];
        if (JSON.stringify(x) !== JSON.stringify(y)) part[sub] = y;
      }
      patch[key] = part;
    } else patch[key] = b;
  }
  return patch as Partial<SiteSettings>;
}

export async function openBusiness(ed: Editor) {
  const body = h("div", { class: "rr-business" }, h("p", { class: "rr-field__hint" }, "Loading…"));
  const shell = panel("Business settings", [body], () => {
    if (!state) return;
    // Closed by something else (✕, adding a card, another panel): nothing typed gets lost.
    if (unsaved()) {
      kept = mine = diff(state.saved, state.current);
      if (!saving) toast("Your changes to the business settings aren't saved yet. Open Business to go on with them.", "info", 8000);
    }
    unsaved = () => false;
    // Put the page's preview back to the saved values.
    previewSettings(state.saved);
  });
  let state: { saved: SiteSettings; current: SiteSettings } | null = null;
  let saving = false;
  /** What this panel left behind when it closed. */
  let mine: Changes | null = null;
  try {
    const res = await api.settings();
    state = { saved: res.settings, current: withChanges(res.settings, kept ?? {}) };
    kept = null;
  } catch (err) {
    body.replaceChildren(h("p", { class: "rr-field__hint" }, "The business settings couldn't be loaded."));
    return ed.handleError(err);
  }
  if (!shell.isConnected) {
    // Closed while it was loading.
    const changes = diff(state.saved, state.current);
    if (Object.keys(changes).length) kept = changes;
    return;
  }
  const st = state;
  const s = st.current;

  const saveBtn = h("button", { class: "rr-btn rr-btn--primary", type: "button", onclick: () => save() }, "Save draft");
  const dirty = () => Object.keys(diff(st.saved, st.current)).length > 0;
  unsaved = dirty;
  const changed = () => {
    saveBtn.disabled = saving || !dirty();
    previewSettings(st.current);
  };
  const text = (label: string, value: string, set: (v: string) => void, hint?: string) =>
    field({ label, value, hint, oninput: (v) => { set(v.trim()); changed(); } }).el;
  const lines = (label: string, list: string[], set: (v: string[]) => void, hint: string) =>
    field({ label, value: toLines(list), multiline: true, rows: Math.max(3, list.length + 1), hint, oninput: (v) => { set(fromLines(v)); changed(); } }).el;
  const section = (title: string, ...children: Node[]) => h("section", { class: "rr-seo" }, h("h3", {}, title), ...children);

  body.replaceChildren(
    h("p", { class: "rr-field__hint" }, "Details used on every page (footer and contact card) and by Google and AI assistants to understand your business. Changes are saved as a draft and go live when you Publish."),
    section(
      "Business",
      text("Business name", s.name, (v) => (s.name = v), "As Google should show it."),
      lines("Other names", s.alternate_names, (v) => (s.alternate_names = v), "Other ways people write the name, one per line (up to 5)."),
      ...LANGS.map((l) =>
        field({
          label: `Short description (${LANG_NAMES[l]})`,
          value: s.description[l],
          multiline: true,
          rows: 3,
          counter: { good: [70, 300] },
          oninput: (v) => { s.description[l] = v.replace(/\s+/g, " ").trim(); changed(); },
        }).el,
      ),
    ),
    section(
      "Contact",
      text("Phone", s.phone, (v) => (s.phone = v)),
      text("Email", s.email, (v) => (s.email = v)),
      text("HoneyBook link", s.honeybook, (v) => (s.honeybook = v), "Where the HoneyBook buttons go."),
    ),
    section(
      "Social profiles",
      h("p", { class: "rr-field__hint" }, "Full web addresses starting with https://. Leave a box empty if you don't use that network: its icon won't show."),
      ...SOCIAL.map(({ key, label, hint }) => text(label, s.social[key], (v) => (s.social[key] = v), hint)),
    ),
    section(
      "Founder",
      text("Name", s.founder.name, (v) => (s.founder.name = v)),
      ...LANGS.map((l) => text(`Job title (${LANG_NAMES[l]})`, s.founder.title[l], (v) => (s.founder.title[l] = v))),
      text("Personal LinkedIn", s.founder.linkedin, (v) => (s.founder.linkedin = v), "Optional: https://www.linkedin.com/in/…"),
    ),
    section(
      "Service area",
      lines("Places you serve", s.area_served, (v) => (s.area_served = v), "One per line, most local first, for example: Appleton, Wisconsin."),
    ),
    h(
      "div",
      { class: "rr-card__actions" },
      h("button", { class: "rr-btn rr-btn--quiet", type: "button", onclick: () => history() }, "Earlier versions"),
      h("button", { class: "rr-btn", type: "button", onclick: () => close() }, "Close"),
      saveBtn,
    ),
  );
  changed();

  async function save() {
    const patch = diff(st.saved, st.current);
    if (saving || !Object.keys(patch).length) return;
    const sent = clone(st.current);
    saving = true;
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving…";
    try {
      const res = await api.saveSettings(patch);
      // What was typed since the save began isn't in it.
      const since = diff(sent, st.current);
      const more = Object.keys(since).length > 0;
      st.saved = clone(res.settings);
      Object.assign(st.current, withChanges(res.settings, since)); // the fields write in this object
      if (!shell.isConnected) {
        if (kept === mine) kept = more ? since : null;
        previewSettings(st.saved);
      }
      await ed.refreshStatus();
      toast(`Business settings saved as a draft.${more ? " What you typed after that isn't saved yet." : " Click Publish when you're ready."}`);
      if (!more && shell.isConnected) closePanel();
    } catch (err) {
      ed.handleError(err);
    } finally {
      saving = false;
      saveBtn.textContent = "Save draft";
      if (shell.isConnected) changed();
    }
  }

  async function close() {
    if (dirty()) {
      const ok = await confirmDialog({
        title: "Close without saving?",
        body: ["Your changes to the business settings will be lost."],
        confirm: "Close without saving",
        danger: true,
      });
      if (!ok) return;
    }
    forgetBusiness();
    closePanel();
  }

  async function history() {
    if (dirty()) return toast("Please save or close your changes first.", "info");
    openHistory(ed, "site");
  }
}
