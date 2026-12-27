// Draws what editors can add, as HTML: the items of every list, and added sections. The build uses
// it for the pages and the editor in the browser, so what they see is what goes live. What there is
// to draw: api/_lib/sections.js. No page content is imported here: it comes in as `c`.
import { attrs, drawButton, drawImage, drawText, escapeHtml } from "../html";
import { icon } from "../icons";
import type { AddedSectionItem, Item, Pieces } from "../pieces";
import { url } from "../site";
import { drawContact } from "./contact";

/** i: the item's place in its list (from 0). */
type DrawItem = (c: Pieces, item: Item, i: number, items: Item[]) => string;

/** Items in a row fade in one after the other. */
const delay = (i: number, columns: number) => (i % columns ? `--d:.${i % columns}s` : undefined);
const two = (n: number) => String(n).padStart(2, "0");
/** Every other icon tile is gold. */
const tile = (name: string, gold: boolean) => `<span class="${gold ? "icon-tile icon-tile--gold" : "icon-tile"}">${icon(name)}</span>`;
/** The item's address on the page: #website, or its id for an added one. */
const anchor = (item: Item) => item.builtin?.anchor ?? item.id;

const TONES: Record<string, string> = { plain: "", green: " card--green", gold: " card--gold", dark: " card--dark" };

const hasAccent = (item: Item) => item.builtin?.also?.includes("title_accent") ?? false;
/** Home's cards go two in a row. Those with a two-part title fill a row, and so does one that would
 *  be alone on its row. row: its place among the ones side by side, from the last wide one on. */
function homePlace(i: number, items: Item[]): { wide: boolean; row: number } {
  let start = i;
  while (start > 0 && !hasAccent(items[start - 1])) start--;
  const row = i - start;
  const alone = row % 2 === 0 && (i === items.length - 1 || hasAccent(items[i + 1]));
  return { wide: hasAccent(items[i]) || alone, row };
}

/** Home's service cards. A wide one has its title and text side by side, and a gold tile. */
const homeCard: DrawItem = (c, item, i, items) => {
  const { id, options } = item;
  const { wide, row } = homePlace(i, items);
  const top = `<div class="card__top">${tile(options.icon, wide)}<span class="card__num">${two(i + 1)}</span></div>`;
  const button = (context: string) => drawButton(c, `${id}.button`, { class: "link-arrow", context });
  const text = drawText(c, `${id}.text`, { as: "p" });
  const cls = `card${TONES[options.tone]}`;
  if (wide) {
    const accent = hasAccent(item);
    const title = `<h3 class="h2" style="font-size:clamp(30px,3vw,42px)">${drawText(c, `${id}.title`)}${accent ? ` ${drawText(c, `${id}.title_accent`, { class: "serif" })}` : ""}</h3>`;
    const about = accent ? `${c.text(`${id}.title`)} ${c.text(`${id}.title_accent`)}` : c.text(`${id}.title`);
    return `<article class="${cls} bento--wide" data-reveal><div>${top}${title}</div><div>${text}${button(about)}</div></article>`;
  }
  return `<article${attrs({ class: cls, "data-reveal": true, style: delay(row, 2) })}>${top}${drawText(c, `${id}.title`, { as: "h3", class: "h3" })}${text}${button(c.text(`${id}.title`))}</article>`;
};

const value: DrawItem = (c, { id }, i) =>
  `<article${attrs({ class: "card", "data-reveal": true, style: delay(i, 3) })}><span class="card__num">${two(i + 1)}.</span>${drawText(c, `${id}.title`, { as: "h2", class: "h3" })}${drawText(c, `${id}.text`, { as: "p" })}</article>`;

/** The gallery's first four places are each a different shape. */
const PHOTO_PLACES = [
  { class: "roots-gallery__a", delay: undefined, sizes: "(max-width: 680px) 100vw, (max-width: 1200px) 66vw, 800px" },
  { class: "roots-gallery__b", delay: "--d:.1s", sizes: "(max-width: 680px) 50vw, (max-width: 1200px) 30vw, 350px" },
  { class: "roots-gallery__c", delay: "--d:.15s", sizes: "(max-width: 680px) 100vw, (max-width: 1200px) 35vw, 400px" },
  { class: "roots-gallery__d", delay: "--d:.2s", sizes: "(max-width: 680px) 50vw, (max-width: 1200px) 35vw, 400px" },
];
const photo: DrawItem = (c, { id }, i) => {
  const place = PHOTO_PLACES[i] ?? { class: undefined, delay: delay(i, 3), sizes: "(max-width: 680px) 50vw, (max-width: 1200px) 50vw, 570px" };
  return `<figure${attrs({ class: place.class, "data-reveal": true, style: place.delay })}>${drawImage(c, id, { loading: "lazy", sizes: place.sizes })}</figure>`;
};

