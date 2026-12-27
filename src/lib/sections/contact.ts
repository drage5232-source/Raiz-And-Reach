// The "Get in touch" block: the contact form beside the dark card with the contact details. Most
// pages end with it (ContactSection.astro), and it can be added to the others at /admin, so it is
// drawn here for both.
//
// L: the header and footer's content (src/content/layout.json), where its texts and logo are; the
// labels "Online Service" and "Follow Us" are the footer's too, so changing one changes both.
// Phone, email and social links come from Business settings.
//
// src/scripts/main.js sends the form to /api/contact, which hands it to an n8n workflow that emails
// the business (see README). If that isn't possible, Send opens the visitor's email app with the
// message instead; without scripts the browser's own mailto form handling does much the same.
// "website" is a trap for bots: people never see it.
import { attrs, drawImage, drawText } from "../html";
import { icon } from "../icons";
import type { Pieces } from "../pieces";
import { EMAIL, PHONE, PHONE_HREF, SETTINGS, SOCIAL_ICONS } from "../site";

const field = (L: Pieces, name: string, kind: "input" | "textarea", more: Record<string, unknown>, full = false) => {
  const own = attrs({ id: `cf-${name}`, name, ...more });
  return `<div class="${full ? "field field--full" : "field"}"><label for="cf-${name}">${drawText(L, `form.${name}`)}</label>${kind === "input" ? `<input${own}>` : `<textarea${own}></textarea>`}</div>`;
};

function drawForm(L: Pieces): string {
  const form = attrs({
    class: "form-grid", action: `mailto:${EMAIL}`, method: "post", enctype: "text/plain", "data-mailto-form": true, "data-to": EMAIL,
    "data-subject": L.lang === "es" ? "Mensaje desde la web" : "Message from the website",
  });
  const after = (key: string, cls: string, status: string) =>
    drawText(L, `form.${key}`, { as: "p", class: cls, "data-form-status": status, role: "status", hidden: true });
  return `<form${form}>${[
    field(L, "name", "input", { type: "text", autocomplete: "name", required: true }),
    field(L, "email", "input", { type: "email", autocomplete: "email", required: true }),
    field(L, "phone", "input", { type: "tel", autocomplete: "tel" }, true),
    field(L, "message", "textarea", { required: true }, true),
    `<div class="form-hp" aria-hidden="true"><label>Website <input name="website" type="text" tabindex="-1" autocomplete="off"></label></div>`,
    `<div class="form-actions field--full">${drawText(L, "form.note", { as: "p", class: "form-note" })}<button class="btn btn--gold" type="submit">${drawText(L, "form.send")} ${icon("arrow")}</button></div>`,
    after("sent", "form-status form-status--ok field--full", "sent"),
    after("fallback", "form-status field--full", "fallback"),
  ].join("")}</form>`;
}

/** Social profile icons (footer and contact card); profiles left empty in Business settings aren't shown. */
export const drawSocials = (): string =>
  `<div class="socials">${SOCIAL_ICONS.filter((s) => SETTINGS.social[s.key])
    .map((s) => `<a${attrs({ class: `social--${s.key}`, href: SETTINGS.social[s.key], target: "_blank", rel: "noopener", "aria-label": s.label })}>${icon(s.icon)}</a>`)
    .join("")}</div>`;

/** id: the added section's; without it, the one the page was designed with. */
export function drawContact(L: Pieces, id?: string): string {
  const logo = L.image("contact.logo");
  const section = attrs({ class: `section section--tight${id ? " added" : ""}`, id: id ?? "get-in-touch", "aria-labelledby": id && `${id}-title` });
  const title = `<h2${attrs({ class: "h2", id: id && `${id}-title` })}>${drawText(L, "contact.title")} ${drawText(L, "contact.title_accent", { class: "serif" })}</h2>`;
  const picture = drawImage(L, "contact.logo", { class: "info-card__logo", sizes: `${Math.ceil((150 * logo.width) / logo.height)}px`, loading: "lazy" });
  const line = (setting: string, href: string, name: string, text: string) =>
    `<a${attrs({ class: "info-line", href, "data-setting": setting })}>${icon(name)}<span>${text}</span></a>`;
  return `<section${section}><div class="container"><div class="contact-grid">${[
    `<div class="card form-card" data-reveal>${title}${drawForm(L)}</div>`,
    `<aside class="info-card" data-reveal style="--d:.1s"><span class="info-card__glow" aria-hidden="true"></span>`,
    `<div class="info-card__head">${picture}${drawText(L, "label.online_service", { as: "div", class: "info-card__label" })}</div>`,
    `<div class="info-lines">${line("phone", PHONE_HREF, "phone", PHONE)}${line("email", `mailto:${EMAIL}`, "mail", EMAIL)}</div>`,
    `<div class="info-card__foot">${drawText(L, "label.follow_us", { as: "div", class: "info-card__label" })}${drawSocials()}</div></aside>`,
  ].join("")}</div></div></section>`;
}
