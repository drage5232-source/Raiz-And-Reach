// What editors can add to the pages: the section types ("+ Add section") and the lists inside
// sections ("+ Add item"). This is the only definition of them: the API checks saves against it,
// the pages are built from it and the editor shows it.
// Plain JavaScript with no Node imports, so the API, the build and the browser can all use it.
//
// How it is stored, in a page's content file (api/_lib/structure.js reads and changes it):
//   "order":    ["hero", "s-k3f9a2bq", "services", "contact"]   the page's sections, in order
//   "sections": { "s-k3f9a2bq": { type, options, hidden } }     the added ones
//   "lists":    { "faqs": [{ "id": "faq1" }, { "id": "x-7hd2kq9m" }] }
// Each is left out while it is still as designed (the `sections` and `builtin` defaults below).
// Texts, photos and buttons stay where they always were, under "<id>.<field>": "s-k3f9a2bq.title",
// "x-7hd2kq9m.question". A field named "" is stored under the id itself: "x-7hd2kq9m".

/** Shown until the editor picks a photo; a page can't be published while it still has one. */
export const PLACEHOLDER = { src: "/assets/img/placeholder.webp", width: 1200, height: 900 };

export const MAX_ADDED_SECTIONS = 15;

/** Icons an editor can pick (names in src/lib/icons.ts). */
export const ICON_CHOICES = [
  "chat", "audit", "map", "sliders", "layers", "website", "search", "sprout", "heart", "video", "globe",
  "pin", "phone", "mail", "clock", "form", "steps", "star", "target", "trend", "check",
];

// --- Fields ------------------------------------------------------------------------------
// en / es: the starter text a new one begins with. It has to be replaced before publishing,
// unless `ok` says it is fine as it is.
// optional: may be left empty.   when: only shown while that option is on.
// added: only for added items; the ones the site was designed with keep it somewhere else.
const text = (en, es, more = {}) => ({ en, es, ...more });
const photo = (more = {}) => ({ ...more });
const button = (en, es, more = {}) => ({ en, es, link: "contact", ok: true, ...more });

// --- Options -----------------------------------------------------------------------------
// label: its name in the editor.
const choice = (values, label, value = values[0]) => ({ kind: "choice", values, default: value, label });
const onOff = (value, label) => ({ kind: "switch", default: value, label });
const icon = (value) => ({ kind: "icon", default: value, label: "Icon" });

const BACKGROUND = choice(["cream", "white", "dark"], "Background");
const ALIGN = choice(["center", "left"], "Text position");
const TONE = choice(["plain", "green", "gold", "dark"], "Color");

/** Small label, heading and (optional) introduction: the top of most sections. */
const HEAD = {
  eyebrow: text("Small label", "Etiqueta corta", { when: "eyebrow" }),
  title: text("Your heading", "Tu título"),
  title_accent: text("", "", { optional: true }),
};
const INTRO = { intro: text("One or two sentences that introduce this section.", "Una o dos frases que presenten esta sección.", { when: "intro" }) };
const HEAD_OPTIONS = { eyebrow: onOff(true, "Small label"), intro: onOff(false, "Introduction") };

