// The site editor: loaded by BaseLayout only for logged-in editors (log in at /admin).
// Click text to type, click a photo to replace it, click a button to change its text or link,
// add, move and delete the items of a list (items.ts) and whole sections (sections.ts),
// SEO and History panels, Save draft, Publish. The header and footer are edited on every page
// (see layout.ts); their phone, email and social links open Business settings.
// Inlined, not linked: a linked stylesheet would be added to every page for every visitor.
import css from "./editor.css?inline";
import { adminLinks, publicAddress, toAdmin, useAdminAddress } from "./address";
import { api, ApiError, type DraftStatus, type User } from "./api";
import { clone, diff, DRAFT_NAMES, LANG_NAMES, PAGE_NAMES, textToHtml, type Lang, type PageContent } from "./model";
import { businessUnsaved, forgetBusiness, openBusiness, previewAgain, previewSettings } from "./business";
import { openFromAddress } from "./goto";
import { openHealth } from "./health";
import { checkCustomSchema, SCHEMA_OVERRIDE_MAX } from "../../api/_lib/custom-schema.js";
import { startButtons, finishButtonEditing } from "./buttons";
import { startImages } from "./images";
import { settle } from "./draw";
import { drawRings, startItems, syncItems } from "./items";
import { opensNewTab, resolveLink } from "../lib/links";
import { openHistory } from "./history";
import { isEmptyPatch, LAYOUT, mergeLayout, splitContent, splitPatch, type LayoutContent } from "./layout";
import { closeOptions } from "./options";
import { othersChanged, rebase } from "./rebase";
import { openSeo } from "./seo";
import { refreshServices, startServices } from "./services";
import { brandHtml } from "../lib/text";
import { editedText, startText, finishTextEditing } from "./text";
import { openUnfinished } from "./unfinished";
import { closePanel, confirmDialog, h, ignoreStrayClicks, root, toast } from "./ui";

/** Shared editor state, handed to the text, photo, SEO and history parts. */
export interface Editor {
  page: string;
  lang: Lang;
  other: Lang;
  user: User;
  /** The version on the server (draft or live). */
  saved: PageContent;
  /** saved + this session's unsaved edits. */
  current: PageContent;
  /** Change current. Edits with the same group (e.g. one typing session) undo together. */
  change(mutate: (c: PageContent) => void, group?: string): void;
  /** Redraw the page from current. `skip` is left alone (the text being typed in). */
  render(skip?: Element): void;
  imageUrl(src: string): string;
  /** Show a just-uploaded photo from the computer until it can be loaded from the server. */
  previews: Map<string, string>;
  /** Put saved versions in place (after a restore or discard), dropping unsaved edits. Either part may be left out. */
  replaceContent(parts: { page?: PageContent; layout?: LayoutContent }): void;
  isDirty(): boolean;
  refreshStatus(): Promise<void>;
  handleError(err: unknown): void;
}

const MIN_WIDTH = 1024;
const FLAG_COOKIE = "rr_editor";

async function main() {
  document.head.append(Object.assign(document.createElement("style"), { textContent: css }));
  // Room at the bottom of the page for the toolbar or a notice.
  document.documentElement.classList.add("rr-has-bar");
  let user: User | null = null;
  try {
    user = await api.me();
  } catch {
    // Server unreachable: show nothing rather than a broken editor.
    return;
  }
  if (!user) return showLoggedOut();
  if (window.innerWidth < MIN_WIDTH) return showSmallScreen(user);

  const page = document.body.dataset.page ?? "";
  const lang = (document.documentElement.lang === "es" ? "es" : "en") as Lang;
  if (!(page in PAGE_NAMES)) return;
  let content;
  try {
    content = await loadContent(page);
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), "error");
    return;
  }
  start(user, page, lang, content);
}

/** The page's content and the header and footer's, as the editor holds them. */
async function loadContent(page: string): Promise<PageContent> {
  const [data, layout] = await Promise.all([api.content(page), api.content(LAYOUT)]);
  // A draft saved before buttons were editable has none.
  data.content.buttons ??= {};
  return mergeLayout(data.content, layout.content as LayoutContent);
}

