// Publishing is refused while something added still has starter text or a placeholder photo (the
// server decides: unfinishedPages in api/_lib/content.js). This lists what is left, with a way to
// each spot, and offers to hide unfinished sections and publish the rest.
import { api, type Problem } from "./api";
import type { Editor } from "./editor";
import { goTo } from "./goto";
import { LAYOUT, LAYOUT_PREFIX } from "./layout";
import { DRAFT_NAMES, LANG_NAMES, type Lang } from "./model";
import type { PageKey } from "../lib/site";
import { dialog, h } from "./ui";

const WHAT: Record<Problem["kind"], string> = {
  starter: "still has the example text", empty: "has an empty text", photo: "needs a photo", video: "needs a video", missing: "is incomplete",
};

/** "“Card” still has the example text (English and Español)", each once. */
function describe(problems: Problem[]): string[] {
  const lines = new Map<string, { langs: Set<Lang>; ids: Set<string> }>();
  for (const p of problems) {
    const what = `${p.id === p.section?.id ? "The section" : `“${p.name}”`} ${WHAT[p.kind]}`;
    const line = lines.get(what) ?? { langs: new Set(), ids: new Set() };
    lines.set(what, line);
    line.ids.add(p.id);
    if (p.lang) line.langs.add(p.lang);
  }
  return [...lines].map(([what, { langs, ids }]) => `${ids.size > 1 ? `${ids.size} × ` : ""}${what}${langs.size ? ` (${[...langs].map((l) => LANG_NAMES[l]).join(" and ")})` : ""}`);
}

/** `publish` publishes what is saved. */
export function openUnfinished(ed: Editor, problems: Problem[], publish: () => Promise<void>) {
  // One entry per added section, or per item in the page's own lists.
  const groups = new Map<string, Problem[]>();
  for (const p of problems) {
    const key = `${p.page}:${p.section?.id ?? p.id}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const sections = [...groups.values()].flatMap(([p]) => (p.section ? [{ page: p.page, id: p.section.id }] : []));
  const canHide = sections.length === groups.size;

  const there = (all: Problem[]) => {
    const p = all.find((x) => (x.page === ed.page || x.page === LAYOUT) && (!x.lang || x.lang === ed.lang)) ?? all[0];
    close();
    goTo(ed, { page: p.page as PageKey, lang: p.lang ?? ed.lang, open: `${p.kind === "photo" ? "image" : p.kind === "video" ? "section" : "text"}:${p.page === LAYOUT ? LAYOUT_PREFIX : ""}${p.key}` });
  };
  const hideAndPublish = async () => {
    hideBtn.disabled = true;
    hideBtn.textContent = "Publishing…";
    try {
      for (const page of new Set(sections.map((s) => s.page))) {
        const set = Object.fromEntries(sections.filter((s) => s.page === page).map((s) => [s.id, { hidden: true }]));
        const res = await api.save(page, { sections: { set } });
        if (page === ed.page) ed.replaceContent({ page: res.content });
      }
    } catch (err) {
      close();
      return ed.handleError(err);
    }
    close();
    await publish();
  };
  const many = sections.length > 1;
  const hideBtn = h("button", { class: "rr-btn rr-btn--primary", type: "button", onclick: hideAndPublish }, many ? "Hide them and publish" : "Hide it and publish");
  const { close } = dialog("Almost ready to publish", [
    h("p", {}, "Your changes are saved. This still has to be finished first, in both languages:"),
    h(
      "ul",
      { class: "rr-health__list" },
      ...[...groups.values()].map((all) =>
        h(
          "li",
          { class: "rr-health__item is-fix" },
          h("span", { class: "rr-health__where" }, `${DRAFT_NAMES[all[0].page] ?? all[0].page} · ${all[0].section ? `${all[0].section.name} section` : all[0].name}`),
          ...describe(all).map((line) => h("span", { class: "rr-health__msg" }, line)),
          h("div", { class: "rr-health__actions" }, h("button", { class: "rr-btn rr-btn--sm", type: "button", onclick: () => there(all) }, "Go there")),
        ),
      ),
    ),
    h("p", {}, canHide
      ? `Not ready yet? Hide the ${many ? "sections" : "section"} for now: visitors won't see ${many ? "them" : "it"}, and you can show ${many ? "them" : "it"} again later.`
      : "Finish these, or delete them, and click Publish again."),
    h("div", { class: "rr-dialog__actions" }, h("button", { class: "rr-btn", type: "button", onclick: () => close() }, "Close"), canHide ? hideBtn : null),
  ], { medium: true });
}