/** A number in a ring that counts up; with the option "full" the ring is complete and the text stays.
 *  Only a percentage counts up: anything else ("24/7", "3x") would turn into one. */
const stat: DrawItem = (c, { id, options }, i) => {
  const counts = !options.full && /^\d+%$/.test(c.text(`${id}.value`).trim());
  const box = attrs({
    class: "card stat", "data-reveal": true, "data-stat": true,
    "data-value": options.full ? 100 : parseInt(c.text(`${id}.value`), 10) || 0,
    "data-static": !counts, style: delay(i, 4),
  });
  const circle = (cls: string) => `<circle class="${cls}" cx="74" cy="74" r="64"></circle>`;
  return `<div${box}><div class="stat__ring"><svg viewBox="0 0 148 148" aria-hidden="true">${circle("track")}${circle("bar")}</svg>${drawText(c, `${id}.value`, { class: "stat__value" })}</div>${drawText(c, `${id}.label`, { as: "div", class: "stat__label" })}${drawText(c, `${id}.text`, { as: "p", class: "stat__desc" })}</div>`;
};

const feature: DrawItem = (c, { id, options }, i) =>
  `<article${attrs({ class: "card", "data-reveal": true, style: delay(i, 3) })}>${tile(options.icon, i % 2 === 1)}${drawText(c, `${id}.title`, { as: "h3", class: "h3" })}${drawText(c, `${id}.text`, { as: "p" })}</article>`;

/** A card of an added section, in the style chosen for the section: with icons, numbers or colors. */
const card: DrawItem = (c, { id, options, parent }, i) => {
  const style = parent?.options.style ?? "icons";
  const top = style === "numbers" ? `<span class="card__num">${two(i + 1)}.</span>` : tile(options.icon, style === "icons" && i % 2 === 1);
  const button = options.button ? drawButton(c, `${id}.button`, { class: "link-arrow", context: c.text(`${id}.title`) }) : "";
  return `<article${attrs({ class: `card${style === "colors" ? TONES[options.tone] : ""}`, "data-reveal": true, style: delay(i, 3) })}>${top}${drawText(c, `${id}.title`, { as: "h3", class: "h3" })}${drawText(c, `${id}.text`, { as: "p" })}${button}</article>`;
};

const service: DrawItem = (c, item, i) => {
  const { id, options } = item;
  const text = `${drawText(c, `${id}.title`, { as: "h3", class: "h3" })}${drawText(c, `${id}.text`, { as: "p" })}${drawText(c, `${id}.who`, { as: "div", class: "service-item__who" })}`;
  return `<article class="card service-item" id="${anchor(item)}" data-reveal>${tile(options.icon, i % 2 === 1)}<div>${text}</div></article>`;
};

const step: DrawItem = (c, { id, options }, i) =>
  `<article${attrs({ class: "step", "data-reveal": true, style: delay(i, 3) })}><div class="step__icon">${icon(options.icon)}</div>${drawText(c, `${id}.label`, { as: "div", class: "step__num" })}${drawText(c, `${id}.title`, { as: "h3", class: "h3" })}${drawText(c, `${id}.text`, { as: "p" })}</article>`;

const plan: DrawItem = (c, item, i) => {
  const { id, options } = item;
  const box = attrs({ class: options.featured ? "card price-card price-card--featured" : "card price-card", id: anchor(item), "data-reveal": true, style: delay(i, 3) });
  return `<article${box}>${[
    // In an added section it comes under the section's own heading.
    drawText(c, `${id}.name`, { as: item.parent ? "h3" : "h2", class: "price-card__name" }),
    drawText(c, `${id}.from`, { as: "div", class: "price-card__from" }),
    `<div class="price-card__price"><sup>$</sup>${drawText(c, `${id}.price`)}</div>`,
    drawText(c, `${id}.text`, { as: "p", class: "price-card__desc" }),
    `<div class="price-card__incl">${drawText(c, `${id}.includes_title`, { as: "div", class: "price-card__incl-title" })}<ul>${drawList(c, `${id}.lines`)}</ul></div>`,
    drawButton(c, `${id}.button`, { class: `btn ${options.featured ? "btn--gold" : "btn--light"} btn--block` }),
  ].join("")}</article>`;
};

