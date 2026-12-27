// SEO check: one list of issues across every page and both languages, from the draft (with this page's
// unsaved edits), each with a "Go there" button. What it looks for is in issues.ts. "It's fine" hides
// something that only needs a look on this computer.
import type { Editor } from "./editor";
import { loadAll, type AllContent } from "./drafts";
import { goTo } from "./goto";
import { findIssues, type Level } from "./issues";
import { DRAFT_NAMES, LANG_NAMES } from "./model";
import { closePanel, h, panel } from "./ui";

const OK_KEY = "rr-seo-ok";
const LEVELS: Record<Level, string> = { fix: "To fix", improve: "To improve", check: "To check" };

const okIds = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(OK_KEY) ?? "[]"));
  } catch {
    return new Set();
  }
};
const markOk = (id: string) => {
  const ids = okIds();
  ids.add(id);
  localStorage.setItem(OK_KEY, JSON.stringify([...ids]));
};

export async function openHealth(ed: Editor) {
  const body = h("div", { class: "rr-health" }, h("p", { class: "rr-field__hint" }, "Checking every page…"));
  const shell = panel("SEO check", [body]);
  let all: AllContent;
  try {
    all = await loadAll(ed);
  } catch (err) {
    body.replaceChildren(h("p", { class: "rr-field__hint" }, "The pages couldn't be checked."));
    return ed.handleError(err);
  }
  if (!shell.isConnected) return;

  const show = () => {
    const ok = okIds();
    const issues = findIssues(all).filter((i) => !ok.has(i.id));
    const counts = (level: Level) => issues.filter((i) => i.level === level).length;
    const summary = issues.length
      ? `${counts("fix")} to fix · ${counts("improve")} to improve · ${counts("check")} to check`
      : "Everything looks good.";
    const groups = (["fix", "improve", "check"] as Level[])
      .filter((level) => counts(level))
      .map((level) =>
        h(
          "section",
          { class: "rr-seo" },
          h("h3", {}, LEVELS[level]),
          h(
            "ul",
            { class: "rr-health__list" },
            ...issues
              .filter((i) => i.level === level)
              .map((i) =>
                h(
                  "li",
                  { class: `rr-health__item is-${i.level}` },
                  h("div", { class: "rr-health__where" }, i.page === "site" ? "Business settings" : `${DRAFT_NAMES[i.page]} · ${LANG_NAMES[i.lang!]}`),
                  h("div", { class: "rr-health__msg" }, i.message),
                  h(
                    "div",
                    { class: "rr-health__actions" },
                    h("button", { class: "rr-btn rr-btn--sm", type: "button", onclick: () => goTo(ed, i.target) }, "Go there"),
                    i.level === "check"
                      ? h("button", { class: "rr-btn rr-btn--sm rr-btn--quiet", type: "button", title: "Hide this from the list on this computer", onclick: () => { markOk(i.id); show(); } }, "It's fine")
                      : null,
                  ),
                ),
              ),
          ),
        ),
      );
    body.replaceChildren(
      h("p", { class: "rr-field__hint" }, "Every page in both languages, as it will be after you Publish (including unsaved changes on this page)."),
      h("p", { class: `rr-health__summary${issues.length ? "" : " is-good"}` }, summary),
      ...groups,
      h("div", { class: "rr-card__actions" }, h("button", { class: "rr-btn rr-btn--primary", type: "button", onclick: () => closePanel() }, "Done")),
    );
  };
  show();
}
