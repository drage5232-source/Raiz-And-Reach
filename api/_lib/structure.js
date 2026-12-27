// Reads and changes a page's structure: its added sections and the items of its lists (what they
// are and how they're stored: api/_lib/sections.js). Used by the API for saves, restores and the
// check before publishing, by the build, and by the editor in the browser: no Node imports here.
import { HttpError } from "./http.js";
import { ICON_CHOICES, ITEM_TYPES, MAX_ADDED_SECTIONS, PAGE_STRUCTURE, PLACEHOLDER, SECTION_TYPES } from "./sections.js";

const LANGS = ["en", "es"];
const PARTS = ["text", "images", "buttons"];
const SECTION_ID = /^s-[a-z0-9]{8}$/;
const ITEM_ID = /^x-[a-z0-9]{8}$/;
/** A text, photo or button of an added section or item. */
const ADDED_KEY = /^([sx]-[a-z0-9]{8})(?:\.|$)/;

const has = (o, key) => Object.hasOwn(o ?? {}, key);
const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const bad = (message) => new HttpError(400, message);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** An id for a new section ("s") or item ("x"). */
export function newId(kind) {
  const letters = "abcdefghijklmnopqrstuvwxyz0123456789";
  // 252 = 7 x 36: skipping the rest keeps every character equally likely.
  let id = "";
  while (id.length < 8) for (const n of crypto.getRandomValues(new Uint8Array(16))) if (n < 252 && id.length < 8) id += letters[n % 36];
  return `${kind}-${id}`;
}

// --- Reading ---------------------------------------------------------------------------------

const defaultsOf = (options = {}) => Object.fromEntries(Object.entries(options).map(([name, o]) => [name, o.default]));
const pickOptions = (options = {}, from) => Object.fromEntries(Object.keys(options).filter((name) => has(from, name)).map((name) => [name, from[name]]));

/** A list's designed items as they would be stored. */
const designed = (def) => (def.builtin ?? []).map(({ id }) => ({ id }));

/**
 * Everything on a page that can be added, moved or removed, with today's defaults filled in.
 * @param {string} page page key, or "layout"
 * @param {{ order?: string[], sections?: object, lists?: object }} content
 * order: every section, designed and added. sections: the added ones, in page order. owners: every
 * added section and list item, by id. keys: the texts, photos and buttons they have.
 * @returns {{
 *   order: string[],
 *   sections: { id: string, type: string, name: string, options: Record<string, any>, hidden: boolean }[],
 *   lists: Map<string, { def: any, parent: any, items: any[] }>,
 *   owners: Map<string, any>,
 *   keys: Record<"text" | "images" | "buttons", Map<string, { owner: any, name: string, field: any, shown: boolean }>>,
 * }}
 */
export function readStructure(page, content = {}) {
  const base = PAGE_STRUCTURE[page];
  const lists = new Map();
  const owners = new Map();
  const keys = { text: new Map(), images: new Map(), buttons: new Map() };

  const addFields = (owner, type) => {
    if (owner.builtin?.shared) return;
    for (const part of PARTS)
      for (const [name, field] of Object.entries(type[part] ?? {})) {
        if (field.added && owner.builtin) continue;
        keys[part].set(name ? `${owner.id}.${name}` : owner.id, {
          owner, name, field, shown: !owner.hidden && (!field.when || owner.options[field.when] === true),
        });
      }
    for (const name of owner.builtin?.also ?? [])
      keys.text.set(`${owner.id}.${name}`, { owner, name, field: { en: "", es: "", optional: true }, shown: !owner.hidden });
  };
  const addLists = (owner, type) => {
    for (const [name, def] of Object.entries(type.lists ?? {}))
      addList(`${owner.id}.${name}`, { ...def, builtin: owner.builtin?.lists?.[name]?.map((id) => ({ id })) }, owner);
  };
  const addList = (name, def, parent) => {
    const type = ITEM_TYPES[def.item];
    const list = { def, parent, items: [] };
    lists.set(name, list);
    for (const stored of has(content.lists, name) ? content.lists[name] : designed(def)) {
      const builtin = def.builtin?.find((b) => b.id === stored.id);
      const item = {
        kind: "item", id: stored.id, type: def.item, name: type.name, list: name, parent, builtin,
        hidden: parent?.hidden ?? false,
        options: { ...defaultsOf(type.options), ...pickOptions(type.options, builtin), ...pickOptions(type.options, stored) },
      };
      list.items.push(item);
      owners.set(item.id, item);
      addFields(item, type);
      addLists(item, type);
    }
  };

  const order = content.order ?? base.sections ?? [];
  const sections = order.filter((id) => has(content.sections, id)).map((id) => {
    const stored = content.sections[id];
    const type = SECTION_TYPES[stored.type];
    if (!type) throw new Error(`Unknown section type "${stored.type}"`);
    return { kind: "section", id, type: stored.type, name: type.name, options: { ...defaultsOf(type.options), ...pickOptions(type.options, stored.options) }, hidden: stored.hidden === true };
  });
  for (const [name, def] of Object.entries(base.lists)) addList(name, def, null);
  for (const section of sections) {
    owners.set(section.id, section);
    addFields(section, SECTION_TYPES[section.type]);
    addLists(section, SECTION_TYPES[section.type]);
  }
  return { order, sections, lists, owners, keys };
}

