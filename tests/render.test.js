// Drawing the lists (src/lib/sections/render.ts): the built pages have exactly what this code
// draws, items added, moved or removed come out right, and the structured data follows.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import "./ts-hooks.js";
import { contentPath } from "../api/_lib/content.js";
import { ITEM_TYPES, PAGE_STRUCTURE, SECTION_TYPES } from "../api/_lib/sections.js";
import { applyStructure, readStructure, renumber } from "../api/_lib/structure.js";

const { drawItem, drawList, drawSection, DRAWN_SECTIONS } = await import("../src/lib/sections/render.ts");
const contact = await import("../src/lib/sections/contact.ts");
const { readLayout, readPage } = await import("../src/lib/pieces.ts");
const { buildPageSchema } = await import("../src/lib/schema-core.ts");
const { attrs, escapeHtml } = await import("../src/lib/html.ts");
const { PAGES: SLUGS } = await import("../src/lib/site.ts");

const ROOT = new URL("../", import.meta.url);
const NAMES = Object.keys(PAGE_STRUCTURE);
const load = (name) => JSON.parse(readFileSync(new URL(contentPath(name), ROOT), "utf8"));
const read = (name, content, lang) => (name === "layout" ? readLayout(content, lang) : readPage(content, name, lang));
const settings = JSON.parse(readFileSync(new URL("src/content/site.json", ROOT), "utf8"));
const count = (html, what) => html.split(what).length - 1;
const LANGS = ["en", "es"];
const LAYOUT = Object.fromEntries(LANGS.map((lang) => [lang, readLayout(load("layout"), lang)]));
/** An added section, as the build draws it. */
const section = (c, id, more) => drawSection(c, id, LAYOUT[c.lang], more);

/** Every list of the page itself (not those inside an item). */
const LISTS = NAMES.flatMap((name) => Object.entries(PAGE_STRUCTURE[name].lists).map(([list, def]) => ({ name, list, def })));
const xid = (n) => `x-${String(n).padStart(8, "a")}`;
const change = (name, content, list, sequence) => applyStructure(name, content, { lists: { [list]: sequence } }).content;
const schema = (page, content, lang = "en") => {
  const pages = Object.fromEntries(NAMES.filter((n) => n !== "layout").map((n) => [n, n === page ? content : load(n)]));
  return buildPageSchema({ pages, settings }, page, lang, "https://example.com")["@graph"];
};

