// /api/content (editors only)
//   GET ?page=home   the page's content, from the draft if there is one -> { page, content, source }
//   PUT { page, seo?, text?, images?, buttons?, sections?, lists? }   save changes to the draft
//        -> { page, content, saved, dropped }   (dropped: see applyPatch)
// page "layout" is the header and footer shown on every page (src/content/layout.json; no seo).
import { requireEditor } from "./_lib/auth.js";
import { applyPatch, checkPage, contentName, contentPath, LAYOUT, newUploads, parseContent, serialize } from "./_lib/content.js";
import { draftBranch, ensureDraftBranch, getFile, hasFile, liveBranch, putFile, readBranch } from "./_lib/github.js";
import { HttpError, json, readJson, route } from "./_lib/http.js";

async function load(page, branch) {
  let file = await getFile(contentPath(page), branch);
  // A draft started before this file was added to the site doesn't have it yet: use the live one.
  // Saving then adds it to the draft (no sha = new file there).
  if (!file && branch === draftBranch()) {
    const live = await getFile(contentPath(page), liveBranch());
    if (live) file = { text: live.text, sha: undefined };
  }
  if (!file) throw new HttpError(404, "This page's content file is missing.");
  return { ...file, content: parseContent(file.text, `${page}@${branch}`, { seo: page !== LAYOUT }) };
}

export default route({
  async GET(request) {
    requireEditor(request);
    const page = checkPage(new URL(request.url).searchParams.get("page"));
    const branch = await readBranch();
    const { content } = await load(page, branch);
    return json({ page, content, source: branch === draftBranch() ? "draft" : "live" });
  },

  async PUT(request) {
    const user = requireEditor(request);
    const { page: rawPage, ...patch } = await readJson(request);
    const page = checkPage(rawPage);
    // Apply to the latest draft, so two editors changing different texts don't undo each other.
    const branch = await readBranch();
    const current = await load(page, branch);
    const { content, summary, changed, dropped } = applyPatch(current.content, patch, page);
    if (!changed) return json({ page, content, saved: false, dropped });
    // An uploaded photo is gone when someone discarded the draft it was in.
    for (const src of newUploads(patch))
      if (!(await hasFile(`public${src}`, branch))) throw new HttpError(400, "A photo you added isn't on the server any more. Please upload it again.");
    // Only now: a refused save must not leave an empty draft behind.
    await ensureDraftBranch();
    await putFile(contentPath(page), serialize(content), {
      message: `Edit ${contentName(page)}: ${summary}`,
      sha: current.sha,
      author: user,
    });
    return json({ page, content, saved: true, dropped });
  },
});