const designs = new Map();
/** The page as designed, before anything was added or removed. */
function design(page) {
  if (!designs.has(page)) designs.set(page, readStructure(page));
  return designs.get(page);
}

/** The added section or list item a text, photo or button belongs to, if any: also when it was deleted. */
export function ownerOf(page, part, key) {
  return ADDED_KEY.exec(key)?.[1] ?? design(page).keys[part].get(key)?.owner.id ?? null;
}

// --- Changing --------------------------------------------------------------------------------

/** The id in a YouTube address (or the id itself), "" for none, or null when it isn't one. */
export function youtubeId(value) {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v || /^[\w-]{11}$/.test(v)) return v;
  const m = /^(?:https?:\/\/)?(?:(?:www\.|m\.)?youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/.exec(v);
  return m ? m[1] : null;
}

function checkOption(def, value, label) {
  const ok =
    def.kind === "choice" ? def.values.includes(value)
    : def.kind === "switch" ? typeof value === "boolean"
    : def.kind === "icon" ? ICON_CHOICES.includes(value)
    : youtubeId(value) !== null;
  if (!ok) throw bad(def.kind === "youtube" ? `${label}: that isn't a YouTube address.` : `${label}: invalid value.`);
  return def.kind === "youtube" ? youtubeId(value) : value;
}

/** Checked options out of a change. `not` lists its other fields. */
function checkOptions(type, change, not = []) {
  const out = {};
  for (const [name, value] of Object.entries(change)) {
    if (not.includes(name)) continue;
    if (!has(type.options, name)) throw bad(`${type.name}: unknown option "${name}".`);
    out[name] = checkOption(type.options[name], value, `${type.name}, ${name.replace("_", " ")}`);
  }
  return out;
}

/** The parts of a change to the sections or one list, with their shape checked. */
function checkSequence(change, label) {
  if (!isObject(change)) throw bad(`${label}: invalid change.`);
  for (const field of Object.keys(change)) if (!["add", "remove", "set", "order", "moved"].includes(field)) throw bad(`${label}: unknown field "${field}".`);
  const { add = [], remove = [], set = {}, order = [], moved = false } = change;
  const ids = (v) => Array.isArray(v) && v.length <= 100 && v.every((id) => typeof id === "string");
  if (!Array.isArray(add) || add.length > 100 || !add.every((a) => isObject(a) && typeof a.id === "string") || !ids(remove) || !ids(order) || !isObject(set) || !Object.values(set).every(isObject) || typeof moved !== "boolean")
    throw bad(`${label}: invalid change.`);
  if (new Set(add.map((a) => a.id)).size !== add.length) throw bad(`${label}: the same one is added twice.`);
  return { add, remove: new Set(remove), set, order: [...new Set(order)], moved };
}

/**
 * The new order, starting from the latest one. `order` is how the editor saw it, with their own
 * additions in place. Unless they moved something, it only says where the additions go. Whatever
 * someone else added in the meantime stays, after the same neighbour.
 */
