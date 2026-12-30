// scripts/seo/build.ts
import { absolute } from "../../lib/blog/jsonld";
import { lookupImage, type ImageManifest } from "../../lib/blog/markdown";
import type { BlogData, Problem } from "../../lib/blog/types";
import { parseSeoFiles } from "../../lib/seo/parse";
import { ROUTES } from "../../lib/seo/routes.generated";
import type { PageKey } from "../../lib/seo/rules";
import type { ReportNote } from "../../lib/seo/report";
import { EMPTY_SEO, type Author, type SeoData, type SeoIssue } from "../../lib/seo/types";
import { normaliseFrom, validateAuthors, validateSeo } from "../../lib/seo/validate";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { contentCommit, readSeoFiles } from "./load";
import { listRoutes } from "./routes";

type ParsedSeo = ReturnType<typeof parseSeoFiles>;

const COLLECTION_LABEL: Record<SeoIssue["target"]["collection"], string> = {
  "seo-pages": "SEO → Pages",
  "seo-redirects": "SEO → Redirects",
  "seo-settings": "SEO → Site settings",
  settings: "Settings",
  blog: "Blog posts",
};

/** Old addresses in the site's hand-written redirects (ignores comments and the generated blog block). Cloudflare uses the first match, so these win over SEO redirects. A rule with a splat (`*`) or placeholder (`:slug`) reserves everything starting with the text before it, returned with a trailing `*` (e.g. `/old/*`). Missing file → none. */
export function reservedRedirects(file: string): string[] {
  if (!existsSync(file)) return [];
  const out: string[] = [];
  for (const raw of readFileSync(file, "utf8").split("\n")) {
    const line = raw.trim();
    if (line.startsWith("# blog (generated)")) break;
    if (!line || line.startsWith("#")) continue;
    const from = line.split(/\s+/)[0];
    const wild = from.search(/[*:]/);
    out.push(wild === -1 ? normaliseFrom(from) : `${from.slice(0, wild)}*`);
  }
  return out;
}

export function buildSeoData(input: {
  parsed: ParsedSeo;
  blog: BlogData;
  manifest: ImageManifest;
  commit: string | null;
  /** The live page list; defaults to the generated ROUTES. */
  routes?: readonly string[];
  /** Old addresses already redirected by public/_redirects. */
  reserved?: readonly string[];
}): { seo: SeoData; issues: SeoIssue[] } {
  const ctx = {
    routes: input.routes ?? ROUTES,
    postSlugs: input.blog.posts.map((p) => p.slug),
    topicSlugs: input.blog.tags.map((t) => t.slug),
    retired: input.blog.redirects,
    reserved: input.reserved ?? [],
  };
  const { valid, issues } = validateSeo(input.parsed.content, ctx);
  issues.unshift(...input.parsed.issues);
  const images: SeoData["images"] = {};
  const resolve = (path: string | undefined, onMissing: () => void) => {
    if (!path) return;
    const img = lookupImage(input.manifest, path);
    if (img) images[path] = { url: absolute(img.src), width: img.width, height: img.height };
    else onMissing();
  };
  for (const [key, o] of Object.entries(valid.pages) as [PageKey, NonNullable<SeoData["pages"][PageKey]>][]) {
    resolve(o.shareImage, () => {
      issues.push({ severity: "warning", message: `The share image for ${key} wasn't found. Upload it again in the admin portal.`, target: { collection: "seo-pages", entry: key, field: "shareImage" } });
      delete o.shareImage;
      delete o.shareImageAlt;
      if (!Object.keys(o).length) delete valid.pages[key];
    });
  }
  resolve(valid.site.defaultShareImage, () => {
    issues.push({ severity: "warning", message: "The default share image wasn't found. Upload it again in the admin portal.", target: { collection: "seo-settings", entry: "site", field: "defaultShareImage" } });
    delete valid.site.defaultShareImage;
    delete valid.site.defaultShareImageAlt;
  });
  for (const a of valid.authors) {
    resolve(a.photo, () => {
      issues.push({ severity: "warning", message: `${a.name}'s photo wasn't found. Upload it again in Settings → Authors.`, target: { collection: "settings", entry: "authors", field: `${a.slug}.photo` } });
      delete a.photo;
      delete a.photoAlt;
    });
  }
  return {
    seo: { pages: valid.pages, redirects: valid.redirects.map(({ from, to }) => ({ from, to })), site: valid.site, authors: valid.authors, images, contentCommit: input.commit },
    issues,
  };
}

