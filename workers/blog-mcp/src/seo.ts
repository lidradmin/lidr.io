import { markdownToPlainText } from "../../../lib/blog/markdown";
import { parsePostFile, parseTags, validatePost } from "../../../lib/blog/validate";
import type { PostText } from "../../../lib/seo/page-checks";
import { parseSeoFiles } from "../../../lib/seo/parse";
import { ROUTES } from "../../../lib/seo/routes.generated";
import type { SeoContent, SeoIssue } from "../../../lib/seo/types";
import { validateSeo, type SeoContext } from "../../../lib/seo/validate";

type ReadRepo = {
  listTree(repo: string): Promise<{ path: string; sha: string }[]>;
  readBlobs(repo: string, files: { path: string; sha: string }[]): Promise<Record<string, string>>;
};

/** `posts`: the live posts' Google text (see pageTextChecks), from the post files loadSeo already reads. */
export type LoadedSeo = { files: Record<string, string>; content: SeoContent; ctx: SeoContext; issues: SeoIssue[]; posts: PostText[] };

const SEO_FILE = /^(seo\/site\.yml|authors\.yml|seo\/(pages|redirects)\/[^/]+\.ya?ml)$/;
const POST_FILE = /^posts\/[^/]+\.md$/;

/**
 * Reads the SEO files and the facts needed to validate them, the way the site
 * build does. Differences from the build: `reserved` (the site repo's
 * hand-written public/_redirects) isn't visible here, so the build re-checks
 * those addresses; and a post counts as live when its settings parse and it
 * isn't hidden (the build also drops posts with other hard problems).
 *
 * GitHub requests: one tree listing, plus one per needed file (SEO files,
 * tags.yml, every post: a post's draft/redirectTo is only in its text) that
 * isn't in the blob cache yet. See BLOB_FETCH_BUDGET in github.ts. The read is
 * all or nothing: if it can't finish, this throws and nothing is saved.
 */
export async function loadSeo(gh: ReadRepo, repo: string): Promise<LoadedSeo> {
  const tree = await gh.listTree(repo);
  const needed = tree.filter((f) => SEO_FILE.test(f.path) || POST_FILE.test(f.path) || f.path === "tags.yml");
  const texts = await gh.readBlobs(repo, needed);
  const files: Record<string, string> = {};
  for (const p of Object.keys(texts).filter((x) => SEO_FILE.test(x)).sort()) files[p] = texts[p];
  const tags = parseTags(texts["tags.yml"] ?? "").tags;
  const postSlugs: string[] = [];
  const retired: { from: string; to: string }[] = [];
  const posts: PostText[] = [];
  for (const path of Object.keys(texts).filter((p) => POST_FILE.test(p)).sort()) {
    const slug = path.slice("posts/".length).replace(/\.md$/, "");
    const raw = texts[path];
    const p = raw ? parsePostFile(raw) : null;
    if (!p?.ok) continue;
    if (typeof p.data.redirectTo === "string" && p.data.redirectTo) retired.push({ from: `/blog/${slug}/`, to: p.data.redirectTo });
    else if (p.data.draft !== true) postSlugs.push(slug);
    // The text Google is shown, as the blog build works it out (a post with blocking problems isn't built).
    const { meta } = validatePost({ slug, data: p.data, body: p.body, plainText: markdownToPlainText(p.body), tags });
    if (meta && !meta.redirectTo && !meta.draft) posts.push({ slug, title: meta.title, description: meta.description, noindex: meta.noindex });
  }
  const ctx: SeoContext = { routes: ROUTES, postSlugs, topicSlugs: [...tags.keys()], retired };
  const parsed = parseSeoFiles(files);
  const { issues } = validateSeo(parsed.content, ctx);
  return { files, content: parsed.content, ctx, issues: [...parsed.issues, ...issues], posts };
}

const issueId = (i: SeoIssue) => `${i.severity}|${i.target.collection}|${i.target.entry ?? ""}|${i.target.field ?? ""}|${i.message}`;

/** Issues of one severity present after a change that weren't there before it. */
export function newIssues(before: SeoIssue[], after: SeoIssue[], severity: SeoIssue["severity"]): SeoIssue[] {
  const old = new Set(before.filter((i) => i.severity === severity).map(issueId));
  return after.filter((i) => i.severity === severity && !old.has(issueId(i)));
}

/** Errors present after a change that weren't there before it. */
export function newErrors(before: SeoIssue[], after: SeoIssue[]): SeoIssue[] {
  return newIssues(before, after, "error");
}

/** The content and every issue after a proposed file change (`text: null` deletes the file). */
export function applyChange(loaded: LoadedSeo, path: string, text: string | null): { files: Record<string, string>; content: SeoContent; issues: SeoIssue[] } {
  const files = { ...loaded.files };
  if (text === null) delete files[path];
  else files[path] = text;
  const parsed = parseSeoFiles(files);
  const { issues } = validateSeo(parsed.content, loaded.ctx);
  return { files, content: parsed.content, issues: [...parsed.issues, ...issues] };
}

/** Errors a proposed file change would introduce. */
export function checkChange(loaded: LoadedSeo, path: string, text: string | null): SeoIssue[] {
  return newErrors(loaded.issues, applyChange(loaded, path, text).issues);
}