function mergeOrder(latest, { added, remove, order, moved }) {
  const kept = latest.filter((id) => !remove.has(id));
  const place = (result, id, seen) => {
    if (result.includes(id)) return;
    const at = seen.indexOf(id);
    for (let i = at - 1; i >= 0; i--) if (result.includes(seen[i])) return result.splice(result.indexOf(seen[i]) + 1, 0, id);
    for (let i = at + 1; at >= 0 && i < seen.length; i++) if (result.includes(seen[i])) return result.splice(result.indexOf(seen[i]), 0, id);
    result.push(id);
  };
  if (!moved) {
    const result = [...kept];
    for (const id of [...order.filter((o) => added.includes(o)), ...added]) place(result, id, order);
    return result;
  }
  const result = order.filter((id) => kept.includes(id) || added.includes(id));
  for (const id of added) place(result, id, order);
  for (const id of kept) place(result, id, latest);
  return result;
}

/** Leave out whatever is still as designed, and put the structure after the SEO fields in the file. */
function store(page, content, { order, sections, lists }) {
  const { seo, order: _o, sections: _s, lists: _l, ...rest } = content;
  const known = readStructure(page, { order, sections, lists }).lists;
  const kept = Object.fromEntries(Object.entries(lists).filter(([name, items]) => known.has(name) && !same(items, designed(known.get(name).def))));
  return {
    ...(seo ? { seo } : {}),
    ...(same(order, PAGE_STRUCTURE[page].sections ?? []) ? {} : { order }),
    ...(Object.keys(sections).length ? { sections } : {}),
    ...(Object.keys(kept).length ? { lists: kept } : {}),
    ...rest,
  };
}

/** Starter value of a field. {nn} in a text is the item's place in its list: 01, 02, ... */
function starter(part, field, place) {
  if (part === "images") return { ...PLACEHOLDER, alt: { en: "", es: "" } };
  const words = Object.fromEntries(LANGS.map((l) => [l, field[l].replace("{nn}", String(place).padStart(2, "0"))]));
  return part === "buttons" ? { text: words, link: field.link } : words;
}

/** Give everything on the page its texts, photos and buttons (from `old` if it has them), and drop those of deleted parts. */
function fillFields(page, content, old) {
  const now = readStructure(page, content);
  for (const part of PARTS) {
    const values = content[part];
    for (const key of Object.keys(values)) if (!now.keys[part].has(key) && ownerOf(page, part, key)) delete values[key];
    for (const [key, { owner, field }] of now.keys[part]) {
      if (has(old?.[part], key)) values[key] = structuredClone(old[part][key]);
      else if (!has(values, key)) {
        const place = owner.kind === "item" ? now.lists.get(owner.list).items.indexOf(owner) + 1 : 1;
        values[key] = starter(part, field, place);
      }
    }
  }
}

/** Whether a text is still the starter one with a number ("STEP 02"), in this language. */
export const isNumbered = (field, l, text) => field[l].includes("{nn}") && new RegExp(`^${field[l].replace("{nn}", "\\d\\d")}$`).test(text);

/**
 * Number the items again after some were added, moved or deleted: a text that is still the starter
 * one with a number ("STEP 02") gets the item's new place. Labels in the editor's own words stay.
 */
export function renumber(page, content) {
  const out = structuredClone(content);
  const { keys, lists } = readStructure(page, out);
  for (const [key, { owner, field }] of keys.text) {
    if (!field.en.includes("{nn}") || !out.text[key]) continue;
    const place = String(lists.get(owner.list).items.indexOf(owner) + 1).padStart(2, "0");
    for (const l of LANGS) if (isNumbered(field, l, out.text[key][l])) out.text[key][l] = field[l].replace("{nn}", place);
  }
  return out;
}

/** Items a new list starts with. */
const starterItems = (def) => (def.builtin ? designed(def) : Array.from({ length: def.start }, () => ({ id: newId("x"), ...defaultsOf(ITEM_TYPES[def.item].options) })));