// --- Items: what the lists hold --------------------------------------------------------------
export const ITEM_TYPES = {
  paragraph: {
    name: "Paragraph",
    text: { "": text("Write your text here.", "Escribe tu texto aquí.") },
  },
  line: {
    name: "Line",
    text: { "": text("What's included", "Qué incluye") },
  },
  photo: {
    name: "Photo",
    images: { "": photo() },
  },
  question: {
    name: "Question",
    text: { question: text("Your question?", "¿Tu pregunta?") },
    lists: { paragraphs: { item: "paragraph", min: 1, max: 6, start: 1 } },
  },
  step: {
    name: "Step",
    options: { icon: icon("steps") },
    text: {
      label: text("STEP {nn}", "PASO {nn}", { ok: true }),
      title: text("Name of this step", "Nombre de este paso"),
      text: text("Describe what happens in this step.", "Describe qué sucede en este paso."),
    },
  },
  stat: {
    name: "Number",
    // full: the ring is drawn complete instead of up to the number (for "AI", "24/7").
    options: { full: onOff(false, "Complete ring (for text such as AI or 24/7)") },
    text: {
      value: text("00%", "00%"),
      label: text("What it measures", "Qué mide"),
      text: text("One sentence about this result.", "Una frase sobre este resultado."),
    },
  },
  card: {
    name: "Card",
    options: { icon: icon("star"), tone: TONE, button: onOff(false, "Button") },
    text: {
      title: text("Card title", "Título de la tarjeta"),
      text: text("Describe it in one or two sentences.", "Descríbelo en una o dos frases."),
    },
    buttons: { button: button("Learn More", "Más información", { when: "button" }) },
  },
  home_card: {
    name: "Card",
    options: { icon: icon("star"), tone: TONE },
    text: {
      title: text("Service name", "Nombre del servicio"),
      text: text("Describe it in one or two sentences.", "Descríbelo en una o dos frases."),
    },
    buttons: { button: { ...button("Learn More", "Más información"), link: "services" } },
  },
  value: {
    name: "Card",
    text: {
      title: text("Card title", "Título de la tarjeta"),
      text: text("Describe it in one or two sentences.", "Descríbelo en una o dos frases."),
    },
  },
  feature: {
    name: "Card",
    options: { icon: icon("star") },
    text: {
      title: text("Card title", "Título de la tarjeta"),
      text: text("Describe it in one or two sentences.", "Descríbelo en una o dos frases."),
    },
  },
  service: {
    name: "Service",
    options: { icon: icon("star"), in_menu: onOff(true, "Show in the Services menu") },
    text: {
      title: text("Service name", "Nombre del servicio"),
      text: text("Describe what the client gets.", "Describe qué recibe el cliente."),
      who: text("**Who it’s for:** describe the client.", "**Para quién es:** describe al cliente."),
      // The designed ones have theirs in src/content/layout.json (services_menu.1 to 6).
      menu: text("Service name", "Nombre del servicio", { when: "in_menu", added: true }),
    },
  },
  plan: {
    name: "Plan",
    // At most one plan is highlighted.
    options: { featured: { ...onOff(false, "Highlight this plan"), unique: true } },
    text: {
      name: text("Plan name", "Nombre del plan"),
      from: text("Starting at", "Desde", { ok: true }),
      price: text("00", "00"),
      text: text("Who this plan is for.", "Para quién es este plan."),
      includes_title: text("Services offered", "Servicios ofrecidos", { ok: true }),
    },
    buttons: { button: button("Get Started", "Comenzar") },
    lists: { lines: { item: "line", min: 1, max: 10, start: 3 } },
  },
  quote: {
    name: "Quote",
    text: {
      quote: text("Paste a real client's words here.", "Pega aquí las palabras de un cliente real."),
      name: text("Client's name", "Nombre del cliente"),
      role: text("", "", { optional: true }),
    },
  },
  logo: {
    name: "Logo",
    images: { "": photo() },
  },
  footer_link: {
    name: "Link",
    buttons: { "": { ...button("New link", "Nuevo enlace"), link: "home", ok: false } },
  },
};