function start(user: User, page: string, lang: Lang, content: PageContent) {
  document.documentElement.classList.add("rr-editor-on");
  useAdminAddress(root);
  const undoStack: { snapshot: PageContent; group?: string }[] = [];
  let status: DraftStatus | null = null;

  const ed: Editor = {
    page,
    lang,
    other: lang === "en" ? "es" : "en",
    user,
    saved: clone(content),
    current: clone(content),
    previews: new Map(),
    change(mutate, group) {
      const last = undoStack[undoStack.length - 1];
      if (!group || last?.group !== group) undoStack.push({ snapshot: clone(ed.current), group });
      if (undoStack.length > 200) undoStack.shift();
      mutate(ed.current);
      updateBar();
    },
    render(skip) {
      render(ed, skip);
      updateBar();
    },
    imageUrl(src) {
      const preview = ed.previews.get(src);
      if (preview) return preview;
      // Uploaded photos aren't on the live site until published (and the site rebuilt).
      return src.startsWith("/assets/img/uploads/") ? `/api/image/?src=${encodeURIComponent(src)}` : src;
    },
    replaceContent(parts) {
      const now = splitContent(ed.saved);
      const page = parts.page ?? now.page;
      page.buttons ??= {};
      ed.saved = mergeLayout(page, parts.layout ?? now.layout);
      ed.current = clone(ed.saved);
      undoStack.length = 0;
      ed.render();
    },
    isDirty: () => diff(ed.saved, ed.current, page).count > 0,
    async refreshStatus() {
      try {
        status = await api.status();
      } catch (err) {
        ed.handleError(err);
      }
      updateBar();
    },
    handleError(err) {
      if (err instanceof ApiError && err.status === 401) return sessionEnded();
      toast(err instanceof Error ? err.message : String(err), "error");
    },
  };

  // --- Toolbar ---------------------------------------------------------------------------
  const statusText = h("span", { class: "rr-bar__status" });
  const btn = (label: string, onclick: () => void, extra: Record<string, string> = {}) =>
    h("button", { class: `rr-btn ${extra.class ?? ""}`, type: "button", title: extra.title, onclick: () => onclick() }, label);
  const undoBtn = btn("↶ Undo", undo, { title: "Undo the last change (Ctrl+Z)" });
  const saveBtn = btn("Save draft", save, { class: "rr-btn--primary", title: "Save your changes without putting them live (Ctrl+S)" });
  const publishBtn = btn("Publish", publish, { class: "rr-btn--gold", title: "Put all saved changes on the live website" });
  const discardBtn = btn("Discard draft", discard, { class: "rr-btn--quiet", title: "Throw away all unpublished changes" });
  const bar = h(
    "div",
    { class: "rr-bar", role: "toolbar", "aria-label": "Website editor" },
    h(
      "div",
      { class: "rr-bar__left" },
      h("span", { class: "rr-badge" }, "Editing"),
      h("span", { class: "rr-bar__page" }, `${PAGE_NAMES[page]} · ${LANG_NAMES[lang]}`),
      statusText,
    ),
    h(
      "div",
      { class: "rr-bar__right" },
      undoBtn,
      btn("SEO", () => openSeo(ed), { title: "Google title and description for this page" }),
      btn("SEO check", () => openHealth(ed), { title: "Check every page for SEO issues" }),
      btn("History", () => openHistory(ed), { title: "Earlier versions of this page" }),
      btn("Business", () => openBusiness(ed), { title: "Business name, phone, email, social profiles and service area (all pages)" }),
      h("span", { class: "rr-bar__sep" }),
      discardBtn,
      saveBtn,
      publishBtn,
      h("span", { class: "rr-bar__sep" }),
      h("span", { class: "rr-bar__user", title: user.email }, user.name),
      btn("Log out", logout, { class: "rr-btn--quiet" }),
    ),
  );
  root.append(bar);

  function updateBar() {
    const { count } = diff(ed.saved, ed.current, page);
    undoBtn.disabled = undoStack.length === 0;
    saveBtn.disabled = count === 0 || Boolean(saving);
    const draftPages = status?.hasDraft ? status.pages.map((p) => DRAFT_NAMES[p] ?? p) : [];
    publishBtn.disabled = count === 0 && !status?.hasDraft;
    discardBtn.disabled = count === 0 && !status?.hasDraft;
    statusText.className = `rr-bar__status ${count ? "is-unsaved" : draftPages.length ? "is-draft" : "is-live"}`;
    statusText.textContent = count
      ? `${count} unsaved change${count > 1 ? "s" : ""}`
      : draftPages.length
        ? `Saved, not live yet: ${draftPages.join(", ")}${status?.photos ? ` + ${status.photos} photo${status.photos > 1 ? "s" : ""}` : ""}`
        : status
          ? "Everything is live"
          : "";
  }

  // --- Actions -----------------------------------------------------------------------------
  function undo() {
    finishTextEditing();
    finishButtonEditing(true);
    closeOptions();
    // Skip steps that changed nothing (e.g. a text opened and cancelled).
    const now = JSON.stringify(ed.current);
    while (undoStack.length && JSON.stringify(undoStack[undoStack.length - 1].snapshot) === now) undoStack.pop();
    const last = undoStack.pop();
    if (!last) return updateBar();
    ed.current = last.snapshot;
    ed.render();
    closePanel();
  }

  let saving: Promise<boolean> | null = null;
  /** What the running save sends. */
  let sending = "";
  let publishing = false;

  /** Save the draft. While a save is running the next one waits for it (Publish right after Save draft, Ctrl+S twice). */
  function save(): Promise<boolean> {
    finishTextEditing();
    finishButtonEditing(true);
    if (saving && JSON.stringify(ed.current) === sending) return saving; // it's all in the running one
    const run: Promise<boolean> = (saving ? saving.then((ok) => ok && saveNow()) : saveNow()).finally(() => {
      if (saving !== run) return;
      saving = null;
      updateBar();
    });
    saving = run;
    updateBar();
    return run;
  }

  /** Texts stay open: after waiting for another save, the editor may be typing in the next one. */
  async function saveNow(): Promise<boolean> {
    sending = JSON.stringify(ed.current);
    const { patch, count } = diff(ed.saved, ed.current, page);
    if (!count) return true;
    for (const field of ["title", "description"] as const)
      for (const [l, v] of Object.entries(patch.seo?.[field] ?? {}))
        if (!String(v).trim()) {
          toast(`The ${field === "title" ? "SEO title" : "meta description"} (${LANG_NAMES[l as Lang]}) can't be empty.`, "error");
          openSeo(ed);
          return false;
        }
    if (patch.seo?.custom_schema !== undefined) {
      try {
        checkCustomSchema(patch.seo.custom_schema);
      } catch (err) {
        toast(`Custom structured data: ${err instanceof Error ? err.message : String(err)}`, "error");
        openSeo(ed);
        return false;
      }
    }
    for (const [l, v] of Object.entries(patch.seo?.schema_override ?? {})) {
      try {
        checkCustomSchema(v, { max: SCHEMA_OVERRIDE_MAX });
      } catch (err) {
        toast(`Edited structured data (${LANG_NAMES[l as Lang]}): ${err instanceof Error ? err.message : String(err)}`, "error");
        return false;
      }
    }
    saveBtn.textContent = "Saving…";
    try {
      // The page and the header and footer are separate files: each is saved if it changed.
      const parts = splitPatch(patch);
      let dropped = 0;
      let sent = clone(ed.current);
      for (const target of ["page", "layout"] as const) {
        if (isEmptyPatch(parts[target])) continue;
        const res = await api.save(target === "page" ? page : LAYOUT, parts[target]);
        dropped += res.dropped.length;
        // The server's version can include another editor's changes to other texts. On top come the
        // edits made here since the save began, and the other file's, in case saving that one fails.
        const withAnswer = (c: PageContent) => {
          const { page, layout } = splitContent(c);
          return target === "page" ? mergeLayout(res.content, layout) : mergeLayout(page, res.content as LayoutContent);
        };
        const now = withAnswer(sent);
        ed.saved = withAnswer(ed.saved);
        ed.current = rebase(page, now, sent, ed.current);
        // Going back to a version without the other editor's changes would delete them.
        if (othersChanged(page, sent, now)) undoStack.length = 0;
        sent = now;
      }
      ed.render(editedText());
      await ed.refreshStatus();
      if (dropped) toast("Draft saved, except your changes to a part of the page that another editor deleted in the meantime.", "info", 10000);
      else toast("Draft saved. It isn't live yet: click Publish when you're ready.");
      return true;
    } catch (err) {
      ed.handleError(err);
      return false;
    } finally {
      saveBtn.textContent = "Save draft";
      updateBar();
    }
  }

  async function publish() {
    if (publishing) return;
    publishing = true;
    try {
      await askAndPublish();
    } finally {
      publishing = false;
    }
  }

  async function askAndPublish() {
    if ((saving || ed.isDirty()) && !(await save())) return;
    await ed.refreshStatus();
    if (!status?.hasDraft) return toast("There's nothing new to publish.", "info");
    const pages = status.pages.map((p) => DRAFT_NAMES[p] ?? p);
    const ok = await confirmDialog({
      title: "Publish to the live website?",
      body: [
        h("p", {}, "These pages will change: ", h("strong", {}, pages.join(", ") || "photos only"), "."),
        ...(businessUnsaved() ? ["Your changes to the business settings aren't saved yet, so they aren't in this. Open Business to save them first."] : []),
        "The live website updates about 1 to 2 minutes after you publish.",
      ],
      confirm: "Publish",
    });
    if (ok) await putLive();
  }

  /** Publish what is saved. */
  async function putLive() {
    publishBtn.disabled = true;
    publishBtn.textContent = "Publishing…";
    try {
      await api.publish();
      toast("Published! The live website will show your changes in about 1 to 2 minutes.", "ok", 8000);
    } catch (err) {
      if (err instanceof ApiError && err.problems?.length) openUnfinished(ed, err.problems, putLive);
      else ed.handleError(err);
    } finally {
      publishBtn.textContent = "Publish";
      await ed.refreshStatus();
    }
  }

  async function discard() {
    finishTextEditing();
    finishButtonEditing(true);
    const ok = await confirmDialog({
      title: "Discard all unpublished changes?",
      body: [
        "This throws away every change that isn't live yet, on all pages, including saved drafts and uploaded photos.",
        "The live website stays as it is. This can't be undone.",
      ],
      confirm: "Discard changes",
      danger: true,
    });
    if (!ok) return;
    try {
      // A save on its way would start a new draft right after.
      await saving;
      await api.discard();
      const fresh = splitContent(await loadContent(page));
      ed.replaceContent(fresh);
      await Promise.all([ed.refreshStatus(), refreshServices()]);
      forgetBusiness();
      closePanel();
      api.settings().then((res) => previewSettings(res.settings), () => {}); // the live phone and email again
      toast("Unpublished changes discarded.");
    } catch (err) {
      ed.handleError(err);
    }
  }

  async function logout() {
    if (ed.isDirty() || businessUnsaved()) {
      const ok = await confirmDialog({
        title: "Log out without saving?",
        body: ["You have changes that aren't saved. They will be lost."],
        confirm: "Log out anyway",
        danger: true,
      });
      if (!ok) return;
    }
    leaving = true;
    await api.logout().catch(() => {});
    clearFlag();
    location.href = publicAddress();
  }

  function sessionEnded() {
    toast("You've been logged out. Your changes are still on this page: log in again at /admin in another tab, then come back here and click Save draft.", "error", 15000);
  }

  // --- Keyboard, leaving the page ------------------------------------------------------------
  let leaving = false;
  document.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      save();
    } else if (mod && e.key.toLowerCase() === "z" && !e.shiftKey && !isTyping(e.target)) {
      e.preventDefault();
      undo();
    }
  });
  window.addEventListener("beforeunload", (e) => {
    if (!leaving && (saving || ed.isDirty() || businessUnsaved())) e.preventDefault();
  });

  // The page's script doesn't know a contact form added since it ran: nothing is sent while editing.
  document.addEventListener("submit", (e) => { if ((e.target as Element).matches("form[data-mailto-form]")) e.preventDefault(); });
  settle(document);
  ignoreStrayClicks();
  startText(ed);
  startImages(ed);
  startButtons(ed);
  startItems(ed);
  startServices(ed);
  // Phone, email and social icons (footer, contact card) come from Business settings.
  document.addEventListener("click", (e) => {
    const target = e.target as Element | null;
    if (!target?.closest?.('[data-setting], .socials a') || root.contains(target)) return;
    e.preventDefault();
    e.stopPropagation();
    openBusiness(ed);
  }, true);
  ed.render();
  ed.refreshStatus();
  // Show the draft's phone and email in the footer and contact card (the page shows the live ones).
  api.settings().then((res) => previewSettings(res.settings), () => {});
  // Arriving from "Go there" in the SEO check on another page.
  openFromAddress(ed);
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.matches("textarea, input:not([type=checkbox], [type=radio])"));