/**
 * Apply an editor's changes to the sections and lists of the latest version of a page. The editor
 * uses it too, to add a section with its starter content.
 * change: { sections?: Sequence, lists?: { name: Sequence } }, where a Sequence is
 *   { add?: [{ id, ...options }], remove?: [id], set?: { id: options }, order?: [id], moved?: boolean }
 *   (a section is added as { id, type, options?, hidden? } and set as { options?, hidden? })
 * @returns {{ content, counts: { added, removed, itemsAdded, itemsRemoved, changed, moved }, fresh: Set<string>, dropped: string[] }}
 *   fresh: ids that weren't there before; dropped: ids the change was for, but someone else deleted
 */
export function applyStructure(page, current, change) {
  const content = structuredClone(current);
  const counts = { added: 0, removed: 0, itemsAdded: 0, itemsRemoved: 0, changed: 0, moved: 0 };
  const fresh = new Set();
  const dropped = new Set();
  const result = () => ({ content, counts, fresh, dropped: [...dropped] });
  if (change.sections === undefined && change.lists === undefined) return result();

  const base = PAGE_STRUCTURE[page];
  const state = { order: [...(content.order ?? base.sections ?? [])], sections: content.sections ?? {}, lists: content.lists ?? {} };
  const read = () => readStructure(page, state);

  if (change.sections !== undefined) {
    if (!base.sections) throw bad("The header and footer have no sections.");
    const { add, remove, set, order, moved } = checkSequence(change.sections, "Sections");
    for (const id of remove) {
      if (base.sections.includes(id)) throw bad("The page's own sections can't be deleted.");
      if (!has(state.sections, id)) continue; // someone else already did
      delete state.sections[id];
      counts.removed++;
    }
    const added = [];
    for (const { id, type, options = {}, hidden = false, ...rest } of add) {
      if (!SECTION_ID.test(id)) throw bad("Sections: invalid id.");
      if (!has(SECTION_TYPES, type)) throw bad(`Unknown section type "${type}".`);
      const def = SECTION_TYPES[type];
      if (Object.keys(rest).length || !isObject(options) || typeof hidden !== "boolean") throw bad(`${def.name}: invalid change.`);
      if (def.pages && !def.pages.includes(page)) throw bad(`${def.name}: this page already has one.`);
      const checked = checkOptions(def, options);
      if (has(state.sections, id)) {
        // The same save again, for example because the answer to the first one got lost.
        if (state.sections[id].type !== type) throw bad("Sections: invalid id.");
        Object.assign(state.sections[id].options, checked);
        state.sections[id].hidden = hidden;
        continue;
      }
      if (def.once && Object.values(state.sections).some((s) => s.type === type)) throw bad(`${def.name}: this page already has one.`);
      state.sections[id] = { type, options: { ...defaultsOf(def.options), ...checked }, hidden };
      added.push(id);
      fresh.add(id);
      counts.added++;
    }
    if (added.length && Object.keys(state.sections).length > MAX_ADDED_SECTIONS) throw bad(`A page can have up to ${MAX_ADDED_SECTIONS} added sections.`);
    for (const [id, { options = {}, hidden, ...rest }] of Object.entries(set)) {
      if (base.sections.includes(id)) throw bad("The page's own sections can't be changed or hidden.");
      if (!SECTION_ID.test(id)) throw bad("Sections: invalid id.");
      if (!has(state.sections, id)) {
        dropped.add(id);
        continue;
      }
      const section = state.sections[id];
      const def = SECTION_TYPES[section.type];
      if (Object.keys(rest).length || !isObject(options) || (hidden !== undefined && typeof hidden !== "boolean")) throw bad(`${def.name}: invalid change.`);
      Object.assign(section.options, checkOptions(def, options));
      if (hidden !== undefined) section.hidden = hidden;
      counts.changed++;
    }
    state.order = mergeOrder(state.order, { added, remove, order, moved });
    if (moved) counts.moved++;
    // The hero stays on top (it has the page's main heading), and the page's own sections in their order.
    if (!same(state.order.filter((id) => base.sections.includes(id)), base.sections)) throw bad("The page's own sections can't be moved.");
    if (state.order[0] !== base.sections[0]) throw bad("Sections can't go above the top of the page.");
  }

  if (change.lists !== undefined && !isObject(change.lists)) throw bad("Lists: invalid change.");
  const waiting = new Map(Object.entries(change.lists ?? {}));
  // A list inside an item can only be changed once the item is there, so outer lists go first.
  for (let progress = true; progress && waiting.size; ) {
    progress = false;
    for (const [name, raw] of waiting) {
      const list = read().lists.get(name);
      if (!list) continue;
      waiting.delete(name);
      progress = true;
      changeList(name, list, checkSequence(raw, ITEM_TYPES[list.def.item].name));
    }
  }
  for (const name of waiting.keys()) {
    // Someone else deleted the section or item this list was in; anything else never existed.
    const owner = ADDED_KEY.exec(name)?.[1] ?? design(page).lists.get(name)?.parent?.id;
    if (!owner || read().owners.has(owner)) throw bad(`Unknown list "${name}".`);
    dropped.add(owner);
  }

  function changeList(name, { def, parent, items }, { add, remove, set, order, moved }) {
    const type = ITEM_TYPES[def.item];
    // A list in something new begins empty: the editor sends all of it.
    const isNew = parent !== null && fresh.has(parent.id);
    const latest = isNew ? [] : (has(state.lists, name) ? state.lists[name] : designed(def));
    const byId = new Map(latest.map((item) => [item.id, item]));
    const taken = read().owners;
    const counted = isNew ? {} : counts;
    const isBuiltin = (id) => def.builtin?.some((b) => b.id === id) ?? false;
    for (const id of remove) if (byId.delete(id)) counted.itemsRemoved++;
    const added = [];
    const touched = [];
    for (const { id, ...options } of add) {
      if (!ITEM_ID.test(id) && !isBuiltin(id)) throw bad(`${type.name}: invalid id.`);
      const checked = checkOptions(type, options);
      touched.push(id);
      if (byId.has(id)) {
        Object.assign(byId.get(id), checked);
        continue;
      }
      if (taken.has(id) && !items.some((item) => item.id === id)) throw bad(`${type.name}: that id is used somewhere else.`);
      byId.set(id, { id, ...(isBuiltin(id) ? {} : defaultsOf(type.options)), ...checked });
      added.push(id);
      fresh.add(id);
      counted.itemsAdded++;
    }
    for (const [id, options] of Object.entries(set)) {
      if (!ITEM_ID.test(id) && !isBuiltin(id)) throw bad(`${type.name}: invalid id.`);
      const checked = checkOptions(type, options);
      if (!byId.has(id)) {
        dropped.add(id);
        continue;
      }
      Object.assign(byId.get(id), checked);
      touched.push(id);
      counted.changed++;
    }
    const ids = mergeOrder(latest.map((item) => item.id), { added, remove, order, moved });
    if (moved) counted.moved++;
    if (added.length && ids.length > def.max) throw bad(`${type.name}: there can be up to ${def.max} here.`);
    if ((isNew || remove.size) && ids.length < def.min) throw bad(`${type.name}: there have to be at least ${def.min} here.`);
    state.lists[name] = tidyItems(type, def, ids.map((id) => byId.get(id)), touched);
  }

  // New sections and items whose lists the editor didn't send start with the usual number of items.
  for (let again = true; again; ) {
    again = false;
    for (const [name, { def, parent }] of read().lists) {
      if (!parent || !fresh.has(parent.id) || has(state.lists, name)) continue;
      state.lists[name] = starterItems(def);
      for (const { id } of state.lists[name]) fresh.add(id);
      again = true;
    }
  }

  const stored = store(page, content, state);
  fillFields(page, stored);
  return { ...result(), content: stored };
}

