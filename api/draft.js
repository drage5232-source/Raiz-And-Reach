// /api/draft (editors only)
//   GET     unpublished changes -> { hasDraft, pages, photos, saves: [{ message, author, date }] }
//   POST    publish them (live in about 1-2 minutes, once Vercel has rebuilt the site)
//           422 { error, problems } while an added section or item isn't finished (see unfinishedPages)
//   DELETE  discard them
import { requireEditor } from "./_lib/auth.js";
import { contentPath, LAYOUT, pageOfPath, parseContent, unfinishedPages } from "./_lib/content.js";
import { deleteDraft, draftBranch, draftStatus, getFile, publishDraft } from "./_lib/github.js";
import { HttpError, json, route } from "./_lib/http.js";

function describe(status) {
  return {
    hasDraft: status.hasDraft,
    pages: [...new Set(status.files.map(pageOfPath).filter(Boolean))],
    photos: status.files.filter((f) => f.startsWith("public/assets/img/uploads/")).length,
    saves: status.commits.map(({ message, author, date }) => ({ message, author, date })).reverse(),
  };
}

/** Refuse to publish starter text or placeholder photos. */
async function checkFinished(status) {
  const changed = [...new Set(status.files.map(pageOfPath))].filter((page) => page && page !== "site");
  const pages = await Promise.all(
    changed.map(async (page) => {
      const file = await getFile(contentPath(page), draftBranch());
      return file && { page, content: parseContent(file.text, `${page} draft`, { seo: page !== LAYOUT }) };
    }),
  );
  const found = unfinishedPages(pages.filter(Boolean));
  if (found) throw new HttpError(422, found.message, { problems: found.problems });
}

export default route({
  async GET(request) {
    requireEditor(request);
    return json(describe(await draftStatus()));
  },

  async POST(request) {
    const user = requireEditor(request);
    const published = await publishDraft(user, checkFinished);
    return json({ published: describe(published) });
  },

  async DELETE(request) {
    requireEditor(request);
    await deleteDraft();
    return json({ hasDraft: false });
  },
});
