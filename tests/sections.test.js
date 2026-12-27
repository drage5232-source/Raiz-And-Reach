// Adding, moving and removing sections and list items: the definitions, the API's rules
// (against a fake GitHub), what two editors at once end up with, restore, the check before
// publishing, and the change the editor sends.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { beforeEach, describe, test } from "node:test";
import "./ts-hooks.js";
import { FakeGitHub } from "./fake-github.js";
import { createSession, hashPassword } from "../api/_lib/auth.js";
import { applyPatch, contentPath, restoreValues, serialize } from "../api/_lib/content.js";
import { ICON_CHOICES, ITEM_TYPES, PAGE_STRUCTURE, PLACEHOLDER, SECTION_TYPES } from "../api/_lib/sections.js";
import { applyStructure, diffStructure, duplicateSection, newId, readStructure, renumber, unfinished, youtubeId } from "../api/_lib/structure.js";
import contentApi from "../api/content.js";
import draftApi from "../api/draft.js";
import historyApi from "../api/history.js";

const { diff } = await import("../src/editor/model.ts");
const { mergeLayout, splitContent, splitPatch } = await import("../src/editor/layout.ts");
const { othersChanged, rebase } = await import("../src/editor/rebase.ts");
const { icon } = await import("../src/lib/icons.ts");

const ROOT = new URL("../", import.meta.url);
const NAMES = Object.keys(PAGE_STRUCTURE);
const PAGES = NAMES.filter((n) => n !== "layout");
const files = Object.fromEntries(NAMES.map((n) => [n, readFileSync(new URL(contentPath(n), ROOT), "utf8").replace(/\r\n/g, "\n")]));
const page = (name) => JSON.parse(files[name]);

const S1 = "s-aaaaaaa1";
const S2 = "s-aaaaaaa2";
const X1 = "x-bbbbbbb1";
const X2 = "x-bbbbbbb2";
const X3 = "x-bbbbbbb3";
const both = (en, es = `${en} (es)`) => ({ en, es });
const refuses = (fn, message) => assert.throws(fn, (err) => err.status === 400 && message.test(err.message) || assert.fail(`${err.status} ${err.message}`));

/** Every text, photo and button the structure needs is there, and nothing of removed parts is left. */
function assertComplete(name, content) {
  const { keys } = readStructure(name, content);
  for (const part of ["text", "images", "buttons"]) {
    for (const key of keys[part].keys()) assert.ok(content[part][key], `${name}: missing ${part} ${key}`);
    for (const key of Object.keys(content[part])) if (/^[sx]-/.test(key)) assert.ok(keys[part].has(key), `${name}: left over ${part} ${key}`);
  }
}

describe("definitions", () => {
  test("today's content has everything they name, and saving leaves the files byte for byte the same", () => {
    for (const name of NAMES) {
      const content = page(name);
      const { keys } = readStructure(name, content);
      for (const part of ["text", "images", "buttons"]) for (const key of keys[part].keys()) assert.ok(content[part][key], `${name}: ${key}`);
      assert.deepEqual(unfinished(name, content), [], name);
      const saved = applyPatch(content, {}, name);
      assert.equal(saved.changed, false, name);
      assert.equal(serialize(saved.content), files[name], name);
      assert.equal(serialize(restoreValues(content, content, name)), files[name], name);
    }
  });

  test("starter texts are in both languages, icons and the placeholder exist, limits make sense", () => {
    for (const [name, type] of [...Object.entries(SECTION_TYPES), ...Object.entries(ITEM_TYPES)]) {
      assert.ok(type.name, name);
      for (const field of [...Object.values(type.text ?? {}), ...Object.values(type.buttons ?? {})]) {
        assert.equal(Boolean(field.en), Boolean(field.es), name);
        assert.ok(field.en || field.optional, name);
      }
      for (const field of ["text", "images", "buttons"].flatMap((p) => Object.values(type[p] ?? {}))) if (field.when) assert.equal(type.options[field.when].kind, "switch", name);
      for (const list of Object.values(type.lists ?? {})) assert.ok(ITEM_TYPES[list.item] && list.min <= list.start && list.start <= list.max, name);
    }
    for (const name of NAMES)
      for (const list of Object.values(PAGE_STRUCTURE[name].lists)) assert.ok(ITEM_TYPES[list.item] && list.min <= list.builtin.length && list.builtin.length <= list.max, name);
    for (const name of ICON_CHOICES) assert.match(icon(name), /<svg/, name);
    assert.ok(existsSync(new URL(`public${PLACEHOLDER.src}`, ROOT)));
  });

  test("ids are random and well formed; YouTube addresses give their id", () => {
    const ids = Array.from({ length: 500 }, () => newId("s"));
    assert.equal(new Set(ids).size, 500);
    for (const id of ids) assert.match(id, /^s-[a-z0-9]{8}$/);
    const id = "dQw4w9WgXcQ";
    for (const v of [id, `https://www.youtube.com/watch?v=${id}`, `https://www.youtube.com/watch?si=x&v=${id}&t=10`, `https://youtu.be/${id}?si=abc`, `youtube.com/shorts/${id}`, `https://www.youtube-nocookie.com/embed/${id}`])
      assert.equal(youtubeId(v), id, v);
    assert.equal(youtubeId(""), "");
    for (const v of ["https://vimeo.com/123456789", "https://evil.test/watch?v=dQw4w9WgXcQ", "javascript:alert(1)", `${id}x`, 5]) assert.equal(youtubeId(v), null, String(v));
  });
});