/** Designed items only store options that differ from the design; only one item keeps a `unique` option. */
function tidyItems(type, def, items, touched) {
  const builtin = (id) => def.builtin?.find((b) => b.id === id);
  const value = (item, name) => item[name] ?? builtin(item.id)?.[name] ?? type.options[name].default;
  for (const [name, option] of Object.entries(type.options ?? {})) {
    if (!option.unique) continue;
    const on = items.filter((item) => value(item, name));
    const winner = on.findLast((item) => touched.includes(item.id)) ?? on[0];
    for (const item of on) if (item !== winner) item[name] = false;
  }
  return items.map((item) => {
    const b = builtin(item.id);
    if (!b) return { id: item.id, ...pickOptions(type.options, item) };
    const own = Object.entries(pickOptions(type.options, item)).filter(([name, v]) => v !== (b[name] ?? type.options[name].default));
    return { id: item.id, ...Object.fromEntries(own) };
  });
}

/**
 * A copy of an added section, right under it: its settings, texts, photos, buttons and items.
 * @returns {{ content: object, id: string }} id: the copy's
 */
export function duplicateSection(page, content, id) {
  const { order, sections, lists, keys } = readStructure(page, content);
  const section = sections.find((s) => s.id === id);
  if (!section) throw bad("That section isn't there any more.");
  // The new id of everything in it.
  const ids = new Map([[id, newId("s")]]);
  const copyOf = (name) => name.replace(/^[^.]+/, (owner) => ids.get(owner));
  const change = {
    sections: { add: [{ id: ids.get(id), type: section.type, options: section.options, hidden: section.hidden }], order: order.flatMap((x) => (x === id ? [x, ids.get(id)] : [x])) },
    lists: {},
  };
  for (const [name, { parent, items }] of lists) {
    if (!parent || !ids.has(parent.id)) continue;
    for (const item of items) ids.set(item.id, newId("x"));
    change.lists[copyOf(name)] = { add: items.map((item) => ({ id: ids.get(item.id), ...item.options })) };
  }
  const next = applyStructure(page, content, change).content;
  for (const part of PARTS)
    for (const [key, { owner }] of keys[part]) if (ids.has(owner.id) && has(content[part], key)) next[part][copyOf(key)] = structuredClone(content[part][key]);
  return { content: next, id: ids.get(id) };
}