/** A question that opens to show its answer; the first of a list starts open. */
const question: DrawItem = (c, { id }, i) => {
  const open = i === 0;
  // "faq1" -> faq-1, an added one -> faq-x-7hd2kq9m: never the same twice on a page.
  const answer = `faq-${id.replace(/^faq/, "")}`;
  const paragraphs = drawList(c, `${id}.paragraphs`);
  const several = c.list(`${id}.paragraphs`).length > 1;
  return `<div class="${open ? "faq-item is-open" : "faq-item"}" data-reveal><button class="faq-q" type="button" aria-expanded="${open}" aria-controls="${answer}">${drawText(c, `${id}.question`)}<span class="faq-q__icon">${icon("plus")}</span></button><div class="faq-a" id="${answer}"><div><div class="faq-a__inner">${several ? `<ul>${paragraphs}</ul>` : paragraphs}</div></div></div></div>`;
};

/** An answer of several parts is shown as a list, with a dot before each. */
const paragraph: DrawItem = (c, { id, parent }, _i, items) => drawText(c, id, { as: parent?.type === "question" && items.length > 1 ? "li" : "p" });

const checkedLine: DrawItem = (c, { id }) => `<li>${icon("check")}${drawText(c, id)}</li>`;

const quote: DrawItem = (c, { id }, i) =>
  `<figure${attrs({ class: "card quote", "data-reveal": true, style: delay(i, 3) })}><blockquote>${drawText(c, `${id}.quote`, { as: "p" })}</blockquote><figcaption>${drawText(c, `${id}.name`, { class: "quote__name" })}${drawText(c, `${id}.role`, { class: "quote__role" })}</figcaption></figure>`;

const logo: DrawItem = (c, { id }) => `<div class="logo-row__item">${drawImage(c, id, { loading: "lazy", sizes: "160px" })}</div>`;

/** The designed links go to the site's pages under the menu's names; added ones are buttons with their own text. */
const footerLink: DrawItem = (c, { id, builtin }) =>
  `<li>${builtin?.page ? `<a href="${url(c.lang, builtin.page)}">${drawText(c, id)}</a>` : drawButton(c, id, { class: "footer-link", arrow: false })}</li>`;

/** How each kind of item is drawn. */
const ITEMS: Record<string, DrawItem> = {
  home_card: homeCard, card, value, photo, stat, feature, service, step, plan, question, paragraph, line: checkedLine, quote, logo, footer_link: footerLink,
};
/** Lists that look different from others with the same kind of item. */
const LISTS: Record<string, DrawItem> = {
  hours: (c, { id }) => drawText(c, id),
};

/** One item of a list. */
export function drawItem(c: Pieces, item: Item): string {
  const draw = LISTS[item.list] ?? ITEMS[item.type];
  if (!draw) throw new Error(`No design for "${item.type}" items`);
  const items = c.list(item.list);
  return draw(c, item, items.findIndex((x) => x.id === item.id), items);
}

/** Every item of a list, in order. */
export const drawList = (c: Pieces, name: string): string => c.list(name).map((item) => drawItem(c, item)).join("");

/**
 * The services of the Services menu in the header, on every page: the ones on the Services page, in
 * their order, that aren't left out of it. services: the Services page's content. page: where the menu
 * is; an added service's name can only be changed on the Services page, whose content has it.
 */
export function drawServicesMenu(services: Pieces, layout: Pieces, page: string): string {
  return services.list("services").filter((item) => item.options.in_menu).map((item) => {
    const { id, options, builtin } = item;
    const name = builtin?.menu ? drawText(layout, builtin.menu) : page === "services" ? drawText(services, `${id}.menu`) : `<span>${services.html(`${id}.menu`)}</span>`;
    return `<li><a href="${url(layout.lang, "services", anchor(item))}"><span class="icon-tile icon-tile--xs">${icon(options.icon)}</span>${name}</a></li>`;
  }).join("");
}