/** Put the content into the page: its added sections, its lists, every marked text, photo and button, and the tab title. */
function render(ed: Editor, skip?: Element) {
  syncItems((scope) => {
    fill(ed, scope);
    previewAgain(scope);
    adminLinks(scope);
  });
  fill(ed, document, skip);
  drawRings();
  document.title = ed.current.seo.title[ed.lang];
}

/** Every marked text, photo and button in a part of the page. */
function fill(ed: Editor, scope: ParentNode, skip?: Element) {
  const { current, lang } = ed;
  scope.querySelectorAll<HTMLElement>("[data-edit]").forEach((el) => {
    if (el === skip) return;
    const value = current.text[el.dataset.edit!]?.[lang];
    if (value === undefined) return;
    const html = el.hasAttribute("data-brand") ? brandHtml(value) : textToHtml(value);
    if (el.innerHTML !== html) el.innerHTML = html;
  });
  scope.querySelectorAll<HTMLImageElement>("img[data-edit-image]").forEach((img) => {
    const data = current.images[img.dataset.editImage!];
    if (!data) return;
    const url = ed.imageUrl(data.src);
    if (img.getAttribute("src") !== url) {
      // The smaller copies (srcset) are of the published photo; show the chosen one as it is.
      img.removeAttribute("srcset");
      img.removeAttribute("sizes");
      img.src = url;
    }
    img.alt = data.alt[lang];
    img.width = data.width;
    img.height = data.height;
    img.style.objectPosition = data.position ?? "";
  });
  scope.querySelectorAll<HTMLAnchorElement>("a[data-edit-button]").forEach((a) => {
    const button = current.buttons[a.dataset.editButton!];
    if (!button) return;
    const label = a.querySelector<HTMLElement>("[data-button-text]");
    if (label && label.textContent !== button.text[lang]) label.textContent = button.text[lang];
    let href: string;
    try {
      href = toAdmin(resolveLink(button.link, lang, ed.page));
    } catch {
      return;
    }
    if (a.getAttribute("href") !== href) a.setAttribute("href", href);
    if (opensNewTab(button.link)) {
      a.target = "_blank";
      a.rel = "noopener";
    } else {
      a.removeAttribute("target");
      a.removeAttribute("rel");
    }
  });
}

function clearFlag() {
  document.cookie = `${FLAG_COOKIE}=; Path=/; Max-Age=0; Secure; SameSite=Strict`;
}

function showLoggedOut() {
  // The login expired or was removed: say so once, and stop loading the editor on every page.
  clearFlag();
  root.append(
    h("div", { class: "rr-bar rr-bar--notice" }, h("span", {}, "Your editing session has ended."), h("a", { class: "rr-btn rr-btn--primary", href: "/admin/" }, "Log in again")),
  );
}

function showSmallScreen(user: User) {
  root.append(
    h(
      "div",
      { class: "rr-bar rr-bar--notice" },
      h("span", {}, `Hi ${user.name}! Editing works on a laptop or desktop computer.`),
      h("button", { class: "rr-btn", type: "button", onclick: async () => { await api.logout().catch(() => {}); clearFlag(); location.href = publicAddress(); } }, "Log out"),
    ),
  );
}

main();
