// Did a code change alter the pages? Builds the site twice, from an earlier commit and from the
// files as they are now, and compares every page (and the styles).
//
//   npm run compare                    against main
//   npm run compare -- --base <ref>    against another branch, tag or commit
//   npm run compare -- --css-ok        style changes are expected: only report them
//   npm run compare -- --dist <dir>    compare an existing build instead of building the current files
//
// Both builds use today's content files, so text edited at /admin doesn't count as a difference:
// only the code does. The earlier build is kept in .page-baseline/ and reused.
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CACHE = join(ROOT, ".page-baseline");
const run = promisify(execFile);

const files = (dir, wanted) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && wanted.test(f.name))
    .map((f) => relative(dir, join(f.parentPath, f.name)).replaceAll("\\", "/"))
    .sort();

/** Elements that start on their own line: spaces next to them never show. */
const BLOCK = "html|head|body|meta|link|title|script|style|main|header|footer|section|article|aside|nav|div|p|ul|ol|li|h[1-6]|figure|form";
const SPACE_BEFORE = new RegExp(`\\s+(?=</?(?:${BLOCK})[\\s>])`, "g");
const SPACE_AFTER = new RegExp(`(</?(?:${BLOCK})(?:\\s[^>]*)?>)\\s+`, "g");

/** A page without the differences that don't matter: file hashes, icon numbering, spacing between blocks. */
export function normalize(html) {
  const gradients = new Map();
  return html
    .replace(/(\/_astro\/[\w.-]+?)\.[\w-]{8}\.(css|js|woff2?)/g, "$1.$2")
    .replace(/\big\d+\b/g, (id) => gradients.get(id) ?? gradients.set(id, `ig#${gradients.size + 1}`).get(id))
    // Needs the git history, which the earlier build doesn't have.
    .replace(/\s*<lastmod>[^<]*<\/lastmod>/g, "")
    .replace(/\s+/g, " ")
    .replace(SPACE_BEFORE, "")
    .replace(SPACE_AFTER, "$1")
    .trim();
}

/** Where two texts first differ, with some text around it. */
export function firstDifference(a, b) {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const from = Math.max(0, i - 80);
  return { before: a.slice(from, i + 120), now: b.slice(from, i + 120) };
}

/** What differs between two built sites. */
export function compareSites(before, now) {
  const wanted = /\.(html|xml|txt)$/;
  const [a, b] = [files(before, wanted), files(now, wanted)];
  const problems = [
    ...a.filter((f) => !b.includes(f)).map((file) => ({ file, what: "is gone" })),
    ...b.filter((f) => !a.includes(f)).map((file) => ({ file, what: "is new" })),
  ];
  for (const file of a.filter((f) => b.includes(f))) {
    const [x, y] = [before, now].map((dir) => normalize(readFileSync(join(dir, file), "utf8")));
    if (x !== y) problems.push({ file, what: "changed", ...firstDifference(x, y) });
  }
  const css = (dir) => files(dir, /\.css$/).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
  return { pages: a.length, problems, cssChanged: css(before) !== css(now) };
}

const build = (cwd) => run(process.execPath, [join(ROOT, "node_modules/astro/bin/astro.mjs"), "build"], { cwd, maxBuffer: 50_000_000 });

/** The site built from an earlier commit's code with today's content. Reuses an earlier build of the same. */
async function baseline(ref) {
  const sha = execFileSync("git", ["rev-parse", "--verify", `${ref}^{commit}`], { cwd: ROOT, encoding: "utf8" }).trim();
  const content = createHash("sha1");
  for (const f of files(join(ROOT, "src/content"), /\.json$/)) content.update(f).update(readFileSync(join(ROOT, "src/content", f)));
  const dir = join(CACHE, `${sha.slice(0, 10)}-${content.digest("hex").slice(0, 8)}`);
  if (existsSync(join(dir, "dist/index.html"))) return { sha, dist: join(dir, "dist") };

  // Built under another name first, so an interrupted build is never reused.
  const temp = `${dir}.tmp`;
  rmSync(temp, { recursive: true, force: true });
  mkdirSync(temp, { recursive: true });
  execFileSync("git", ["archive", "--format=tar", "-o", join(temp, "site.tar"), sha], { cwd: ROOT });
  execFileSync("tar", ["-xf", "site.tar"], { cwd: temp });
  rmSync(join(temp, "site.tar"));
  rmSync(join(temp, "src/content"), { recursive: true });
  cpSync(join(ROOT, "src/content"), join(temp, "src/content"), { recursive: true });
  await build(temp);
  rmSync(dir, { recursive: true, force: true });
  renameSync(temp, dir);
  return { sha, dist: join(dir, "dist") };
}

async function main() {
  const option = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
  const ref = option("--base") ?? "main";
  const dist = option("--dist");
  // Side by side: each takes about 15 seconds.
  const [base] = await Promise.all([baseline(ref), dist ? null : build(ROOT)]);
  const { pages, problems, cssChanged } = compareSites(base.dist, resolve(dist ?? join(ROOT, "dist")));

  for (const p of problems) {
    console.log(`\n✗ ${p.file} ${p.what}`);
    if (p.before) console.log(`  before: …${p.before}…\n  now:    …${p.now}…`);
  }
  const cssOk = process.argv.includes("--css-ok");
  if (cssChanged) console.log(`\n${cssOk ? "•" : "✗"} The styles changed.${cssOk ? "" : " If that's intended, add --css-ok."}`);
  const failed = problems.length > 0 || (cssChanged && !cssOk);
  console.log(`\n${failed ? "Different from" : "Same as"} ${ref} (${base.sha.slice(0, 7)}): ${pages} files compared, ${problems.length} different.`);
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
