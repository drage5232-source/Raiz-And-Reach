// The services on the Services page are also in the Services menu, on every page, and in the list of
// places a button can go. On the other pages they come from the saved draft of the Services page.
import { readLayout, readPage } from "../lib/pieces";
import { drawServicesMenu } from "../lib/sections/render";
import { api } from "./api";
import { adminLinks } from "./address";
import { skeletons, toElements } from "./draw";
import type { Editor } from "./editor";
import { splitContent } from "./layout";
import type { PageContent } from "./model";

let ed: Editor;
let saved: PageContent | null = null;

const content = () => (ed.page === "services" ? ed.current : saved);

export async function startServices(editor: Editor) {
  ed = editor;
  await refreshServices();
}

/** Get the services again: at the start, and after the draft was discarded. */
export async function refreshServices() {
  if (ed.page === "services") return;
  try {
    saved = (await api.content("services")).content;
  } catch {
    return; // the menu stays as it was published
  }
  syncMenu();
}

/** Redraw the menu if services were added, moved, removed or left out of it. `fill` puts in the texts. */
export function syncMenu(fill?: (scope: ParentNode) => void) {
  const services = content();
  const menu = document.querySelector<HTMLElement>(".dropdown ul");
  if (!services || !menu || menu.querySelector(".rr-is-editing")) return;
  const layout = readLayout(splitContent(ed.current).layout, ed.lang);
  const next = toElements(drawServicesMenu(readPage(services, "services", ed.lang), layout, ed.page));
  if (skeletons(next) === skeletons(menu) && next.textContent === menu.textContent) return;
  adminLinks(next);
  fill?.(next);
  menu.replaceChildren(next);
}

/** The services as places a button can go. */
export function serviceTargets(): [link: string, label: string][] {
  const services = content();
  if (!services) return [];
  const c = readPage(services, "services", "en");
  return c.list("services").map(({ id, builtin }) => [`services#${builtin?.anchor ?? id}`, `Services: ${c.text(`${id}.title`).replace(/\*\*/g, "")}`]);
}