/** Whether a page has any of the fields in `change`, so it needs applyStructure. */
export const changesStructure = (change) => change.sections !== undefined || change.lists !== undefined;

// --- Comparing (the editor) ------------------------------------------------------------------

/**
 * What changed in the sections and lists, as applyStructure takes it.
 * @returns {{ patch: { sections?: object, lists?: object }, count: number, now: ReturnType<typeof readStructure> }} count: separate edits;
 *   now: the current structure (readStructure)
 */
export function diffStructure(page, saved, current) {
  const before = readStructure(page, saved);
  const now = readStructure(page, current);
  const patch = {};
  let count = 0;

  const compare = (was, is, describe, change) => {
    const old = new Map(was.map((x) => [x.id, x]));
    const ids = is.map((x) => x.id);
    const out = {};
    const add = is.filter((x) => !old.has(x.id));
    if (add.length) out.add = add.map(describe);
    const remove = [...old.keys()].filter((id) => !ids.includes(id));
    if (remove.length) out.remove = remove;
    for (const x of is) {
      const d = old.has(x.id) && change(old.get(x.id), x);
      if (d) (out.set ??= {})[x.id] = d;
    }
    return out;
  };
  const changedOptions = (a, b) => {
    const out = Object.fromEntries(Object.entries(b.options).filter(([name, v]) => a.options[name] !== v));
    return Object.keys(out).length ? out : null;
  };
  const finish = (out, oldOrder, newOrder) => {
    const moved = !same(oldOrder.filter((id) => newOrder.includes(id)), newOrder.filter((id) => oldOrder.includes(id)));
    if (moved) out.moved = true;
    if (moved || out.add) out.order = newOrder;
    return { out, edits: (out.add?.length ?? 0) + (out.remove?.length ?? 0) + Object.keys(out.set ?? {}).length + (moved ? 1 : 0) };
  };

  const s = finish(
    compare(
      before.sections,
      now.sections,
      ({ id, type, options, hidden }) => ({ id, type, options, hidden }),
      (a, b) => {
        const options = changedOptions(a, b);
        const hidden = a.hidden !== b.hidden;
        return options || hidden ? { ...(options ? { options } : {}), ...(hidden ? { hidden: b.hidden } : {}) } : null;
      },
    ),
    before.order,
    now.order,
  );
  if (s.edits) patch.sections = s.out;
  count += s.edits;

  for (const [name, { items, parent }] of now.lists) {
    // Something new sends its lists whole, and counts as one edit with them.
    const isNew = parent !== null && !before.owners.has(parent.id);
    const was = isNew ? [] : (before.lists.get(name)?.items ?? []);
    const { out, edits } = finish(compare(was, items, ({ id, options }) => ({ id, ...options }), changedOptions), was.map((x) => x.id), items.map((x) => x.id));
    if (!edits) continue;
    (patch.lists ??= {})[name] = out;
    if (!isNew) count += edits;
  }
  return { patch, count, now };
}