describe("adding sections", () => {
  test("every type can be added to every page, complete with starter content that can't be published", () => {
    for (const name of PAGES)
      for (const [type, def] of Object.entries(SECTION_TYPES)) {
        const add = () => applyPatch(page(name), { sections: { add: [{ id: S1, type }], order: ["hero", S1] } }, name);
        if (def.pages && !def.pages.includes(name)) {
          refuses(add, /already has one/);
          continue;
        }
        const { content, changed, summary } = add();
        assert.ok(changed);
        assert.equal(summary, "1 section added");
        assert.equal(content.order[1], S1);
        assert.deepEqual(content.order.filter((id) => id !== S1), PAGE_STRUCTURE[name].sections);
        assertComplete(name, content);
        for (const [list, { items, def: d }] of readStructure(name, content).lists) if (list.startsWith(S1)) assert.equal(items.length, d.start, list);
        if (type !== "contact-form") assert.ok(unfinished(name, content).length, `${type} is ready to publish as it is`);
        // Nothing of the page itself changed.
        for (const part of ["seo", "text", "images", "buttons"])
          for (const [key, value] of Object.entries(page(name)[part])) assert.deepEqual(content[part][key], value);
      }
  });

  test("the editor's texts, options and items are kept; removing the section leaves no trace", () => {
    const { content } = applyPatch(
      page("faqs"),
      {
        sections: { add: [{ id: S1, type: "questions", options: { background: "dark", intro: true } }], order: ["hero", "questions", S1] },
        lists: { [`${S1}.questions`]: { add: [{ id: X1 }], order: [X1] }, [`${X1}.paragraphs`]: { add: [{ id: X2 }, { id: X3 }], order: [X3, X2] } },
        text: { [`${S1}.title`]: both("More"), [`${X1}.question`]: both("Why?"), [X2]: both("Second"), [X3]: both("First") },
      },
      "faqs",
    );
    assert.deepEqual(content.sections[S1], { type: "questions", options: { background: "dark", eyebrow: true, intro: true }, hidden: false });
    assert.deepEqual(content.lists, { [`${S1}.questions`]: [{ id: X1 }], [`${X1}.paragraphs`]: [{ id: X3 }, { id: X2 }] });
    assert.deepEqual(content.text[X3], both("First"));
    assertComplete("faqs", content);
    const gone = applyPatch(content, { sections: { remove: [S1] } }, "faqs");
    assert.equal(gone.summary, "1 section removed");
    assert.equal(serialize(gone.content), files.faqs);
  });

  test("hide, options and moving; hidden sections don't hold up publishing", () => {
    let { content } = applyPatch(page("home"), { sections: { add: [{ id: S1, type: "text" }, { id: S2, type: "cta" }], order: ["hero", S1, "services", S2, "contact"] } }, "home");
    assert.deepEqual(content.order, ["hero", S1, "services", S2, "contact"]);
    ({ content } = applyPatch(content, { sections: { set: { [S1]: { hidden: true }, [S2]: { options: { style: "band" } } }, order: ["hero", S2, "services", "contact", S1], moved: true } }, "home"));
    assert.deepEqual(content.order, ["hero", S2, "services", "contact", S1]);
    assert.equal(content.sections[S1].hidden, true);
    assert.equal(content.sections[S2].options.style, "band");
    assert.deepEqual([...new Set(unfinished("home", content).map((p) => p.id))], [S2]);
  });

  test("unknown or invalid changes are refused", () => {
    const save = (patch, name = "home") => () => applyPatch(page(name), patch, name);
    const add = (more) => save({ sections: { add: [{ id: S1, type: "text", ...more }] } });
    refuses(save({ section: {} }), /Unknown field "section"/);
    refuses(add({ type: "html" }), /Unknown section type/);
    refuses(add({ type: "constructor" }), /Unknown section type/);
    refuses(add({ id: "hero2" }), /invalid id/);
    refuses(add({ id: "s-<script>" }), /invalid id/);
    refuses(add({ options: { background: "red" } }), /invalid value/);
    refuses(add({ options: { css: "x" } }), /unknown option/);
    refuses(add({ html: "x" }), /invalid change/);
    refuses(add({ hidden: "yes" }), /invalid change/);
    refuses(add({ type: "video", options: { video: "https://evil.test/x" } }), /isn't a YouTube address/);
    refuses(save({ sections: { add: [{ id: S1, type: "text" }, { id: S1, type: "text" }] } }), /added twice/);
    refuses(save({ sections: { add: {} } }), /invalid change/);
    refuses(save({ sections: { html: 1 } }), /unknown field/);
    refuses(save({ sections: [] }), /invalid change/);
    refuses(save({ sections: null }), /invalid change/);
    refuses(save({ sections: { remove: ["services"] } }), /can't be deleted/);
    refuses(save({ sections: { set: { services: { hidden: true } } } }), /can't be changed or hidden/);
    refuses(save({ sections: { order: ["hero", "contact", "services"], moved: true } }), /can't be moved/);
    refuses(save({ sections: { add: [{ id: S1, type: "text" }], order: [S1, "hero"] } }), /above the top/);
    refuses(save({ sections: { add: [{ id: S1, type: "contact-form" }, { id: S2, type: "contact-form" }] } }, "faqs"), /already has one/);
    refuses(save({ sections: { add: [{ id: S1, type: "text" }] } }, "layout"), /have no sections/);
    refuses(save({ sections: { add: [{ id: S1, type: "text" }] }, text: { [`${S1}.html`]: both("x") } }), /Unknown text/);
    refuses(save({ sections: { add: [{ id: S1, type: "text" }] }, text: { [`${S1}.title`]: both("") } }), /can't be empty/);
    refuses(save({ text: { constructor: both("x") } }), /Unknown text/);
    refuses(save({ lists: { nope: { add: [] } } }), /Unknown list/);
    refuses(save({ lists: [] }), /invalid change/);
    refuses(() => applyPatch(page("home"), { sections: { add: [] } }), /Unknown page/);
    const many = (n) => ({ sections: { add: Array.from({ length: n }, () => ({ id: newId("s"), type: "cta" })) } });
    assert.equal(Object.keys(applyPatch(page("home"), many(15), "home").content.sections).length, 15);
    refuses(save(many(16)), /up to 15/);
  });
});

describe("list items", () => {
  test("every list of the site: add up to the most, remove down to the least, no further", () => {
    for (const name of NAMES)
      for (const [list, { def, items }] of readStructure(name, page(name)).lists) {
        const add = (n) => ({ lists: { [list]: { add: Array.from({ length: n }, () => ({ id: newId("x") })) } } });
        const { content } = applyPatch(page(name), add(def.max - items.length), name);
        assertComplete(name, content);
        assert.equal(readStructure(name, content).lists.get(list).items.length, def.max, list);
        refuses(() => applyPatch(page(name), add(def.max - items.length + 1), name), /up to/);
        const remove = (n) => ({ lists: { [list]: { remove: items.slice(0, n).map((i) => i.id) } } });
        assertComplete(name, applyPatch(page(name), remove(items.length - def.min), name).content);
        refuses(() => applyPatch(page(name), remove(items.length - def.min + 1), name), /at least/);
      }
  });

  test("a new question goes where it was put, with its answer; a deleted one takes its texts along", () => {
    const { content, summary } = applyPatch(
      page("faqs"),
      { lists: { faqs: { add: [{ id: X1 }], remove: ["faq3"], order: ["faq1", X1, "faq2", "faq4", "faq5", "faq6", "faq7"] }, [`${X1}.paragraphs`]: { add: [{ id: X2 }] } }, text: { [`${X1}.question`]: both("New?"), [X2]: both("Yes.") } },
      "faqs",
    );
    assert.equal(summary, "1 item added, 1 item removed");
    assert.deepEqual(content.lists.faqs.map((i) => i.id), ["faq1", X1, "faq2", "faq4", "faq5", "faq6", "faq7"]);
    for (const key of ["question", "answer_1", "answer_2", "answer_3"]) assert.ok(!(`faq3.${key}` in content.text), key);
    assert.deepEqual(content.text[`${X1}.question`], both("New?"));
    assertComplete("faqs", content);
  });

  test("deleting a designed item and putting it back (Undo after saving) gives the same page", () => {
    const before = page("faqs");
    const deleted = applyPatch(before, { lists: { faqs: { remove: ["faq3"] } } }, "faqs").content;
    const { patch } = diff(mergeLayout(deleted, page("layout")), mergeLayout(before, page("layout")), "faqs");
    const back = applyPatch(deleted, splitPatch(patch).page, "faqs").content;
    assert.deepEqual(back, before);
  });

  test("options: icons, tones, one highlighted plan; back to the design leaves nothing in the file", () => {
    const icons = (value) => applyPatch(page("about"), { lists: { features: { set: { feature1: { icon: value } } } } }, "about");
    assert.deepEqual(icons("star").content.lists.features[0], { id: "feature1", icon: "star" });
    assert.equal(icons("star").summary, "1 setting");
    assert.equal(icons("search").changed, false);
    refuses(() => icons("skull"), /invalid value/);
    const plans = applyPatch(page("pricing"), { lists: { plans: { set: { plan3: { featured: true } } } } }, "pricing").content;
    assert.deepEqual(readStructure("pricing", plans).lists.get("plans").items.map((p) => p.options.featured), [false, false, true]);
    refuses(() => applyPatch(page("services"), { lists: { services: { set: { service1: { anchor: "x" } } } } }, "services"), /unknown option/);
  });

  test("ids can't be reused or borrowed from another list", () => {
    const one = applyPatch(page("about"), { lists: { values: { add: [{ id: X1 }] } } }, "about").content;
    refuses(() => applyPatch(one, { lists: { stats: { add: [{ id: X1 }] } } }, "about"), /used somewhere else/);
    refuses(() => applyPatch(page("about"), { lists: { stats: { add: [{ id: "value1" }] } } }, "about"), /invalid id/);
  });

  test("footer links: removing a designed one keeps the menu text it shares", () => {
    const { content } = applyPatch(page("layout"), { lists: { footer_links: { remove: ["nav.faqs"], add: [{ id: X1 }] } }, buttons: { [X1]: { text: both("Book"), link: "contact#consult" } } }, "layout");
    assert.deepEqual(content.lists.footer_links, [{ id: "nav.pricing" }, { id: "nav.contact" }, { id: X1 }]);
    assert.ok(content.text["nav.faqs"]);
    assert.equal(content.buttons[X1].link, "contact#consult");
  });
});

// --- Through the API ---------------------------------------------------------------------------

const ERIKA = { name: "Erika", email: "erika@example.com" };
const AGENCY = { name: "Agency", email: "web@example.com" };
process.env.GITHUB_TOKEN = "test-token";
process.env.GITHUB_REPO = "owner/site";
process.env.SESSION_SECRET = "x".repeat(40);
const hash = await hashPassword("a long enough password");
process.env.EDITORS = JSON.stringify([ERIKA, AGENCY].map((u) => ({ ...u, hash })));

let gh;
beforeEach(() => {
  gh = new FakeGitHub("owner/site", Object.fromEntries(NAMES.map((n) => [contentPath(n), files[n]])));
  globalThis.fetch = gh.fetch;
});
async function call(api, method, path, body, user = ERIKA) {
  const headers = { host: "site.test", origin: "https://site.test", cookie: `rr_session=${createSession(user)}`, "content-type": "application/json" };
  const res = await api.fetch(new Request(`https://site.test${path}`, { method, headers, body: body && JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
}
const save = async (body, user) => {
  const res = await call(contentApi, "PUT", "/api/content", body, user);
  assert.equal(res.status, 200, res.body.error);
  return res.body;
};
const publish = () => call(draftApi, "POST", "/api/draft");
const stored = (name, ref = "content-draft") => JSON.parse(gh.file(ref, contentPath(name)));
const cta = (id, after) => ({ add: [{ id, type: "cta" }], order: after });

describe("two editors at once", () => {
  test("both add a section: both stay, each after the section it was placed under", async () => {
    await save({ page: "home", sections: cta(S1, ["hero", S1, "services", "contact"]) });
    await save({ page: "home", sections: cta(S2, ["hero", "services", S2, "contact"]) }, AGENCY);
    assert.deepEqual(stored("home").order, ["hero", S1, "services", S2, "contact"]);
    assertComplete("home", stored("home"));
  });

  test("one moves sections, the other edits text or adds: everything stays", async () => {
    await save({ page: "home", sections: { add: [{ id: S1, type: "cta" }], order: ["hero", S1, "services", "contact"] } });
    await save({ page: "home", sections: { order: ["hero", "services", "contact", S1], moved: true } });
    // The other editor still sees the old order.
    await save({ page: "home", text: { [`${S1}.title`]: { en: "Hello" } } }, AGENCY);
    await save({ page: "home", sections: cta(S2, ["hero", S1, "services", S2, "contact"]) }, AGENCY);
    assert.deepEqual(stored("home").order, ["hero", "services", S2, "contact", S1]);
    assert.equal(stored("home").text[`${S1}.title`].en, "Hello");
  });

  test("one deletes what the other is typing in: it stays deleted, the rest of the save goes through", async () => {
    await save({ page: "faqs", sections: cta(S1, ["hero", "questions", S1]), lists: { faqs: { add: [{ id: X1 }] } } });
    await save({ page: "faqs", sections: { remove: [S1] }, lists: { faqs: { remove: [X1, "faq2"] } } }, AGENCY);
    const res = await save({
      page: "faqs",
      sections: { set: { [S1]: { hidden: true } } },
      lists: { [`${X1}.paragraphs`]: { add: [{ id: X2 }] }, "faq2.paragraphs": { add: [{ id: X3 }] } },
      text: { [`${S1}.title`]: { en: "Lost" }, "faq2.answer": { en: "Lost" }, "faq1.answer": { en: "Kept" } },
    });
    // "faq2.answer" is the paragraph inside question "faq2".
    assert.deepEqual(res.dropped.sort(), ["faq2", "faq2.answer", S1, X1]);
    assert.equal(res.saved, true);
    assert.equal(stored("faqs").text["faq1.answer"].en, "Kept");
    assert.doesNotMatch(gh.file("content-draft", contentPath("faqs")), /Lost/);
    assertComplete("faqs", stored("faqs"));
    // Only changes to deleted parts: nothing to save, and the editor still hears about it.
    const only = await save({ page: "faqs", text: { "faq2.answer": { en: "Lost" } } });
    assert.deepEqual([only.saved, only.dropped], [false, ["faq2.answer"]]);
  });

  test("both change the order: the last save wins and nothing is lost", async () => {
    const all = ["faq1", "faq2", "faq3", "faq4", "faq5", "faq6", "faq7"];
    await save({ page: "faqs", lists: { faqs: { add: [{ id: X1 }], order: ["faq7", X1, ...all.slice(0, 6)], moved: true } } });
    await save({ page: "faqs", lists: { faqs: { order: all.toReversed(), moved: true } } }, AGENCY);
    assert.deepEqual(stored("faqs").lists.faqs.map((i) => i.id), ["faq7", X1, "faq6", "faq5", "faq4", "faq3", "faq2", "faq1"]);
  });

  test("the same save twice (the first answer got lost) adds one section", async () => {
    const body = { page: "home", sections: cta(S1, ["hero", S1]), text: { [`${S1}.title`]: both("Hi") } };
    const first = await save(body);
    const again = await save(body);
    assert.equal(again.saved, false);
    assert.deepEqual(again.content, first.content);
  });
});

describe("duplicating a section", () => {
  test("copies settings, texts, photos, buttons and items under new ids, right after it, and leaves the first alone", () => {
    for (const type of ["questions", "cards", "text-photo", "prices"]) {
      const { content } = applyPatch(page("home"), { sections: { add: [{ id: S1, type, options: { background: "dark" } }, { id: S2, type: "cta" }], order: ["hero", S1, S2, "services", "contact"] } }, "home");
      const before = structuredClone(content);
      const mine = [...readStructure("home", content).owners.values()].filter((o) => { for (let x = o; x; x = x.parent) if (x.id === S1) return true; });
      for (const o of mine) for (const key of Object.keys(content.text)) if (key === o.id || key.startsWith(`${o.id}.`)) content.text[key] = both(`Text of ${key}`);
      const filled = structuredClone(content);
      const copy = duplicateSection("home", content, S1);
      assert.deepEqual(content, filled, "the page it was given is unchanged");
      assert.deepEqual(copy.content.order, ["hero", S1, copy.id, S2, "services", "contact"]);
      assert.deepEqual(copy.content.sections[copy.id], filled.sections[S1]);
      assertComplete("home", copy.content);
      for (const part of ["text", "images", "buttons"]) for (const key of Object.keys(filled[part])) assert.deepEqual(copy.content[part][key], filled[part][key], key);
      // The same values, in the same places.
      const values = (c, id) => { const s = readStructure("home", c); const walk = (o) => [o.options, ...["text", "images", "buttons"].flatMap((part) => [...s.keys[part]].filter(([, k]) => k.owner.id === o.id).map(([key]) => c[part][key])), ...[...s.lists.values()].filter((l) => l.parent?.id === o.id).flatMap((l) => l.items.map(walk))]; return walk(s.owners.get(id)); };
      assert.deepEqual(values(copy.content, copy.id), values(filled, S1), type);
      // The server takes it as one change.
      const { patch, count } = diff(mergeLayout(before, page("layout")), mergeLayout(copy.content, page("layout")), "home");
      assert.ok(count >= 1);
      const saved = applyPatch(before, splitPatch(patch).page, "home").content;
      assert.deepEqual(readStructure("home", saved).order, copy.content.order);
      assert.deepEqual(values(saved, copy.id), values(filled, S1), `${type}, saved`);
    }
    refuses(() => duplicateSection("home", page("home"), S1), /isn't there any more/);
    refuses(() => duplicateSection("home", page("home"), "hero"), /isn't there any more/);
  });
});

describe("publishing and restoring", () => {
  const finished = {
    page: "home",
    sections: cta(S1, ["hero", S1]),
    text: { [`${S1}.title`]: both("Spring offer") },
  };

  test("starter text, a missing Spanish text and placeholder photos hold it up; the message says where", async () => {
    await save({ page: "home", sections: { add: [{ id: S1, type: "text-photo" }], order: ["hero", S1] } });
    let res = await publish();
    assert.equal(res.status, 422);
    assert.match(res.body.error, /Home page: “Text \+ photo” still has starter text \(English\)/);
    assert.ok(res.body.problems.some((p) => p.kind === "photo" && p.id === S1 && p.page === "home"));
    assert.equal(gh.file("main", contentPath("home")), files.home);
    assert.ok(gh.branches.has("content-draft"));

    const [x] = stored("home").lists[`${S1}.paragraphs`];
    await save({
      page: "home",
      text: { [`${S1}.eyebrow`]: both("New"), [`${S1}.title`]: both("Hello"), [x.id]: { en: "Only English" } },
      images: { [`${S1}.photo`]: { src: "/assets/img/photos/a.jpg", width: 800, height: 600 } },
    });
    res = await publish();
    assert.deepEqual(res.body.problems, [{ page: "home", id: x.id, name: "Paragraph", key: x.id, kind: "starter", lang: "es", section: { id: S1, name: "Text + photo" } }]);
    await save({ page: "home", text: { [x.id]: { es: "Español" }, [`${S1}.title_accent`]: { en: "there" } } });
    res = await publish();
    assert.deepEqual(res.body.problems.map((p) => [p.key, p.kind, p.lang]), [[`${S1}.title_accent`, "empty", "es"]]);
    await save({ page: "home", text: { [`${S1}.title_accent`]: { en: "" } } });
    assert.equal((await publish()).status, 200);
    assert.equal(stored("home", "main").text[`${S1}.title`].en, "Hello");
  });

  test("hiding an unfinished section, or switching a field off, lets the rest go live", async () => {
    await save({ page: "home", sections: { add: [{ id: S1, type: "video", hidden: true }], order: ["hero", S1] } });
    assert.equal((await publish()).status, 200);
    await save({ page: "home", sections: { set: { [S1]: { hidden: false, options: { eyebrow: false } } } }, text: { [`${S1}.title`]: both("Watch") } });
    const res = await publish();
    assert.deepEqual(res.body.problems.map((p) => p.kind), ["video"]);
  });

  test("restoring brings back that version's sections, items and order, and drops later ones", async () => {
    await save({ ...finished, lists: { cards: { remove: ["card2"] } } });
    await publish();
    await save({ page: "home", sections: { ...cta(S2, ["hero", S1, S2]), remove: [S1] }, text: { [`${S2}.title`]: both("Later") } });
    await publish();
    const { versions } = (await call(historyApi, "GET", "/api/history?page=home")).body;
    const restore = (v) => call(historyApi, "POST", "/api/history", { page: "home", sha: v.sha });

    const withFirst = versions.find((v) => { const c = JSON.parse(gh.file(v.sha, contentPath("home"))); return c.sections?.[S1]; });
    assert.equal((await restore(withFirst)).status, 200);
    assert.deepEqual(Object.keys(stored("home").sections), [S1]);
    assert.equal(stored("home").text[`${S1}.title`].en, "Spring offer");
    assert.ok(!(`${S2}.title` in stored("home").text));
    assertComplete("home", stored("home"));

    // The version from before the feature: the page as designed, with the deleted card back.
    assert.equal((await restore(versions.at(-1))).status, 200);
    assert.deepEqual(stored("home"), page("home"));
  });

  test("a version with things the code no longer knows restores without them", () => {
    const old = page("home");
    old.order = ["hero", S1, S2, "gone", "services", "contact"];
    old.sections = { [S1]: { type: "retired", options: {}, hidden: false }, [S2]: { type: "cta", options: { style: "neon", old: 1 }, hidden: false } };
    old.lists = { cards: [{ id: "card9" }, { id: "card2", icon: "gone" }, { id: "card1", tone: "gold" }], retired: [{ id: X1 }] };
    old.text[`${S2}.title`] = both("Kept");
    const restored = restoreValues(page("home"), old, "home");
    assert.deepEqual(restored.order, ["hero", S2, "services", "contact"]);
    assert.deepEqual(restored.sections, { [S2]: { type: "cta", options: { style: "strip", intro: false }, hidden: false } });
    assert.deepEqual(restored.lists.cards.map((c) => c.id), ["card2", "card1"]);
    assert.equal(restored.lists.cards[1].tone, "gold");
    assert.deepEqual(restored.text[`${S2}.title`], both("Kept"));
    assertComplete("home", restored);
  });
});

describe("what the editor sends", () => {
  /** Change a page the way the editor does, save the difference, and compare with what the server stored. */
  function roundTrip(name, change) {
    const layout = page("layout");
    const saved = mergeLayout(page(name), layout);
    const parts = splitContent(structuredClone(saved));
    change(parts);
    const current = mergeLayout(parts.page, parts.layout);
    const { patch, count } = diff(saved, current, name);
    const { page: p, layout: l } = splitPatch(patch);
    assert.deepEqual(applyPatch(page(name), p, name).content, parts.page);
    assert.deepEqual(applyPatch(layout, l, "layout").content, parts.layout);
    return { patch, count };
  }

  test("no change, no patch; plain edits are sent as before", () => {
    for (const name of PAGES) assert.deepEqual(roundTrip(name, () => {}), { patch: {}, count: 0 });
    const { patch, count } = roundTrip("home", ({ page: p, layout: l }) => {
      p.text["hero.title"].en = "Hi";
      l.text["nav.home"].es = "Casa";
    });
    assert.deepEqual([patch, count], [{ text: { "hero.title": { en: "Hi" }, "layout:nav.home": { es: "Casa" } } }, 2]);
  });

  test("every section type survives the trip, and counts as one change", () => {
    for (const [type, def] of Object.entries(SECTION_TYPES)) {
      const { count } = roundTrip(def.pages?.[0] ?? "about", (parts) => {
        const name = def.pages?.[0] ?? "about";
        parts.page = applyStructure(name, parts.page, { sections: { add: [{ id: S1, type }], order: ["hero", S1] } }).content;
        for (const key of Object.keys(parts.page.text)) if (key.startsWith(S1)) parts.page.text[key] = both("Typed");
      });
      assert.equal(count, 1, type);
    }
  });

  test("items, options, order and footer links together", () => {
    const { patch, count } = roundTrip("pricing", (parts) => {
      parts.page = applyStructure("pricing", parts.page, {
        lists: { plans: { add: [{ id: X1 }], remove: ["plan1"], set: { plan3: { featured: true } }, order: ["plan3", X1, "plan2"], moved: true }, "plan3.lines": { remove: ["plan3.item_2"] } },
      }).content;
      parts.layout = applyStructure("layout", parts.layout, { lists: { footer_company: { add: [{ id: X2 }] } } }).content;
    });
    assert.deepEqual(Object.keys(patch.lists).sort(), ["layout:footer_company", "plan3.lines", "plans", `${X1}.lines`]);
    // Added, removed, moved, two highlights changed; one line removed; one footer link.
    assert.equal(count, 7);
  });

  test("a section added and deleted again before saving leaves nothing to save", () => {
    const start = mergeLayout(page("home"), page("layout"));
    const current = structuredClone(start);
    const added = applyStructure("home", page("home"), { sections: { add: [{ id: S1, type: "text" }] } }).content;
    // The structure is back as it was, but its texts were left behind.
    Object.assign(current.text, Object.fromEntries(Object.entries(added.text).filter(([k]) => k.startsWith(S1))));
    assert.deepEqual(diff(start, current, "home"), { patch: {}, count: 0 });
    assert.equal(diffStructure("home", start, added).count, 1);
  });
});

describe("edits made while a save is on its way", () => {
  const start = () => mergeLayout(page("services"), page("layout"));
  const add = (c, change) => mergeLayout(applyStructure("services", splitContent(c).page, change).content, splitContent(c).layout);
  /** The server's answer to what was sent, with the spaces it tidies up. */
  const text = (c, key, en) => { c.text[key] = { ...c.text[key], en }; return c; };

  test("nothing changed since: exactly the server's version", () => {
    const sent = text(start(), "hero.eyebrow", "Sent");
    const base = text(structuredClone(sent), "hero.eyebrow", "Sent");
    assert.equal(rebase("services", base, sent, structuredClone(sent)), base);
    assert.equal(othersChanged("services", text(start(), "hero.eyebrow", " Sent  "), base), false);
  });

  test("a text, a photo's description, a button, SEO, the footer, a section and an item all stay", () => {
    const sent = text(start(), "hero.eyebrow", "Sent");
    let now = add(sent, { sections: { add: [{ id: S1, type: "cards" }], order: ["hero", S1] }, lists: { steps: { add: [{ id: X1 }], remove: ["step1"] } } });
    now.text[`${S1}.title`] = both("Typed while saving");
    now.text["layout:nav.about"].en = "Me";
    now.seo.title.es = "Título";
    now.seo.noindex = true;
    const button = Object.keys(now.buttons).find((k) => !k.startsWith("layout:") && !k.startsWith(S1));
    now.buttons[button].link = "contact";
    now.buttons[button].text.es = "Ir";
    const image = Object.keys(now.images)[0];
    now.images[image].alt.en = "New words";
    // Meanwhile another editor changed a text and added a section.
    const base = add(text(structuredClone(sent), "hero.title", "Other editor"), { sections: { add: [{ id: S2, type: "text" }] } });
    assert.equal(othersChanged("services", sent, base), true);
    const out = rebase("services", base, sent, now);
    assert.equal(out.text["hero.title"].en, "Other editor");
    assert.equal(out.text[`${S1}.title`].en, "Typed while saving");
    assert.ok(out.sections[S1] && out.sections[S2]);
    assert.ok(out.lists.steps.some((s) => s.id === X1) && !out.lists.steps.some((s) => s.id === "step1"));
    assert.equal(out.text["layout:nav.about"].en, "Me");
    assert.equal(out.seo.title.es, "Título");
    assert.equal(out.seo.noindex, true);
    assert.deepEqual([out.buttons[button].link, out.buttons[button].text.es], ["contact", "Ir"]);
    assert.equal(out.images[image].alt.en, "New words");
    assertComplete("services", splitContent(out).page);
    // What is left to save is what was changed since, and nothing else.
    assert.deepEqual(diff(base, out, "services").patch.text, diff(sent, now, "services").patch.text);
  });

  test("undone while saving: that is a change too", () => {
    const sent = add(start(), { sections: { add: [{ id: S1, type: "text" }] } });
    const out = rebase("services", structuredClone(sent), sent, start());
    assert.equal(out.sections?.[S1], undefined);
    assert.equal(diff(sent, out, "services").count, 1);
  });

  test("deleting a step counts once, not once for every step that gets a new number", () => {
    const saved = start();
    const now = mergeLayout(renumber("services", applyStructure("services", splitContent(saved).page, { lists: { steps: { remove: ["step1"] } } }).content), splitContent(saved).layout);
    const { patch, count } = diff(saved, now, "services");
    assert.equal(count, 1);
    assert.ok(Object.keys(patch.text).length > 0); // the new numbers are saved
    // A number someone typed is an edit like any other.
    const typed = start();
    typed.text["step1.label"] = both("STEP 04", "PASO 04");
    assert.equal(diff(saved, typed, "services").count, 2);
  });
});