describe("drawing lists", () => {
  const built = existsSync(new URL("dist/index.html", ROOT));

  test("the built pages have every list exactly as this code draws it", { skip: !built && "no build in dist/" }, () => {
    for (const { name, list } of LISTS)
      for (const lang of LANGS) {
        const slug = name === "layout" ? "" : SLUGS[name];
        const html = readFileSync(new URL(`dist/${lang === "es" ? "es/" : ""}${slug ? `${slug}/` : ""}index.html`, ROOT), "utf8");
        const drawn = drawList(read(name, load(name), lang), list);
        assert.ok(drawn.length > 40 && html.includes(drawn), `${name} ${lang}: ${list}`);
      }
  });

  test("a full list draws every text, photo and button of its items once, marked for the editor", () => {
    for (const { name, list, def } of LISTS) {
      const before = load(name);
      const add = Array.from({ length: def.max - def.builtin.length }, (_, i) => ({ id: xid(i) }));
      const content = change(name, before, list, { add });
      const { keys, lists } = readStructure(name, content);
      assert.equal(lists.get(list).items.length, def.max);
      for (const lang of LANGS) {
        const c = read(name, content, lang);
        const html = drawList(c, list);
        assert.ok(!/undefined|\[object|NaN/.test(html), `${name}: ${list}`);
        for (const [part, mark] of [["text", "data-edit"], ["images", "data-edit-image"], ["buttons", "data-edit-button"]])
          for (const [key, { owner, field }] of keys[part]) {
            if (owner.list !== list && owner.parent?.list !== list) continue;
            // The name in the Services menu is drawn in the header, not in the list.
            const expected = field.added ? 0 : 1;
            assert.equal(count(html, ` ${mark}="${c.prefix}${key}"`), expected, `${name}: ${key}`);
          }
        const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
        assert.equal(new Set(ids).size, ids.length, `${name}: ${list} has the same id twice`);
        for (const [, id] of html.matchAll(/ aria-controls="([^"]+)"/g)) assert.ok(ids.includes(id), `${name}: ${id}`);
      }
    }
  });

  test("places follow the order: numbers, the open question, the highlighted plan", () => {
    const home = read("home", change("home", load("home"), "cards", { remove: ["card1"], add: [{ id: xid(1), icon: "star", tone: "gold" }], order: ["card2", xid(1), "card3", "card4", "card5", "card6"] }), "en");
    const cards = drawList(home, "cards");
    assert.deepEqual([...cards.matchAll(/card__num">(\d+)</g)].map((m) => m[1]), ["01", "02", "03", "04", "05", "06"]);
    assert.ok(cards.indexOf('"card2.title"') < cards.indexOf(`"${xid(1)}.title"`) && cards.indexOf(`"${xid(1)}.title"`) < cards.indexOf('"card3.title"'));
    assert.match(drawItem(home, home.list("cards")[1]), /^<article class="card card--gold" data-reveal style="--d:\.1s">/);

    const faqs = drawList(read("faqs", change("faqs", load("faqs"), "faqs", { remove: ["faq1"] }), "es"), "faqs");
    assert.equal(count(faqs, "is-open"), 1);
    assert.match(faqs, /^<div class="faq-item is-open" data-reveal><button class="faq-q" type="button" aria-expanded="true" aria-controls="faq-2">/);

    const plans = drawList(read("pricing", change("pricing", load("pricing"), "plans", { set: { plan1: { featured: true } } }), "en"), "plans");
    assert.equal(count(plans, "price-card--featured"), 1);
    assert.ok(plans.indexOf("price-card--featured") < plans.indexOf('id="nano"'));
  });

  test("an answer of one paragraph is a text, of several a list", () => {
    const more = read("faqs", change("faqs", load("faqs"), "faq1.paragraphs", { add: [{ id: xid(1) }] }), "en");
    assert.match(drawItem(more, more.list("faqs")[0]), new RegExp(`<ul><li data-edit="faq1.answer">.+</li><li data-edit="${xid(1)}">.+</li></ul>`));
    const fewer = read("faqs", change("faqs", load("faqs"), "faq3.paragraphs", { remove: ["faq3.answer_1", "faq3.answer_2"] }), "en");
    assert.match(drawItem(fewer, fewer.list("faqs")[2]), /inner"><p data-edit="faq3\.answer_3">/);
  });

  test("nothing typed in the editor can add markup", () => {
    const nasty = `<img src=x onerror=alert(1)> & "quoted" 'text'`;
    const services = load("home");
    services.text["card1.title"].en = nasty;
    services.buttons["card1.button"].text.en = nasty;
    const card = drawItem(read("home", services, "en"), read("home", services, "en").list("cards")[0]);
    assert.ok(!card.includes("<img") && count(card, "&lt;img src=x onerror=alert(1)&gt; &amp; ") === 3, "title, button and its description");
    const about = load("about");
    about.images["roots.photo_1"].alt.en = nasty;
    about.images["roots.photo_1"].position = `50% 50%" onload="alert(1)`;
    const c = read("about", about, "en");
    const figure = drawItem(c, c.list("photos")[0]);
    assert.ok(figure.includes("alt=\"<img src=x onerror=alert(1)> &amp; &quot;quoted&quot; 'text'\"") && !figure.includes('" onload='));
    assert.equal(attrs({ a: 'x"y', b: true, c: "", d: undefined, e: false, f: null, g: 0 }), ' a="x&quot;y" b c g="0"');
    assert.equal(escapeHtml(`<a href="x">'&`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
  });

  test("hidden sections aren't drawn; unknown ones stop the build", () => {
    const id = "s-aaaaaaa1";
    const add = (hidden, type = "text") => read("home", applyStructure("home", load("home"), { sections: { add: [{ id, type, hidden }], order: ["hero", id, "services", "contact"] } }).content, "en");
    assert.deepEqual(add(true).order, ["hero", id, "services", "contact"]);
    assert.equal(section(add(true), id), "");
    assert.ok(section(add(true), id, { showHidden: true }).includes(`id="${id}"`), "the editor shows it");
    assert.throws(() => section(add(false), "hero"), /Unknown section "hero"/);
  });
});

describe("added sections", () => {
  const id = "s-aaaaaaa1";
  const withSection = (page, type, options = {}) => applyStructure(page, load(page), { sections: { add: [{ id, type, options }], order: [PAGE_STRUCTURE[page].sections[0], id] } }).content;
  /** Every combination of a type's choices and switches. */
  const combinations = (options = {}) =>
    Object.entries(options).reduce((all, [name, o]) => all.flatMap((c) => (o.kind === "choice" ? o.values : o.kind === "youtube" ? ["", "dQw4w9WgXcQ"] : [true, false]).map((v) => ({ ...c, [name]: v }))), [{}]);

  test("every kind has a design", () => {
    assert.deepEqual([...DRAWN_SECTIONS].sort(), Object.keys(SECTION_TYPES).sort());
  });

  test("each shows exactly the texts, photos and buttons it has, once, with every setting, in both languages", () => {
    for (const type of DRAWN_SECTIONS) {
      const page = SECTION_TYPES[type].pages?.[0] ?? "home";
      for (const options of combinations(SECTION_TYPES[type].options)) {
        const content = withSection(page, type, options);
        const { keys, owners } = readStructure(page, content);
        // Cards show their icon or color by the section's style, but never lose a text.
        const mine = (part) => [...keys[part]].filter(([key, k]) => /^[sx]-/.test(key) && owners.has(k.owner.id) && k.shown).map(([key]) => key).sort();
        for (const lang of LANGS) {
          const html = section(read(page, content, lang), id);
          const where = `${type} ${JSON.stringify(options)}`;
          const found = (attr) => [...html.matchAll(new RegExp(` ${attr}="([^"]+)"`, "g"))].map((m) => m[1]).filter((key) => !key.startsWith("layout:")).sort();
          assert.deepEqual(found("data-edit"), mine("text"), where);
          assert.deepEqual(found("data-edit-image"), mine("images"), where);
          assert.deepEqual(found("data-edit-button"), mine("buttons"), where);
          assert.equal(count(html, "<h2"), type === "logos" ? 0 : 1, `${where}: one heading`);
          assert.ok(!html.includes("<h1") && html.startsWith("<section"), where);
          // Screen readers name it by its heading or label; logos without a label get a name of their own.
          assert.ok(html.includes(`id="${id}-title"`) ? html.includes(` aria-labelledby="${id}-title"`) : type === "logos" && !options.label && / aria-label="(Brands|Marcas)"/.test(html), where);
          for (const tag of ["section", "figure", "blockquote", "form", "label", "div", "article", "ul", "p", "span"]) assert.equal(count(html, `<${tag}`) - (tag === "p" ? count(html, "<path") + count(html, "<pattern") : 0), count(html, `</${tag}>`), `${where}: <${tag}> closed`);
        }
      }
    }
  });

  test("a video brings nothing from YouTube before it is played", () => {
    const html = (video, lang = "en") => section(read("home", withSection("home", "video", { video }), lang), id);
    const played = html("dQw4w9WgXcQ");
    assert.ok(played.includes('href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"') && played.includes('data-video="dQw4w9WgXcQ"'));
    assert.ok(!/<(iframe|img|script|link)|url\(/.test(played), "nothing that loads by itself");
    assert.ok(html("dQw4w9WgXcQ", "es").includes("Ver el video"));
    assert.ok(html("").includes("video--empty") && !html("").includes("<a "), "no link while there is no video");
  });

  test("the contact form is the one the other pages have, with its own address", () => {
    const { drawContact } = contact;
    for (const lang of LANGS) {
      const added = section(read("faqs", withSection("faqs", "contact-form"), lang), id);
      const own = drawContact(LAYOUT[lang]);
      assert.equal(added.replace(` added" id="${id}" aria-labelledby="${id}-title"`, '" id="get-in-touch"').replace(` id="${id}-title"`, ""), own);
    }
  });

  test("an address of its own for buttons, and text can't add markup", () => {
    const content = withSection("about", "cta");
    content.text[`${id}.title`].en = '<b onclick="x">Hi</b>';
    content.buttons["hero.button_1"] = { text: { en: "Go", es: "Ir" }, link: `about#${id}` };
    const c = read("about", content, "en");
    assert.ok(section(c, id).includes("&lt;b onclick="));
    assert.equal(c.button("hero.button_1").href, `#${id}`);
  });
});

describe("structured data follows the lists", () => {
  test("questions and their paragraphs", () => {
    const content = change("faqs", change("faqs", load("faqs"), "faqs", { remove: ["faq1", "faq2"], add: [{ id: xid(1) }], order: [xid(1), "faq3"] }), "faq3.paragraphs", { remove: ["faq3.answer_2"] });
    const { mainEntity } = schema("faqs", content).find((n) => n["@type"] === "FAQPage");
    const c = read("faqs", content, "en");
    assert.deepEqual(mainEntity.map((q) => q.name), c.list("faqs").map(({ id }) => c.text(`${id}.question`)));
    assert.equal(mainEntity.length, 6);
    assert.equal(mainEntity[0].name, "Your question?");
    assert.equal(mainEntity[1].acceptedAnswer.text, `${c.text("faq3.answer_1")} ${c.text("faq3.answer_3")}`.replace(/\*\*/g, ""));
  });

  test("services, with their address on the page", () => {
    const content = change("services", load("services"), "services", { remove: ["service2"], add: [{ id: xid(1) }] });
    for (const lang of LANGS) {
      const graph = schema("services", content, lang);
      const ids = graph.filter((n) => n["@type"] === "Service").map((n) => n["@id"].split("#")[1]);
      const onPage = [...drawList(read("services", content, lang), "services").matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
      assert.deepEqual(ids, onPage);
      assert.deepEqual(ids, ["consultations", "strategy", "optimization", "management", "website", xid(1)]);
      assert.equal(graph.find((n) => n["@id"].endsWith("#webpage")).mainEntity.length, 6);
    }
  });

  test("plans and Home's cards", () => {
    const plans = change("pricing", load("pricing"), "plans", { remove: ["plan3"], add: [{ id: xid(1) }] });
    plans.text[`${xid(1)}.price`].en = "1,900";
    const offers = schema("pricing", plans).find((n) => n["@id"].endsWith("#webpage")).mainEntity.itemListElement;
    assert.equal(offers.length, 3);
    assert.equal(offers[2].priceSpecification.minPrice, 1900);
    const home = change("home", load("home"), "cards", { remove: ["card1", "card6"] });
    const cards = schema("home", home)[0].hasOfferCatalog.itemListElement;
    const c = read("home", home, "en");
    assert.equal(cards.length, 4);
    assert.equal(cards[3].itemOffered.name, `${c.text("card5.title")} ${c.text("card5.title_accent")}`);
  });
});

describe("layout that depends on how many there are", () => {
  const wide = (sequence) => {
    const html = drawList(readPage(change("home", load("home"), "cards", sequence), "home", "en"), "cards");
    return html.split("<article").slice(1).map((card) => (card.includes("bento--wide") ? "W" : "s")).join("");
  };
  test("a Home card alone on its row fills it, two share one", () => {
    assert.equal(wide({}), "ssssWW");
    assert.equal(wide({ add: [{ id: xid(1) }] }), "ssssWWW");
    assert.equal(wide({ add: [{ id: xid(1) }, { id: xid(2) }] }), "ssssWWss");
    assert.equal(wide({ add: [{ id: xid(1) }, { id: xid(2) }, { id: xid(3) }] }), "ssssWWssW");
    assert.equal(wide({ remove: ["card1"] }), "ssWWW");
    assert.equal(wide({ remove: ["card5", "card6"] }), "ssss");
  });

  test("only a percentage counts up in its ring", () => {
    for (const [value, counts] of [["85%", true], ["24/7", false], ["3x", false], ["AI", false]]) {
      const content = change("about", load("about"), "stats", { add: [{ id: xid(1) }] });
      content.text[`${xid(1)}.value`] = { en: value, es: value };
      const html = drawList(readPage(content, "about", "en"), "stats").split("<div class=\"card stat\"").at(-1);
      assert.equal(!html.includes("data-static"), counts, value);
    }
  });
});

describe("numbering the steps again", () => {
  const labels = (content) => readStructure("services", content).lists.get("steps").items.map((s) => `${content.text[`${s.id}.label`].en}|${content.text[`${s.id}.label`].es}`);
  test("after a move, delete and add", () => {
    let content = renumber("services", change("services", load("services"), "steps", { order: ["step3", "step1", "step2"], moved: true }));
    assert.deepEqual(labels(content), ["STEP 01|PASO 01", "STEP 02|PASO 02", "STEP 03|PASO 03"]);
    content = renumber("services", change("services", content, "steps", { remove: ["step3"], add: [{ id: xid(1) }], order: [xid(1), "step1", "step2"] }));
    assert.deepEqual(labels(content), ["STEP 01|PASO 01", "STEP 02|PASO 02", "STEP 03|PASO 03"]);
  });
  test("a label in the editor's own words stays, and so does everything else", () => {
    const own = load("services");
    own.text["step1.label"] = { en: "FIRST", es: "PASO 01" };
    const moved = change("services", own, "steps", { order: ["step2", "step1", "step3"], moved: true });
    const content = renumber("services", moved);
    assert.deepEqual(content.text["step1.label"], { en: "FIRST", es: "PASO 02" });
    for (const key of Object.keys(moved.text)) if (!key.endsWith(".label")) assert.deepEqual(content.text[key], moved.text[key]);
    assert.deepEqual(renumber("faqs", load("faqs")), load("faqs"));
  });
});

describe("what the editor offers", () => {
  test("every option has a name, for its card", () => {
    for (const [type, { options = {} }] of [...Object.entries(ITEM_TYPES), ...Object.entries(SECTION_TYPES)])
      for (const [name, option] of Object.entries(options)) assert.ok(option.label, `${type}.${name}`);
  });
});