// --- Added sections ---------------------------------------------------------------------------

/** layout: the header and footer's content, which has the contact form's texts. */
type DrawSection = (c: Pieces, section: AddedSectionItem, layout: Pieces) => string;

/** The section around `inner`. A dark one is a rounded panel, like "How Do We Start?" on Services. name: what names it for screen readers, if not its heading. */
function around(section: AddedSectionItem, inner: string, { background = section.options.background, narrow = false, name = { "aria-labelledby": `${section.id}-title` } }: { background?: string; narrow?: boolean; name?: Record<string, string> } = {}) {
  const dark = background === "dark";
  const content = dark ? `<div class="panel-dark on-dark">${narrow ? `<div class="added__narrow">${inner}</div>` : inner}</div>` : inner;
  return `<section class="section section--tight added${background === "white" ? " section--paper" : ""}" id="${section.id}"${attrs(name)}><div class="container${narrow && !dark ? " container--narrow" : ""}">${content}</div></section>`;
}

const eyebrow = (c: Pieces, { id, options }: AddedSectionItem, more: Record<string, unknown> = {}) => (options.eyebrow ? drawText(c, `${id}.eyebrow`, { class: "eyebrow", ...more }) : "");
/** The second part is in the serif font, and may be empty. */
const heading = (c: Pieces, { id }: AddedSectionItem, cls = "h2") => `<h2 class="${cls}" id="${id}-title">${drawText(c, `${id}.title`)} ${drawText(c, `${id}.title_accent`, { class: "serif" })}</h2>`;
const intro = (c: Pieces, { id, options }: AddedSectionItem, cls?: string) => (options.intro ? drawText(c, `${id}.intro`, { as: "p", class: cls }) : "");

/** Small label, heading and introduction above a list: centered, or at the left with the introduction beside it. */
function head(c: Pieces, section: AddedSectionItem, align = "center") {
  if (align === "left") {
    const aside = intro(c, section);
    return `<div class="section-head"><div class="section-head__title" data-reveal>${eyebrow(c, section)}${heading(c, section)}</div>${aside && `<div class="section-head__aside" data-reveal>${aside}</div>`}</div>`;
  }
  return `<div class="section-head section-head--center" data-reveal><div class="section-head__title">${eyebrow(c, section)}${heading(c, section)}${intro(c, section, "section-head__intro")}</div></div>`;
}

const textSection: DrawSection = (c, s) => {
  const dark = s.options.background === "dark";
  const button = s.options.button ? drawButton(c, `${s.id}.button`, { class: `btn ${dark ? "btn--gold" : "btn--green"}` }) : "";
  return around(s, `<div class="text-block${s.options.align === "left" ? " text-block--left" : ""}" data-reveal>${eyebrow(c, s)}${heading(c, s)}<div class="text-block__body">${drawList(c, `${s.id}.paragraphs`)}</div>${button}</div>`, { narrow: true });
};

/** A photo and a card with the text, side by side. Dark is only the card: the photo needs no panel around it. */
const textPhoto: DrawSection = (c, s) => {
  const dark = s.options.background === "dark";
  const left = s.options.photo_side === "left";
  const photo = `<div class="consult-feature__media" data-reveal>${drawImage(c, `${s.id}.photo`, { loading: "lazy", sizes: "(max-width: 960px) 100vw, 570px" })}</div>`;
  const button = s.options.button ? drawButton(c, `${s.id}.button`, { class: `btn ${dark ? "btn--gold" : "btn--dark"}` }) : "";
  const text = `<div class="card consult-feature__body${dark ? " card--dark on-dark" : ""}" data-reveal>${eyebrow(c, s, { style: "align-self:flex-start" })}${heading(c, s)}<div class="consult-feature__text">${drawList(c, `${s.id}.paragraphs`)}</div>${button}</div>`;
  return around(s, `<div class="consult-feature">${left ? photo + text : text + photo}</div>`, { background: dark ? "cream" : s.options.background });
};

/** Logos in a row, with at most a small label: no heading. */
const logos: DrawSection = (c, s) => {
  const { label } = s.options;
  const title = label ? drawText(c, `${s.id}.label`, { as: "p", class: "logos__label", id: `${s.id}-title`, "data-reveal": true }) : "";
  return around(s, `<div class="logos">${title}<div class="logo-row" data-reveal>${drawList(c, `${s.id}.logos`)}</div></div>`, label ? {} : { name: { "aria-label": c.lang === "es" ? "Marcas" : "Brands" } });
};

