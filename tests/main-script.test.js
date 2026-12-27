// src/scripts/main.js run against a small stand-in for the page: the contact form is sent by the
// script (not by the browser's own mailto:) whatever the visitor's motion setting or browser.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../src/scripts/main.js", import.meta.url), "utf8");

function fakeElement() {
  const classes = new Set();
  const attributes = new Map();
  const listeners = {};
  return {
    dataset: {},
    listeners,
    classList: { add: (c) => classes.add(c), contains: (c) => classes.has(c) },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    hasAttribute: (name) => attributes.has(name),
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
  };
}

// Runs main.js on a page with one contact form and one element that fades in.
function runPage({ reduce, observer }) {
  const button = fakeElement();
  const statuses = ["sent", "fallback"].map((formStatus) => ({ dataset: { formStatus }, hidden: true }));
  const form = Object.assign(fakeElement(), {
    elements: { name: { value: "Test" }, email: { value: "test@example.com" }, message: { value: "Hello" } },
    querySelector: () => button,
    querySelectorAll: () => statuses,
    reset() {},
  });
  const reveal = fakeElement();
  const observed = [];
  const requests = [];
  const window = { scrollY: 0, addEventListener() {}, matchMedia: () => ({ matches: reduce }) };
  class IntersectionObserver {
    observe(el) { observed.push(el); }
  }
  if (observer) window.IntersectionObserver = IntersectionObserver;
  runInNewContext(source, {
    window,
    IntersectionObserver: window.IntersectionObserver,
    location: { pathname: "/contact/" },
    document: {
      documentElement: { lang: "en", classList: { contains: () => false } },
      querySelector: () => null,
      getElementById: () => null,
      querySelectorAll: (selector) => ({ "form[data-mailto-form]": [form], "[data-reveal]": [reveal] })[selector] ?? [],
      addEventListener() {},
    },
    fetch: async (url, options) => {
      requests.push({ url, body: JSON.parse(options.body) });
      return { ok: true, json: async () => ({ sent: true }) };
    },
  });
  return { form, reveal, observed, requests, statuses };
}

describe("main.js", () => {
  for (const [name, page] of [
    ["normal motion", { reduce: false, observer: true }],
    ["reduced motion", { reduce: true, observer: true }],
    ["a browser without IntersectionObserver", { reduce: false, observer: false }],
  ]) {
    test(`the contact form is sent to /api/contact/ with ${name}`, async () => {
      const { form, requests, statuses } = runPage(page);
      assert.ok(form.listeners.submit, "the form's submit is handled");
      let prevented = false;
      await form.listeners.submit({ preventDefault: () => { prevented = true; } });
      assert.ok(prevented, "the browser's own mailto: is stopped");
      assert.equal(requests.length, 1);
      assert.equal(requests[0].url, "/api/contact/");
      assert.equal(requests[0].body.message, "Hello");
      assert.deepEqual(statuses.map((s) => s.hidden), [false, true], "the visitor sees the confirmation");
    });
  }

  test("a video's player replaces its link once it is clicked, and not before", () => {
    const listeners = [];
    const made = [];
    runInNewContext(source, {
      window: { scrollY: 0, addEventListener() {}, matchMedia: () => ({ matches: true }) },
      document: {
        documentElement: { lang: "en" },
        querySelector: () => null,
        getElementById: () => null,
        querySelectorAll: () => [],
        addEventListener: (type, fn) => type === "click" && listeners.push(fn),
        createElement: (tag) => { const el = { tag, focus() {} }; made.push(el); return el; },
      },
    });
    let replaced = null;
    const link = { dataset: { video: "dQw4w9WgXcQ", title: "Meet Erika" }, replaceWith: (el) => { replaced = el; } };
    const click = (more = {}) => {
      let prevented = false;
      listeners.forEach((fn) => fn({ target: { closest: (s) => (s === "a[data-video]" ? link : s === ".lang" ? {} : null) }, preventDefault: () => { prevented = true; }, ...more }));
      return prevented;
    };
    assert.equal(made.length, 0);
    assert.equal(click({ ctrlKey: true }), false, "Ctrl+click opens YouTube in a new tab");
    assert.equal(made.length, 0);
    assert.equal(click(), true);
    assert.equal(replaced.tag, "iframe");
    assert.equal(replaced.title, "Meet Erika");
    assert.ok(replaced.src.startsWith("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?"));
  });

  test("content fades in on scroll, or shows at once with reduced motion", () => {
    const normal = runPage({ reduce: false, observer: true });
    assert.deepEqual(normal.observed, [normal.reveal]);
    assert.ok(!normal.reveal.classList.contains("is-in"));
    const reduced = runPage({ reduce: true, observer: true });
    assert.deepEqual(reduced.observed, []);
    assert.ok(reduced.reveal.classList.contains("is-in"));
  });
});