/** SEO issues as blog report problems (key "_seo"), so the existing notifier tells the owner. */
export function seoProblems(issues: SeoIssue[]): Problem[] {
  return issues.map((i) => ({
    level: "soft",
    seo: i.severity,
    field: [COLLECTION_LABEL[i.target.collection], i.target.entry, i.target.field].filter(Boolean).join(" → "),
    message: i.message,
  }));
}

// ---- Build wrappers (used by scripts/blog/prepare.ts). SEO must never fail the blog build:
// any unexpected error becomes one soft "_seo" problem and the site keeps its default SEO.

export type SeoRead = { parsed: ParsedSeo | null; authors: Author[]; error?: unknown; unreadable?: string[] };
/** `problems` = issues as blog problems + problems that aren't about one entry; `notes` = those same non-entry problems for the SEO report. */
export type SeoBuild = { seo: SeoData; issues: SeoIssue[]; problems: Problem[]; notes: ReportNote[] };

const CRASHED = "The SEO settings couldn't be processed, so the site's default titles, descriptions and redirects are used. The site owner needs to look at this.";
const crashed = (err: unknown): SeoBuild => ({
  seo: structuredClone(EMPTY_SEO),
  issues: [],
  notes: [{ severity: "error", message: CRASHED }],
  problems: [
    {
      level: "soft",
      seo: "error",
      field: "SEO",
      message: CRASHED,
      detail: err instanceof Error ? err.message : String(err),
    },
  ],
});

/** Step 1 (before the blog build, which needs the authors). No content dir → nothing to read. */
export function readSeoForBuild(contentDir: string | null): SeoRead {
  if (!contentDir) return { parsed: null, authors: [] };
  try {
    const { files, unreadable } = readSeoFiles(contentDir);
    const parsed = parseSeoFiles(files);
    return { parsed, authors: validateAuthors(parsed.content.authors).valid, unreadable };
  } catch (error) {
    return { parsed: null, authors: [], error };
  }
}

/** Step 2 (after the blog build): validate against the built blog. Never throws. `appDir` is the site's app/ folder, used to spot a stale page list. */
export function finishSeoForBuild(read: SeoRead, input: { contentDir: string | null; blog: BlogData; manifest: ImageManifest; appDir?: string; redirectsFile?: string }): SeoBuild {
  if (read.error !== undefined) return crashed(read.error);
  if (!read.parsed || !input.contentDir) return { seo: structuredClone(EMPTY_SEO), issues: [], problems: [], notes: [] };
  try {
    const extra: Problem[] = [];
    const notes: ReportNote[] = [];
    for (const f of read.unreadable ?? []) {
      const message = `${f} couldn't be read, so it was ignored. The site uses the default text for it.`;
      extra.push({ level: "soft", seo: "error", field: `SEO → ${f}`, message });
      notes.push({ severity: "error", message });
    }
    let routes: readonly string[] = ROUTES;
    if (input.appDir) {
      routes = listRoutes(input.appDir);
      if (routes.join("\n") !== [...ROUTES].sort().join("\n")) {
        extra.push({ level: "soft", seo: "warning", field: "SEO", message: "The site's page list is out of date. A developer needs to run `npm run seo:routes`." });
        notes.push({ severity: "warning", message: "For developers: the site's page list is out of date, so new pages may be checked wrongly. Run `npm run seo:routes` and commit the result." });
      }
    }
    const { seo, issues } = buildSeoData({ parsed: read.parsed, blog: input.blog, manifest: input.manifest, commit: contentCommit(input.contentDir), routes, reserved: reservedRedirects(input.redirectsFile ?? join(process.cwd(), "public/_redirects")) });
    return { seo, issues, problems: [...seoProblems(issues), ...extra], notes };
  } catch (err) {
    return crashed(err);
  }
}