/**
 * A YouTube video. Until someone clicks it nothing is loaded from YouTube, not even its picture:
 * src/scripts/main.js then puts the player in place. Without scripts it is a link to YouTube.
 */
const video: DrawSection = (c, s) => {
  const id = s.options.video;
  const [play, note] = c.lang === "es" ? ["Ver el video", "Se reproduce desde YouTube"] : ["Play video", "Plays from YouTube"];
  const about = `${c.text(`${s.id}.title`)} ${c.text(`${s.id}.title_accent`)}`.replace(/\*\*/g, "").trim();
  const face = `<span class="video__play" aria-hidden="true"></span><span class="video__label">${play}<span class="sr-only">: ${escapeHtml(about)}</span></span><span class="video__note">${note}</span>`;
  const own = id ? attrs({ class: "video", href: `https://www.youtube.com/watch?v=${id}`, target: "_blank", rel: "noopener", "data-video": id, "data-title": about }) : attrs({ class: "video video--empty" });
  return around(s, `${head(c, s)}<div class="video-frame" data-reveal>${id ? `<a${own}>${face}</a>` : `<div${own}>${face}</div>`}</div>`);
};

/** How each kind of added section is drawn. */
const SECTIONS: Record<string, DrawSection> = {
  text: textSection,
  "text-photo": textPhoto,
  cards: (c, s) => around(s, `${head(c, s, s.options.align)}<div class="features">${drawList(c, `${s.id}.cards`)}</div>`),
  steps: (c, s) => around(s, `${head(c, s)}<div class="steps">${drawList(c, `${s.id}.steps`)}</div>`, { background: "dark" }),
  numbers: (c, s) => around(s, `<div class="split"><div data-reveal>${eyebrow(c, s, { style: "margin-bottom:20px" })}${heading(c, s)}${intro(c, s)}</div><div class="stats stats--four">${drawList(c, `${s.id}.stats`)}</div></div>`),
  gallery: (c, s) => around(s, `${head(c, s)}<div class="roots-gallery">${drawList(c, `${s.id}.photos`)}</div>`),
  questions: (c, s) => around(s, `${head(c, s)}<div class="faq-list">${drawList(c, `${s.id}.questions`)}</div>`, { narrow: true }),
  cta: (c, s) => {
    if (s.options.style === "band") return around(s, `<div class="text-block" data-reveal>${heading(c, s)}${intro(c, s, "text-block__body")}${drawButton(c, `${s.id}.button`, { class: "btn btn--gold" })}</div>`, { background: "dark", narrow: true });
    const text = `<div class="consult-strip__text"><div class="consult-strip__icon">${icon("chat")}</div><div>${heading(c, s, "consult-strip__title")}${intro(c, s, "consult-strip__intro")}</div></div>`;
    return around(s, `<div class="consult-strip" data-reveal>${text}${drawButton(c, `${s.id}.button`, { class: "btn btn--green" })}</div>`, { background: "cream" });
  },
  prices: (c, s) => around(s, `${head(c, s)}<div class="pricing">${drawList(c, `${s.id}.plans`)}</div>`),
  checklist: (c, s) => around(s, `${head(c, s)}<ul class="checklist" data-reveal>${drawList(c, `${s.id}.lines`)}</ul>`, { narrow: true }),
  testimonials: (c, s) => around(s, `${head(c, s)}<div class="quotes">${drawList(c, `${s.id}.quotes`)}</div>`),
  logos,
  video,
  "contact-form": (_c, s, layout) => drawContact(layout, s.id),
};

/** The kinds of section that can be added: all in api/_lib/sections.js. */
export const DRAWN_SECTIONS = Object.keys(SECTIONS);

/** An added section; nothing for a hidden one, which isn't on the live page. The editor does show those. */
export function drawSection(c: Pieces, id: string, layout: Pieces, { showHidden = false } = {}): string {
  const section = c.sections.find((s) => s.id === id);
  if (!section) throw new Error(`Unknown section "${id}"`);
  if (section.hidden && !showHidden) return "";
  const draw = SECTIONS[section.type];
  if (!draw) throw new Error(`No design for "${section.type}" sections`);
  return draw(c, section, layout);
}