// --- Restoring and publishing ----------------------------------------------------------------

/** Only what today's code still knows: an old version can have section types or options that are gone. */
function knownStructure(page, { order, sections = {}, lists = {} }) {
  const base = PAGE_STRUCTURE[page];
  const valid = (options, from) =>
    Object.fromEntries(
      Object.entries(options ?? {}).map(([name, def]) => {
        try {
          return [name, checkOption(def, from?.[name], name)];
        } catch {
          return [name, def.default];
        }
      }),
    );
  const out = { order: [], sections: {}, lists: {} };
  for (const [id, s] of Object.entries(sections))
    if (SECTION_ID.test(id) && has(SECTION_TYPES, s?.type)) out.sections[id] = { type: s.type, options: valid(SECTION_TYPES[s.type].options, s.options), hidden: s.hidden === true };
  const own = base.sections ?? [];
  const added = mergeOrder(own, { added: Object.keys(out.sections), remove: new Set(), order: order ?? own, moved: false });
  out.order = added;
  // Outer lists first, as the inner ones are only known once their item is there.
  const waiting = new Map(Object.entries(lists));
  for (let progress = true; progress; ) {
    progress = false;
    for (const [name, items] of waiting) {
      const list = readStructure(page, out).lists.get(name);
      if (!list || !Array.isArray(items)) continue;
      waiting.delete(name);
      progress = true;
      const { def } = list;
      const type = ITEM_TYPES[def.item];
      const known = items.filter((item) => ITEM_ID.test(item?.id) || def.builtin?.some((b) => b.id === item?.id));
      if (!known.length) continue;
      const full = known.map((item) => {
        const b = def.builtin?.find((x) => x.id === item.id);
        return { id: item.id, ...valid(type.options, { ...defaultsOf(type.options), ...pickOptions(type.options, b), ...pickOptions(type.options, item) }) };
      });
      out.lists[name] = tidyItems(type, def, full, []);
    }
  }
  return out;
}

/** `content` with the sections, lists and order of an older version, and what is in them. */
export function restoreStructure(page, content, old) {
  const restored = store(page, structuredClone(content), knownStructure(page, old));
  fillFields(page, restored, old);
  return restored;
}

/**
 * What isn't ready for the live site: starter text, placeholder photos, empty or missing texts, a
 * video section without a video. Hidden sections and switched-off fields don't count.
 * section: the added section it is in, if it is in one.
 * @returns {{ id: string, name: string, key: string, kind: "starter" | "empty" | "photo" | "video" | "missing", lang?: "en" | "es", section?: { id: string, name: string } }[]}
 */
export function unfinished(page, content) {
  const problems = [];
  const { keys, sections } = readStructure(page, content);
  const around = (owner) => (owner.parent ? around(owner.parent) : owner.kind === "section" ? { section: { id: owner.id, name: owner.name } } : {});
  for (const part of PARTS)
    for (const [key, { owner, field, shown }] of keys[part]) {
      const add = (kind, lang) => problems.push({ id: owner.id, name: owner.name, key, kind, ...(lang ? { lang } : {}), ...around(owner) });
      const value = content[part]?.[key];
      if (!value) add("missing");
      else if (!shown) continue;
      else if (part === "images") {
        if (value.src === PLACEHOLDER.src) add("photo");
      } else {
        const words = part === "buttons" ? value.text : value;
        // An optional text can be left out, but not in only one language.
        const needed = !field.optional || LANGS.some((l) => words[l]?.trim());
        for (const l of LANGS) {
          if (!words[l]?.trim()) needed && add("empty", l);
          else if (!field.ok && words[l] === field[l]) add("starter", l);
        }
      }
    }
  for (const s of sections)
    if (!s.hidden && has(s.options, "video") && !s.options.video) problems.push({ id: s.id, name: s.name, key: s.id, kind: "video", ...around(s) });
  return problems;
}