// --- Sections that can be added ----------------------------------------------------------------
// How each one looks: src/lib/sections/render.ts and src/styles/sections.css.
export const SECTION_TYPES = {
  text: {
    name: "Text",
    about: "An announcement, a story or an explanation.",
    options: { background: BACKGROUND, align: ALIGN, eyebrow: onOff(true, "Small label"), button: onOff(false, "Button") },
    text: HEAD,
    buttons: { button: button("Get Started", "Comenzar", { when: "button" }) },
    lists: { paragraphs: { item: "paragraph", min: 1, max: 8, start: 1 } },
  },
  "text-photo": {
    name: "Text + photo",
    about: "Introduce something with a picture beside it.",
    options: { background: BACKGROUND, photo_side: choice(["right", "left"], "Photo side"), eyebrow: onOff(true, "Small label"), button: onOff(true, "Button") },
    text: HEAD,
    images: { photo: photo() },
    buttons: { button: button("Get Started", "Comenzar", { when: "button" }) },
    lists: { paragraphs: { item: "paragraph", min: 1, max: 6, start: 1 } },
  },
  cards: {
    name: "Cards",
    about: "Services, benefits or reasons, side by side.",
    options: { background: BACKGROUND, style: choice(["icons", "numbers", "colors"], "Style"), align: ALIGN, ...HEAD_OPTIONS },
    text: { ...HEAD, ...INTRO },
    lists: { cards: { item: "card", min: 2, max: 12, start: 3 } },
  },
  steps: {
    name: "Steps",
    about: "How something works, step by step.",
    options: HEAD_OPTIONS,
    text: { ...HEAD, ...INTRO },
    lists: { steps: { item: "step", min: 2, max: 6, start: 3 } },
  },
  numbers: {
    name: "Numbers",
    about: "Results that count up when they come into view.",
    options: { background: BACKGROUND, ...HEAD_OPTIONS },
    text: { ...HEAD, ...INTRO },
    lists: { stats: { item: "stat", min: 2, max: 8, start: 4 } },
  },
  gallery: {
    name: "Photo gallery",
    about: "Photos of events, people or work.",
    options: { background: BACKGROUND, ...HEAD_OPTIONS },
    text: { ...HEAD, ...INTRO },
    lists: { photos: { item: "photo", min: 2, max: 12, start: 4 } },
  },
  questions: {
    name: "Questions",
    about: "Questions that open to show their answer.",
    options: { background: BACKGROUND, ...HEAD_OPTIONS },
    text: { ...HEAD, ...INTRO },
    lists: { questions: { item: "question", min: 1, max: 20, start: 3 } },
  },
  cta: {
    name: "Call to action",
    about: "A short message with a button.",
    options: { style: choice(["strip", "band"], "Style"), intro: onOff(false, "Introduction") },
    text: { title: HEAD.title, title_accent: HEAD.title_accent, ...INTRO },
    buttons: { button: button("Get Started", "Comenzar") },
  },
  prices: {
    name: "Price cards",
    about: "Packages or a special offer.",
    options: { background: BACKGROUND, ...HEAD_OPTIONS },
    text: { ...HEAD, ...INTRO },
    lists: { plans: { item: "plan", min: 1, max: 4, start: 3 } },
  },
  checklist: {
    name: "Checklist",
    about: "What's included, as a list with check marks.",
    options: { background: BACKGROUND, ...HEAD_OPTIONS },
    text: { ...HEAD, ...INTRO },
    lists: { lines: { item: "line", min: 2, max: 16, start: 4 } },
  },
  testimonials: {
    name: "Testimonials",
    about: "What clients say. Use real quotes only.",
    options: { background: BACKGROUND, ...HEAD_OPTIONS },
    text: { ...HEAD, ...INTRO },
    lists: { quotes: { item: "quote", min: 1, max: 9, start: 1 } },
  },
  logos: {
    name: "Logos",
    about: "Brands or partners in a row.",
    options: { background: BACKGROUND, label: onOff(true, "Small label") },
    text: { label: text("Brands I've worked with", "Marcas con las que he trabajado", { when: "label", ok: true }) },
    lists: { logos: { item: "logo", min: 2, max: 12, start: 3 } },
  },
  video: {
    name: "Video",
    about: "A YouTube video, loaded only when someone plays it.",
    options: { video: { kind: "youtube", default: "", label: "YouTube address" }, background: BACKGROUND, ...HEAD_OPTIONS },
    text: { ...HEAD, ...INTRO },
  },
  "contact-form": {
    name: "Contact form",
    about: "The “Get in touch” block, for pages that don't have it.",
    // The other pages already end with it. Once per page.
    pages: ["faqs", "contact"],
    once: true,
  },
};

// --- The pages as designed ---------------------------------------------------------------------
// sections: the page's own sections, in order. They can't be moved, hidden or deleted.
// lists: the lists inside them. builtin: the items the site was designed with; their options, and
//   lists: which texts are in the lists inside them, also: extra fields only they have,
//   anchor: the address of the item on the page (#website); added ones use their id,
//   menu: a service's name in the Services menu, in src/content/layout.json.
const items = (prefix, all) => all.map((more, i) => ({ id: `${prefix}${i + 1}`, ...more }));

export const PAGE_STRUCTURE = {
  home: {
    sections: ["hero", "services", "contact"],
    lists: {
      cards: {
        item: "home_card", min: 2, max: 12,
        builtin: items("card", [
          { icon: "chat", tone: "green" },
          { icon: "audit", tone: "plain" },
          { icon: "map", tone: "gold" },
          { icon: "sliders", tone: "green" },
          { icon: "layers", tone: "plain", also: ["title_accent"] },
          { icon: "website", tone: "dark", also: ["title_accent"] },
        ]),
      },
    },
  },
  about: {
    sections: ["hero", "roots", "brands", "results", "features", "contact"],
    lists: {
      values: { item: "value", min: 2, max: 6, builtin: items("value", [{}, {}, {}]) },
      photos: { item: "photo", min: 1, max: 12, builtin: items("roots.photo_", [{}, {}, {}, {}]) },
      stats: { item: "stat", min: 1, max: 8, builtin: items("stat", [{}, { full: true }, {}, {}]) },
      features: {
        item: "feature", min: 2, max: 12,
        builtin: items("feature", ["search", "sprout", "audit", "heart", "video", "globe"].map((name) => ({ icon: name }))),
      },
    },
  },
  services: {
    sections: ["hero", "specialties", "process", "contact"],
    lists: {
      services: {
        item: "service", min: 1, max: 12,
        builtin: items("service", [
          { anchor: "consultations", icon: "chat", menu: "services_menu.1" },
          { anchor: "audits", icon: "audit", menu: "services_menu.2" },
          { anchor: "strategy", icon: "map", menu: "services_menu.3" },
          { anchor: "optimization", icon: "sliders", menu: "services_menu.4" },
          { anchor: "management", icon: "layers", menu: "services_menu.5" },
          { anchor: "website", icon: "website", menu: "services_menu.6" },
        ]),
      },
      steps: { item: "step", min: 2, max: 6, builtin: items("step", [{ icon: "form" }, { icon: "phone" }, { icon: "steps" }]) },
    },
  },
  pricing: {
    sections: ["hero", "contact"],
    lists: {
      plans: {
        item: "plan", min: 1, max: 4,
        builtin: items("plan", [{ anchor: "nano" }, { anchor: "micro", featured: true }, { anchor: "small" }]).map((plan) => ({
          ...plan,
          lists: { lines: [1, 2, 3, 4].map((n) => `${plan.id}.item_${n}`) },
        })),
      },
    },
  },
  faqs: {
    sections: ["hero", "questions"],
    lists: {
      faqs: {
        item: "question", min: 1, max: 30,
        builtin: items("faq", [{}, {}, {}, {}, {}, {}, {}]).map((faq) => ({
          ...faq,
          // The third answer is a list of three; the others are one paragraph.
          lists: { paragraphs: faq.id === "faq3" ? ["faq3.answer_1", "faq3.answer_2", "faq3.answer_3"] : [`${faq.id}.answer`] },
        })),
      },
    },
  },
  contact: {
    sections: ["hero", "consult"],
    lists: {
      hours: { item: "line", min: 1, max: 7, builtin: items("hours.line_", [{}, {}, {}]) },
    },
  },
  // The header and footer: no sections, only the footer's two columns of links. The designed ones
  // are links to the site's pages that use the menu's texts, so removing one keeps its text.
  layout: {
    sections: null,
    lists: {
      footer_company: { item: "footer_link", min: 1, max: 8, builtin: ["home", "about", "services"].map((page) => ({ id: `nav.${page}`, page, shared: true })) },
      footer_links: { item: "footer_link", min: 1, max: 8, builtin: ["pricing", "faqs", "contact"].map((page) => ({ id: `nav.${page}`, page, shared: true })) },
    },
  },
};
