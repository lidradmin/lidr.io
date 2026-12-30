# SEO Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let non-technical editors manage lidr.io's SEO from the Decap admin portal (A), the Lidr Blog Claude connector (C) and a read-only SEO report (B), all sharing one rules module and one validator.

**Architecture:** SEO overrides live as YAML in the `lidradmin/lidr-blog` content repo. `scripts/blog/prepare.ts` reads them, validates them with the pure `lib/seo/validate.ts`, drops invalid entries (defaults stay), writes `.blog/seo.json`, and reports problems through the existing blog report (`_seo` key → existing GitHub-issue notifier). Pages read `.blog/seo.json` through `lib/seo/data.ts`; defaults stay in code. The connector imports the same validator; the report page is static, built from `.blog/seo-report.json`.

**Tech Stack:** Next.js 16 (`output: "export"`), TypeScript, Vitest, Playwright, Decap CMS 3.18, Cloudflare Pages, Cloudflare Workers (`workers/blog-mcp`), `yaml`, `esbuild`.

**Spec:** `docs/superpowers/specs/2026-12-30-seo-management-design.md` (rev 2).

**Corrections to the spec found while planning (apply them; they are intentional):**
1. The document-title suffix is `" | Lidr.io"` (layout `title.template: "%s | Lidr.io"`, not applied to Home). Share titles keep `" - Lidr.io"`.
2. Cross-redirect checks (chains, loops, duplicates) can't run in the Decap preview (it only sees one entry). The preview checks one row's format; cross-checks run in the build, the connector and the report.
3. `/download/` is a client component, so its overrides go through a new `app/download/layout.tsx`.
4. Most pages have no `og:image` today (a page's `openGraph` replaces the layout's). The site default share image, when set, is applied to every page; while unset, output is unchanged.
5. Redirect cap is 500 SEO redirects (each emits 2 lines; well under Cloudflare's 2,000).
6. Accepted after final review: the SEO report (`/admin/seo/`) doesn't show the result of lidr-blog's content check workflow; that result reaches the owner through the GitHub issue the check workflow opens on push.
7. Accepted after final review: the connector can't set the site's default share image (it needs an image upload). It is admin-portal only (SEO: Site settings).
8. Required outside this repo: lidr-blog's `.github/workflows/publish.yml` `paths` must include `"authors.yml"` and `"seo/**"` (alongside `posts/**`, `images/**`, `tags.yml`), or author and SEO changes never rebuild lidr.io. The SEO report's live status treats only these paths as site changes.

**Conventions (all tasks):**
- Repo: `/Users/conor.mullan/Documents/Lidr.io`. Work in a worktree on branch `feat/seo-management` (Task 0).
- Before AGENTS.md's rule: read `node_modules/next/dist/docs/` for any Next API you touch (metadata, robots, sitemap).
- Run `npm run test:unit` after every task; it must stay green. Commit after every task with a message ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Use explicit `git add <paths>`.
- Never push to `main` (it deploys lidr.io) without the owner's explicit OK.

---

## File map

| File | Status | Responsibility |
|---|---|---|
| `lib/seo/rules.ts` | new | Every SEO limit, pattern, page key/path/label, hideable pages, AI bots, title suffix |
| `lib/seo/types.ts` | new | `PageOverride`, `Redirect`, `SiteSettings`, `Author`, `SeoContent`, `SeoIssue`, `SeoData` |
| `lib/seo/parse.ts` | new | YAML files (path → text) → `SeoContent` + read issues. Pure. |
| `lib/seo/validate.ts` | new | `validateSeo`, `validateAuthors`, `pageFieldIssues`, `redirectRowIssues`, `parseVerification`, `profileOk`, `normaliseTarget`. Pure. |
| `lib/seo/routes.generated.ts` | new (generated, committed) | `ROUTES`: live static page paths |
| `scripts/seo/routes.ts` | new | `listRoutes(appDir)` + CLI that writes `routes.generated.ts` |
| `lib/seo/defaults.ts` | new | Each static page's current `Metadata`, moved verbatim; blog home title/description |
| `lib/seo/page-seo.ts` | new | `applyPageSeo(key, base, seo)` → `Metadata`. Pure. |
| `lib/seo/data.ts` | new | `getSeoData()` (reads `.blog/seo.json`), `pageMetadata(key)` |
| `lib/seo/browser.ts` | new | Entry bundled to `public/admin/seo-lib.js` for the editor preview |
| `lib/seo/report.ts` | new | `buildSeoReport(...)` → report JSON. Pure. |
| `scripts/seo/load.ts` | new | Reads SEO files from the content checkout; content commit |
| `scripts/seo/build.ts` | new | `buildSeoData(...)`: validate against built blog, resolve images |
| `scripts/seo/head-snapshot.ts` | new | Safety net: SEO-relevant output of `out/` → JSON; compare mode |
| `scripts/blog/prepare.ts` | modify | Wire SEO load/validate/write, bundle `seo-lib.js`, write report JSON |
| `scripts/blog/pipeline.ts` | modify | Authors, post share image, `noindex`; return image manifest |
| `scripts/blog/finalize.ts` | modify | SEO redirects into `_redirects`; write `build.json` |
| `scripts/blog/cms-config.ts` | modify | SEO collections, Authors, topic and post SEO fields |
| `scripts/blog/notify.ts` | modify | `_seo` is a setup key |
| `lib/blog/types.ts`, `lib/blog/validate.ts` | modify | Post/topic SEO fields |
| `app/*/page.tsx`, `app/download/layout.tsx`, `app/layout.tsx`, `app/robots.ts`, `app/sitemap.ts`, `app/blog/**` | modify | Read SEO data |
| `components/blog/PostArticle.tsx`, `components/blog/Post.module.css` | modify | Author byline |
| `public/admin/index.html`, `public/admin/preview.js` | modify | Load `seo-lib.js`; Google preview; SEO previews |
| `public/admin/seo/index.html`, `report.js`, `report.css` | new | SEO report page (Phase B) |
| `workers/blog-mcp/src/seo.ts`, `tools.ts`, `content.ts`, `tsconfig.json` | new/modify | Connector SEO tools (Phase C) |
| `tests/fixtures/blog/seo/**`, `tests/fixtures/blog/authors.yml` | new | Fixture SEO content |
| `tests/seo.spec.ts`, `tests/seo-report.spec.ts` | new | Playwright checks |

---

## Task 0: Worktree and baseline

**Files:** none changed in the repo except the baseline file.

- [ ] **Step 1: Create the worktree**

```bash
cd /Users/conor.mullan/Documents/Lidr.io
git fetch origin
git worktree add ../Lidr.io-seo -b feat/seo-management origin/main
cd ../Lidr.io-seo && npm ci
```

- [ ] **Step 2: Check the gates are green before changing anything**

Run: `npm run test:unit && npm run lint`
Expected: all pass. If not, stop and report.

- [ ] **Step 3: Get a copy of the live content (read-only)**

```bash
git clone --quiet https://github.com/lidradmin/lidr-blog.git /tmp/lidr-blog-live
```

Also read `/tmp/lidr-blog-live/.github/workflows/check.yml` and note how it runs the site's checks (which lidr.io ref and script). Task 13 depends on this.

---

## Task 1: Safety-net snapshot script (before any behaviour change)

**Files:**
- Create: `scripts/seo/head-snapshot.ts`
- Create: `scripts/seo/head-snapshot.test.ts`
- Modify: `package.json` (scripts)

- [ ] **Step 1: Write the failing test**

```ts
// scripts/seo/head-snapshot.test.ts
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { diffSnapshots, extractHead, snapshotOut } from "./head-snapshot";

describe("head snapshot", () => {
  test("extractHead keeps only SEO tags, in order", () => {
    const html = `<html><head><meta charSet="utf-8"/><link rel="stylesheet" href="/_next/a.css"/><title>Pricing | Lidr.io</title><meta name="description" content="D"/><meta property="og:title" content="T"/><link rel="canonical" href="https://lidr.io/pricing/"/><script src="/_next/x.js"></script><script type="application/ld+json">{"a":1}</script></head><body></body></html>`;
    expect(extractHead(html)).toEqual([
      "<title>Pricing | Lidr.io</title>",
      '<meta name="description" content="D"/>',
      '<meta property="og:title" content="T"/>',
      '<link rel="canonical" href="https://lidr.io/pricing/"/>',
      '<script type="application/ld+json">{"a":1}</script>',
    ]);
  });

  test("snapshotOut covers html, robots, sitemap (no lastmod), redirects, rss", () => {
    const out = mkdtempSync(join(tmpdir(), "snap-"));
    mkdirSync(join(out, "pricing"));
    writeFileSync(join(out, "pricing", "index.html"), "<head><title>P</title></head>");
    writeFileSync(join(out, "robots.txt"), "User-Agent: *");
    writeFileSync(join(out, "sitemap.xml"), "<url><loc>https://lidr.io/</loc><lastmod>2026-12-30T10:00:00.000Z</lastmod></url>");
    writeFileSync(join(out, "_redirects"), "/a /b 301");
    const snap = snapshotOut(out);
    expect(snap["pricing/index.html"]).toEqual(["<title>P</title>"]);
    expect(snap["robots.txt"]).toEqual(["User-Agent: *"]);
    expect(snap["sitemap.xml"]).toEqual(["<url><loc>https://lidr.io/</loc></url>"]);
    expect(snap["_redirects"]).toEqual(["/a /b 301"]);
  });

  test("diffSnapshots lists added, removed and changed files", () => {
    expect(diffSnapshots({ a: ["x"], b: ["y"] }, { a: ["x"], b: ["z"], c: ["n"] })).toEqual([
      "changed: b\n  - y\n  + z",
      "added: c",
    ]);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run scripts/seo/head-snapshot.test.ts`
Expected: FAIL, cannot find module `./head-snapshot`.

- [ ] **Step 3: Implement**

```ts
// scripts/seo/head-snapshot.ts
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Safety net for SEO changes: the SEO-relevant parts of a built site, so a
 * refactor can prove it changed nothing. Usage:
 *   tsx scripts/seo/head-snapshot.ts write <out> <file.json>
 *   tsx scripts/seo/head-snapshot.ts compare <out> <file.json>
 */
export type Snapshot = Record<string, string[]>;

const SEO_TAG = /<title>[\s\S]*?<\/title>|<meta\s+(?:name|property)="[^"]*"[^>]*\/?>|<link\s+rel="(?:canonical|alternate)"[^>]*\/?>|<script type="application\/ld\+json">[\s\S]*?<\/script>/g;

export function extractHead(html: string): string[] {
  const head = /<head>([\s\S]*?)<\/head>/.exec(html)?.[1] ?? "";
  return head.match(SEO_TAG) ?? [];
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "_next" && e.name !== "images") walk(p, out);
    } else if (e.name.endsWith(".html")) out.push(p);
  }
  return out;
}

const lines = (s: string) => s.split("\n").map((l) => l.trimEnd()).filter(Boolean);

export function snapshotOut(outDir: string): Snapshot {
  const snap: Snapshot = {};
  for (const f of walk(outDir).sort()) snap[relative(outDir, f)] = extractHead(readFileSync(f, "utf8"));
  const text = (name: string, fix: (s: string) => string = (s) => s) => {
    const p = join(outDir, name);
    if (existsSync(p)) snap[name] = lines(fix(readFileSync(p, "utf8")));
  };
  text("robots.txt");
  text("sitemap.xml", (s) => s.replace(/<lastmod>[^<]*<\/lastmod>/g, ""));
  text("_redirects");
  text("blog/rss.xml");
  return snap;
}

export function diffSnapshots(before: Snapshot, after: Snapshot): string[] {
  const out: string[] = [];
  for (const k of Object.keys(before).sort()) {
    if (!(k in after)) out.push(`removed: ${k}`);
    else if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) {
      const gone = before[k].filter((l) => !after[k].includes(l)).map((l) => `  - ${l}`);
      const added = after[k].filter((l) => !before[k].includes(l)).map((l) => `  + ${l}`);
      out.push([`changed: ${k}`, ...gone, ...added].join("\n"));
    }
  }
  for (const k of Object.keys(after).sort()) if (!(k in before)) out.push(`added: ${k}`);
  return out;
}

if (process.argv[1]?.endsWith("head-snapshot.ts")) {
  const [mode, outDir, file] = process.argv.slice(2);
  if (!mode || !outDir || !file) throw new Error("usage: head-snapshot.ts write|compare <out> <file.json>");
  const snap = snapshotOut(outDir);
  if (mode === "write") {
    writeFileSync(file, JSON.stringify(snap, null, 2));
    console.log(`seo: wrote ${Object.keys(snap).length} entries to ${file}`);
  } else {
    const diff = diffSnapshots(JSON.parse(readFileSync(file, "utf8")) as Snapshot, snap);
    for (const d of diff) console.log(d);
    console.log(diff.length ? `seo: ${diff.length} difference(s)` : "seo: no differences");
    process.exitCode = diff.length ? 1 : 0;
  }
}
```

- [ ] **Step 4: Run the test**

Run: `npx vitest run scripts/seo/head-snapshot.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Record the baseline against live content**

```bash
BLOG_CONTENT_DIR=/tmp/lidr-blog-live npm run build
npx tsx scripts/seo/head-snapshot.ts write out /tmp/seo-baseline.json
```

Expected: `seo: wrote N entries`. Keep `/tmp/seo-baseline.json` (not committed; it reflects live content). Do the same with fixtures for later tests:

```bash
npm run build:fixtures && npx tsx scripts/seo/head-snapshot.ts write out /tmp/seo-baseline-fixtures.json
```

- [ ] **Step 6: Add npm scripts and commit**

In `package.json` `scripts` add:

```json
"seo:snapshot": "tsx scripts/seo/head-snapshot.ts",
"seo:routes": "tsx scripts/seo/routes.ts"
```

```bash
git add scripts/seo/head-snapshot.ts scripts/seo/head-snapshot.test.ts package.json
git commit -m "test(seo): head snapshot safety net"
```

---

## Task 2: Rules and types

**Files:**
- Create: `lib/seo/rules.ts`, `lib/seo/types.ts`, `lib/seo/rules.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// lib/seo/rules.test.ts
import { describe, expect, test } from "vitest";
import { HIDEABLE_PAGES, PAGE_KEYS, PAGE_PATHS, displayedTitle } from "./rules";

describe("seo rules", () => {
  test("every page key has a path; home is /", () => {
    for (const k of PAGE_KEYS) expect(PAGE_PATHS[k]).toMatch(/^\/(?:[a-z-]+\/)?$/);
    expect(PAGE_PATHS.home).toBe("/");
  });
  test("key pages can't be hidden", () => {
    for (const k of ["home", "about", "features", "pricing", "contact", "blog"] as const) expect(HIDEABLE_PAGES).not.toContain(k);
  });
  test("displayed title adds the site suffix except on Home", () => {
    expect(displayedTitle("Pricing", false)).toBe("Pricing | Lidr.io");
    expect(displayedTitle("Lidr.io site photos", true)).toBe("Lidr.io site photos");
  });
});
```

- [ ] **Step 2: Run, expect FAIL** (`npx vitest run lib/seo/rules.test.ts`: module not found)

- [ ] **Step 3: Implement**

```ts
// lib/seo/rules.ts
import { RULES } from "../blog/rules";

/** Single source of truth for SEO limits. Used by the build, the editor config, the editor preview, the connector and the report. */
export const PAGE_KEYS = ["home", "about", "features", "pricing", "contact", "download", "blog", "privacy", "gdpr", "terms", "fair-use", "complaints", "delete-account"] as const;
export type PageKey = (typeof PAGE_KEYS)[number];

export const PAGE_PATHS: Record<PageKey, string> = {
  home: "/",
  about: "/about/",
  features: "/features/",
  pricing: "/pricing/",
  contact: "/contact-us/",
  download: "/download/",
  blog: "/blog/",
  privacy: "/privacy-policy/",
  gdpr: "/gdpr-policy/",
  terms: "/terms-of-service/",
  "fair-use": "/fair-use-policy/",
  complaints: "/complaints-policy/",
  "delete-account": "/delete-account/",
};

export const PAGE_LABELS: Record<PageKey, string> = {
  home: "Home",
  about: "About",
  features: "Features",
  pricing: "Pricing",
  contact: "Contact us",
  download: "Download",
  blog: "Blog home",
  privacy: "Privacy policy",
  gdpr: "GDPR policy",
  terms: "Terms of service",
  "fair-use": "Fair use policy",
  complaints: "Complaints policy",
  "delete-account": "Delete account",
};

export const HIDEABLE_PAGES: readonly PageKey[] = ["download", "privacy", "gdpr", "terms", "fair-use", "complaints", "delete-account"];

/** Matches `title.template` in app/layout.tsx. Not applied to Home (same segment as the layout). */
export const TITLE_SUFFIX = " | Lidr.io";
/** Suffix used in og:title on the static pages today. */
export const SHARE_TITLE_SUFFIX = " - Lidr.io";

export const AI_BOTS = ["GPTBot", "ChatGPT-User", "OAI-SearchBot", "ClaudeBot", "Claude-User", "anthropic-ai", "PerplexityBot", "CCBot", "Google-Extended"] as const;

export const PROFILE_HOSTS = {
  linkedin: ["linkedin.com", "www.linkedin.com"],
  x: ["x.com", "www.x.com", "twitter.com", "www.twitter.com"],
  facebook: ["facebook.com", "www.facebook.com"],
  instagram: ["instagram.com", "www.instagram.com"],
} as const;
export type ProfileKey = keyof typeof PROFILE_HOSTS;

export const SEO_RULES = {
  title: { min: 15, max: 60 },
  description: { min: 50, max: 160 },
  altMax: 200,
  nameMax: 80,
  roleMax: 80,
  bioMax: 300,
  noteMax: 200,
  maxRedirects: 500,
  seoImagePrefix: "/images/blog/seo/",
  authorImagePrefix: "/images/blog/authors/",
  imagePath: /^\/images\/blog\/[a-z0-9-]+\/[^/\s]+\.(?:jpe?g|png|webp)$/i,
  redirectFrom: /^\/(?:[a-z0-9-]+\/)+$/,
  redirectToPath: /^\/(?:[a-z0-9-]+\/)*$/,
  protectedPrefixes: ["/admin/", "/images/", "/blog/tag/", "/blog/page/"],
  verification: { google: /^[A-Za-z0-9_-]{20,100}$/, bing: /^[A-Fa-f0-9]{32}$/ },
  /** Posts dated on or after this should name an author (soft problem otherwise). */
  authorExpectedFrom: "2027-01-01",
  slugPattern: RULES.slugPattern,
} as const;

export const displayedTitle = (title: string, isHome: boolean) => (isHome ? title : `${title}${TITLE_SUFFIX}`);
export const charCount = (s: string) => [...s].length;
```

```ts
// lib/seo/types.ts
import type { PageKey, ProfileKey } from "./rules";

export type PageOverride = { title?: string; description?: string; shareImage?: string; shareImageAlt?: string; noindex?: boolean };
export type Redirect = { id: string; from: string; to: string; note?: string };
export type SiteSettings = {
  defaultShareImage?: string;
  defaultShareImageAlt?: string;
  profiles?: Partial<Record<ProfileKey, string>>;
  verification?: { google?: string; bing?: string };
  aiCrawlers?: "allow" | "block";
};
export type Author = { slug: string; name: string; role?: string; bio?: string; photo?: string; photoAlt?: string; linkedin?: string };
export type SeoContent = { pages: Partial<Record<PageKey, PageOverride>>; redirects: Redirect[]; site: SiteSettings; authors: Author[] };

export type SeoCollection = "seo-pages" | "seo-redirects" | "seo-settings" | "settings" | "blog";
export type SeoIssue = { severity: "error" | "warning"; message: string; target: { collection: SeoCollection; entry?: string; field?: string } };

export type ResolvedImage = { url: string; width: number; height: number };
/** What the build writes to .blog/seo.json (valid entries only). */
export type SeoData = {
  pages: Partial<Record<PageKey, PageOverride>>;
  redirects: { from: string; to: string }[];
  site: SiteSettings;
  authors: Author[];
  images: Record<string, ResolvedImage>;
  contentCommit: string | null;
};

export const EMPTY_SEO_CONTENT: SeoContent = { pages: {}, redirects: [], site: {}, authors: [] };
export const EMPTY_SEO: SeoData = { pages: {}, redirects: [], site: {}, authors: [], images: {}, contentCommit: null };
```

- [ ] **Step 4: Run, expect PASS** (`npx vitest run lib/seo/rules.test.ts`)

- [ ] **Step 5: Commit**

```bash
git add lib/seo/rules.ts lib/seo/types.ts lib/seo/rules.test.ts
git commit -m "feat(seo): rules and types"
```

---

## Task 3: Parse SEO files

**Files:**
- Create: `lib/seo/parse.ts`, `lib/seo/parse.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// lib/seo/parse.test.ts
import { describe, expect, test } from "vitest";
import { parseSeoFiles } from "./parse";

describe("parseSeoFiles", () => {
  test("reads pages, redirects, site and authors", () => {
    const { content, issues } = parseSeoFiles({
      "seo/pages/pricing.yml": "title: Pricing for site teams\ndescription: Plans for every team.\nnoindex: false\n",
      "seo/redirects/old-features.yml": "from: /old-features/\nto: /features/\nnote: renamed\n",
      "seo/site.yml": "aiCrawlers: block\nprofiles:\n  linkedin: https://www.linkedin.com/company/lidr-io\nverification:\n  google: abc\n",
      "authors.yml": "authors:\n  - slug: eoin\n    name: Eoin Smith\n    role: Site manager\n",
    });
    expect(issues).toEqual([]);
    expect(content.pages.pricing).toEqual({ title: "Pricing for site teams", description: "Plans for every team." });
    expect(content.redirects).toEqual([{ id: "old-features", from: "/old-features/", to: "/features/", note: "renamed" }]);
    expect(content.site).toEqual({ aiCrawlers: "block", profiles: { linkedin: "https://www.linkedin.com/company/lidr-io" }, verification: { google: "abc" } });
    expect(content.authors).toEqual([{ slug: "eoin", name: "Eoin Smith", role: "Site manager" }]);
  });

  test("unreadable YAML is reported and skipped; unknown page files are warned", () => {
    const { content, issues } = parseSeoFiles({ "seo/pages/home.yml": "title: [oops", "seo/pages/careers.yml": "title: X" });
    expect(content.pages).toEqual({});
    expect(issues.map((i) => [i.severity, i.target.entry])).toEqual([
      ["warning", "careers"],
      ["error", "home"],
    ]);
  });

  test("empty files are fine", () => {
    expect(parseSeoFiles({ "seo/site.yml": "" }).issues).toEqual([]);
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**

```ts
// lib/seo/parse.ts
import { parse as parseYaml } from "yaml";
import { PAGE_KEYS, PROFILE_HOSTS, type PageKey, type ProfileKey } from "./rules";
import type { Author, PageOverride, SeoContent, SeoIssue, SiteSettings } from "./types";

const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
const opt = (v: unknown) => text(v) || undefined;
const map = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Drops undefined values so stored data and test expectations stay clean. */
export function compact<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && !(typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length === 0))) as T;
}

function readYaml(path: string, raw: string, target: SeoIssue["target"], issues: SeoIssue[]): Record<string, unknown> | null {
  try {
    const d: unknown = parseYaml(raw, { uniqueKeys: true });
    if (d === null || d === undefined) return {};
    if (typeof d !== "object" || Array.isArray(d)) throw new Error("not a map");
    return d as Record<string, unknown>;
  } catch {
    issues.push({ severity: "error", message: `${path} can't be read, so it was ignored. Open it in the admin portal and save it again.`, target });
    return null;
  }
}

/** Content files (repo-relative path → text) → SEO content. Unknown paths are ignored. */
export function parseSeoFiles(files: Record<string, string>): { content: SeoContent; issues: SeoIssue[] } {
  const issues: SeoIssue[] = [];
  const content: SeoContent = { pages: {}, redirects: [], site: {}, authors: [] };
  for (const path of Object.keys(files).sort()) {
    const raw = files[path];
    let m: RegExpExecArray | null;
    if ((m = /^seo\/pages\/([^/]+)\.ya?ml$/.exec(path))) {
      const key = m[1];
      if (!(PAGE_KEYS as readonly string[]).includes(key)) {
        issues.push({ severity: "warning", message: `${path} isn't for a page the site knows, so it was ignored.`, target: { collection: "seo-pages", entry: key } });
        continue;
      }
      const d = readYaml(path, raw, { collection: "seo-pages", entry: key }, issues);
      if (!d) continue;
      const o: PageOverride = compact({
        title: opt(d.title),
        description: opt(d.description),
        shareImage: opt(d.shareImage),
        shareImageAlt: opt(d.shareImageAlt),
        noindex: d.noindex === true ? true : undefined,
      });
      if (Object.keys(o).length) content.pages[key as PageKey] = o;
    } else if ((m = /^seo\/redirects\/([^/]+)\.ya?ml$/.exec(path))) {
      const d = readYaml(path, raw, { collection: "seo-redirects", entry: m[1] }, issues);
      if (!d) continue;
      content.redirects.push(compact({ id: m[1], from: text(d.from), to: text(d.to), note: opt(d.note) }));
    } else if (path === "seo/site.yml") {
      const d = readYaml(path, raw, { collection: "seo-settings", entry: "site" }, issues);
      if (!d) continue;
      const profiles = map(d.profiles);
      const verification = map(d.verification);
      const ai = text(d.aiCrawlers);
      const site: SiteSettings = compact({
        defaultShareImage: opt(d.defaultShareImage),
        defaultShareImageAlt: opt(d.defaultShareImageAlt),
        profiles: compact(Object.fromEntries((Object.keys(PROFILE_HOSTS) as ProfileKey[]).map((k) => [k, opt(profiles[k])]))),
        verification: compact({ google: opt(verification.google), bing: opt(verification.bing) }),
        aiCrawlers: ai === "allow" || ai === "block" ? ai : ai ? (ai as "allow") : undefined,
      });
      content.site = site;
    } else if (path === "authors.yml") {
      const d = readYaml(path, raw, { collection: "settings", entry: "authors" }, issues);
      if (!d) continue;
      const list = d.authors;
      if (list !== undefined && !Array.isArray(list)) {
        issues.push({ severity: "error", message: "The author list is in the wrong format, so no authors are available. Open Settings → Authors and save it again.", target: { collection: "settings", entry: "authors" } });
        continue;
      }
      for (const a of (list ?? []) as unknown[]) {
        const e = map(a);
        content.authors.push(compact<Author>({ slug: text(e.slug), name: text(e.name), role: opt(e.role), bio: opt(e.bio), photo: opt(e.photo), photoAlt: opt(e.photoAlt), linkedin: opt(e.linkedin) }));
      }
    }
  }
  return { content, issues };
}
```

Note: an invalid `aiCrawlers` value is passed through as-is so `validateSeo` reports it (the cast only satisfies the type).

- [ ] **Step 4: Run, expect PASS** (`npx vitest run lib/seo/parse.test.ts`)

- [ ] **Step 5: Commit**

```bash
git add lib/seo/parse.ts lib/seo/parse.test.ts
git commit -m "feat(seo): parse SEO content files"
```

---

## Task 4: Validator

**Files:**
- Create: `lib/seo/validate.ts`, `lib/seo/validate.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// lib/seo/validate.test.ts
import { describe, expect, test } from "vitest";
import { normaliseTarget, parseVerification, profileOk, validateAuthors, validateSeo, type SeoContext } from "./validate";
import { EMPTY_SEO_CONTENT, type SeoContent } from "./types";

const ctx: SeoContext = {
  routes: ["/", "/about/", "/features/", "/pricing/", "/blog/"],
  postSlugs: ["snagging-photos"],
  topicSlugs: ["site-photos"],
  retired: [{ from: "/blog/old-post/", to: "/blog/snagging-photos/" }],
};
const run = (c: Partial<SeoContent>) => validateSeo({ ...EMPTY_SEO_CONTENT, ...c }, ctx);
const r = (id: string, from: string, to: string) => ({ id, from, to });

describe("pages", () => {
  test("keeps valid overrides", () => {
    const { valid, issues } = run({ pages: { pricing: { title: "Pricing for site teams", description: "Simple plans for construction teams of every size, with a free trial." } } });
    expect(issues).toEqual([]);
    expect(valid.pages.pricing?.title).toBe("Pricing for site teams");
  });
  test("counts the displayed title including the suffix", () => {
    const title = "x".repeat(51); // 51 + " | Lidr.io" (10) = 61
    const { valid, issues } = run({ pages: { pricing: { title } } });
    expect(valid.pages.pricing?.title).toBeUndefined();
    expect(issues[0]).toMatchObject({ severity: "error", target: { collection: "seo-pages", entry: "pricing", field: "title" } });
    expect(issues[0].message).toContain("61 characters");
  });
  test("Home has no suffix", () => {
    expect(run({ pages: { home: { title: "x".repeat(60) } } }).issues).toEqual([]);
  });
  test("key pages can't be hidden; legal pages can", () => {
    const { valid, issues } = run({ pages: { pricing: { noindex: true }, terms: { noindex: true } } });
    expect(valid.pages.pricing?.noindex).toBeUndefined();
    expect(valid.pages.terms?.noindex).toBe(true);
    expect(issues).toHaveLength(1);
  });
  test("share image needs alt text", () => {
    const { valid, issues } = run({ pages: { about: { shareImage: "/images/blog/seo/team.jpg" } } });
    expect(valid.pages.about?.shareImage).toBeUndefined();
    expect(issues[0].target.field).toBe("shareImageAlt");
  });
});

describe("redirects", () => {
  test("keeps a valid redirect and normalises full lidr.io URLs", () => {
    const { valid, issues } = run({ redirects: [r("a", "/old-features/", "https://lidr.io/features")] });
    expect(issues).toEqual([]);
    expect(valid.redirects).toEqual([{ id: "a", from: "/old-features/", to: "/features/" }]);
  });
  test.each([
    ["/", "/features/", "from"],
    ["/admin/x/", "/features/", "from"],
    ["/blog/tag/x/", "/features/", "from"],
    ["/Old/", "/features/", "from"],
    ["/old/", "https://example.com/", "to"],
    ["/old/", "/old/", "to"],
  ])("rejects %s → %s", (from, to, field) => {
    const { valid, issues } = run({ redirects: [r("a", from, to)] });
    expect(valid.redirects).toEqual([]);
    expect(issues[0]).toMatchObject({ severity: "error", target: { field } });
  });
  test("rejects a live page, a live post, a topic page and a retired post as the old address", () => {
    const { valid, issues } = run({ redirects: [r("a", "/pricing/", "/features/"), r("b", "/blog/snagging-photos/", "/features/"), r("c", "/blog/old-post/", "/features/")] });
    expect(valid.redirects).toEqual([]);
    expect(issues).toHaveLength(3);
  });
  test("duplicates keep the first by id", () => {
    const { valid, issues } = run({ redirects: [r("b", "/x/", "/about/"), r("a", "/x/", "/features/")] });
    expect(valid.redirects.map((x) => x.id)).toEqual(["a"]);
    expect(issues[0].target.entry).toBe("b");
  });
  test("chains are rejected with the direct target suggested", () => {
    const { valid, issues } = run({ redirects: [r("a", "/one/", "/two/"), r("b", "/two/", "/features/")] });
    expect(valid.redirects.map((x) => x.id)).toEqual(["b"]);
    expect(issues[0].message).toContain("Point this redirect straight to /features/");
  });
  test("chains through a retired post are rejected too", () => {
    const { issues } = run({ redirects: [r("a", "/one/", "/blog/old-post/")] });
    expect(issues[0].message).toContain("/blog/snagging-photos/");
  });
  test("loops are rejected", () => {
    const { valid, issues } = run({ redirects: [r("a", "/one/", "/two/"), r("b", "/two/", "/one/")] });
    expect(valid.redirects).toEqual([]);
    expect(issues.every((i) => i.message.includes("loop"))).toBe(true);
  });
  test("a target that isn't a page is a warning and the redirect is kept", () => {
    const { valid, issues } = run({ redirects: [r("a", "/one/", "/nowhere/")] });
    expect(valid.redirects).toHaveLength(1);
    expect(issues[0].severity).toBe("warning");
  });
});

describe("site", () => {
  test("verification accepts a code or a full meta tag", () => {
    expect(parseVerification("google", '<meta name="google-site-verification" content="abcdefghijklmnopqrstuvwxyz12" />')).toBe("abcdefghijklmnopqrstuvwxyz12");
    expect(parseVerification("bing", "0123456789ABCDEF0123456789ABCDEF")).toBe("0123456789ABCDEF0123456789ABCDEF");
    expect(parseVerification("bing", "nope")).toBeNull();
  });
  test("profiles must be https on the right site", () => {
    expect(profileOk("linkedin", "https://www.linkedin.com/company/lidr-io")).toBe(true);
    expect(profileOk("linkedin", "https://evil.com/linkedin.com")).toBe(false);
    expect(profileOk("x", "http://x.com/lidr")).toBe(false);
  });
  test("invalid site fields are dropped", () => {
    const { valid, issues } = run({ site: { aiCrawlers: "maybe" as "allow", verification: { google: "bad" }, profiles: { facebook: "https://facebook.com/lidr.io" } } });
    expect(valid.site).toEqual({ profiles: { facebook: "https://facebook.com/lidr.io" } });
    expect(issues).toHaveLength(2);
  });
  test("normaliseTarget", () => {
    expect(normaliseTarget("/features")).toBe("/features/");
    expect(normaliseTarget("https://www.lidr.io/")).toBe("/");
    expect(normaliseTarget("/a?b")).toBeNull();
  });
});

describe("authors", () => {
  test("drops invalid and duplicate authors; photo needs alt", () => {
    const { valid, issues } = validateAuthors([
      { slug: "eoin", name: "Eoin", photo: "/images/blog/authors/eoin.jpg" },
      { slug: "eoin", name: "Eoin again" },
      { slug: "Bad Slug", name: "X" },
      { slug: "ann", name: "" },
    ]);
    expect(valid).toEqual([{ slug: "eoin", name: "Eoin" }]);
    expect(issues).toHaveLength(4);
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**

```ts
// lib/seo/validate.ts
import { HIDEABLE_PAGES, PAGE_LABELS, PROFILE_HOSTS, SEO_RULES, TITLE_SUFFIX, charCount, displayedTitle, type PageKey, type ProfileKey } from "./rules";
import type { Author, PageOverride, Redirect, SeoContent, SeoIssue, SiteSettings } from "./types";

/** Facts about the built site the validator checks against. */
export type SeoContext = {
  routes: readonly string[];
  postSlugs: readonly string[];
  topicSlugs: readonly string[];
  /** Redirects created by retired blog posts (`redirectTo`). */
  retired: readonly { from: string; to: string }[];
};

type FieldIssue<F> = { field: F; message: string };

/** Single-page checks; also used by the editor preview. */
export function pageFieldIssues(key: PageKey, o: PageOverride): FieldIssue<keyof PageOverride>[] {
  const out: FieldIssue<keyof PageOverride>[] = [];
  const label = PAGE_LABELS[key];
  const { title: t, description: d } = SEO_RULES;
  if (o.title !== undefined) {
    const n = charCount(displayedTitle(o.title, key === "home"));
    if (n < t.min || n > t.max) {
      const how = key === "home" ? "" : ` including "${TITLE_SUFFIX.trim()}"`;
      out.push({ field: "title", message: `The Google title for ${label} is ${n} characters as Google shows it${how}. It must be ${t.min}–${t.max}, so the current title is used instead.` });
    }
  }
  if (o.description !== undefined) {
    const n = charCount(o.description);
    if (n < d.min || n > d.max) out.push({ field: "description", message: `The Google description for ${label} is ${n} characters. It must be ${d.min}–${d.max}, so the current description is used instead.` });
  }
  if (o.shareImage !== undefined) {
    if (!SEO_RULES.imagePath.test(o.shareImage)) out.push({ field: "shareImage", message: `The share image for ${label} isn't an uploaded photo, so the default is used.` });
    else if (!o.shareImageAlt) out.push({ field: "shareImageAlt", message: `The share image for ${label} has no description (alt text), so the default image is used. Describe what the photo shows.` });
  }
  if (o.noindex && !HIDEABLE_PAGES.includes(key)) out.push({ field: "noindex", message: `${label} can't be hidden from Google. The setting was ignored.` });
  return out;
}

export function parseVerification(kind: "google" | "bing", raw: string): string | null {
  const m = /content\s*=\s*["']([^"']+)["']/i.exec(raw);
  const code = (m ? m[1] : raw).trim();
  return SEO_RULES.verification[kind].test(code) ? code : null;
}

export function profileOk(kind: ProfileKey, url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && (PROFILE_HOSTS[kind] as readonly string[]).includes(u.hostname);
  } catch {
    return false;
  }
}

/** A redirect target as a lidr.io path with a trailing slash, or null. */
export function normaliseTarget(to: string): string | null {
  let p = to.trim();
  const abs = /^https:\/\/(?:www\.)?lidr\.io(\/.*)?$/.exec(p);
  if (abs) p = abs[1] ?? "/";
  if (p.startsWith("/") && !p.endsWith("/")) p = `${p}/`;
  return SEO_RULES.redirectToPath.test(p) ? p : null;
}

/** Format-only checks of one redirect; also used by the editor preview. */
export function redirectRowIssues(from: string, to: string): FieldIssue<"from" | "to">[] {
  if (!SEO_RULES.redirectFrom.test(from)) return [{ field: "from", message: "The old address must be a lidr.io path in lowercase, like /old-page/." }];
  if (SEO_RULES.protectedPrefixes.some((p) => from.startsWith(p))) return [{ field: "from", message: `${from} is a system address and can't be redirected.` }];
  const target = normaliseTarget(to);
  if (!target) return [{ field: "to", message: "The new address must be a lidr.io path like /features/ or https://lidr.io/features/." }];
  if (target === from) return [{ field: "to", message: "A redirect can't point to itself." }];
  return [];
}

export function validateAuthors(authors: Author[]): { valid: Author[]; issues: SeoIssue[] } {
  const issues: SeoIssue[] = [];
  const valid: Author[] = [];
  const seen = new Set<string>();
  const target = (field?: string): SeoIssue["target"] => ({ collection: "settings", entry: "authors", ...(field ? { field } : {}) });
  for (const a of authors) {
    const who = a.name || a.slug || "An author";
    if (!SEO_RULES.slugPattern.test(a.slug)) {
      issues.push({ severity: "error", message: `${who}: the web-address part must be lowercase words joined by hyphens. This author was ignored.`, target: target("slug") });
      continue;
    }
    if (!a.name || charCount(a.name) > SEO_RULES.nameMax) {
      issues.push({ severity: "error", message: `Author "${a.slug}" needs a name of up to ${SEO_RULES.nameMax} characters. This author was ignored.`, target: target(`${a.slug}.name`) });
      continue;
    }
    if (seen.has(a.slug)) {
      issues.push({ severity: "error", message: `Author "${a.slug}" appears twice. The first one is used.`, target: target(`${a.slug}.slug`) });
      continue;
    }
    seen.add(a.slug);
    const out: Author = { slug: a.slug, name: a.name };
    if (a.role) {
      if (charCount(a.role) <= SEO_RULES.roleMax) out.role = a.role;
      else issues.push({ severity: "warning", message: `${a.name}'s role is over ${SEO_RULES.roleMax} characters, so it isn't shown.`, target: target(`${a.slug}.role`) });
    }
    if (a.bio) {
      if (charCount(a.bio) <= SEO_RULES.bioMax) out.bio = a.bio;
      else issues.push({ severity: "warning", message: `${a.name}'s bio is over ${SEO_RULES.bioMax} characters, so it isn't shown.`, target: target(`${a.slug}.bio`) });
    }
    if (a.photo) {
      if (!a.photo.startsWith(SEO_RULES.authorImagePrefix) || !SEO_RULES.imagePath.test(a.photo)) issues.push({ severity: "warning", message: `${a.name}'s photo isn't an uploaded photo, so it isn't shown.`, target: target(`${a.slug}.photo`) });
      else if (!a.photoAlt) issues.push({ severity: "warning", message: `${a.name}'s photo has no description (alt text), so it isn't shown.`, target: target(`${a.slug}.photoAlt`) });
      else {
        out.photo = a.photo;
        out.photoAlt = a.photoAlt;
      }
    }
    if (a.linkedin) {
      if (profileOk("linkedin", a.linkedin)) out.linkedin = a.linkedin;
      else issues.push({ severity: "warning", message: `${a.name}'s LinkedIn link must be an https://www.linkedin.com/ address, so it isn't shown.`, target: target(`${a.slug}.linkedin`) });
    }
    valid.push(out);
  }
  return { valid, issues };
}

function validateSite(site: SiteSettings, issues: SeoIssue[]): SiteSettings {
  const out: SiteSettings = {};
  const err = (field: string, message: string) => issues.push({ severity: "error", message, target: { collection: "seo-settings", entry: "site", field } });
  if (site.defaultShareImage) {
    if (!site.defaultShareImage.startsWith(SEO_RULES.seoImagePrefix) || !SEO_RULES.imagePath.test(site.defaultShareImage)) err("defaultShareImage", "The default share image isn't an uploaded photo, so it isn't used.");
    else if (!site.defaultShareImageAlt) err("defaultShareImageAlt", "The default share image has no description (alt text), so it isn't used.");
    else {
      out.defaultShareImage = site.defaultShareImage;
      out.defaultShareImageAlt = site.defaultShareImageAlt;
    }
  }
  const profiles: NonNullable<SiteSettings["profiles"]> = {};
  for (const [k, url] of Object.entries(site.profiles ?? {}) as [ProfileKey, string][]) {
    if (profileOk(k, url)) profiles[k] = url;
    else err(`profiles.${k}`, `The ${k} profile must be an https:// link on ${PROFILE_HOSTS[k][0]}, so it isn't used.`);
  }
  if (Object.keys(profiles).length) out.profiles = profiles;
  const verification: NonNullable<SiteSettings["verification"]> = {};
  for (const k of ["google", "bing"] as const) {
    const raw = site.verification?.[k];
    if (!raw) continue;
    const code = parseVerification(k, raw);
    if (code) verification[k] = code;
    else err(`verification.${k}`, `The ${k === "google" ? "Google Search Console" : "Bing"} code isn't in the right format, so it isn't used. Paste the code from your ${k === "google" ? "Google" : "Bing"} account.`);
  }
  if (Object.keys(verification).length) out.verification = verification;
  if (site.aiCrawlers !== undefined) {
    if (site.aiCrawlers === "allow" || site.aiCrawlers === "block") out.aiCrawlers = site.aiCrawlers;
    else err("aiCrawlers", "The AI assistants setting must be allow or block, so it was ignored.");
  }
  return out;
}

function validateRedirects(rows: Redirect[], ctx: SeoContext, issues: SeoIssue[]): Redirect[] {
  const live = new Set([...ctx.routes, ...ctx.postSlugs.map((s) => `/blog/${s}/`), ...ctx.topicSlugs.map((t) => `/blog/tag/${t}/`)]);
  const retired = new Map(ctx.retired.map((r) => [r.from, r.to] as const));
  const kept: Redirect[] = [];
  const seen = new Set<string>();
  const say = (r: Redirect, severity: SeoIssue["severity"], field: string, message: string) =>
    issues.push({ severity, message: `Redirect "${r.from}" → "${r.to}": ${message}`, target: { collection: "seo-redirects", entry: r.id, field } });
  for (const r of [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const fmt = redirectRowIssues(r.from, r.to);
    if (fmt.length) {
      say(r, "error", fmt[0].field, `${fmt[0].message} It was ignored.`);
      continue;
    }
    if (live.has(r.from)) {
      say(r, "error", "from", `${r.from} is a live page, so it can't be redirected. It was ignored.`);
      continue;
    }
    if (retired.has(r.from)) {
      say(r, "error", "from", `${r.from} is already redirected by a retired blog post. It was ignored.`);
      continue;
    }
    if (seen.has(r.from)) {
      say(r, "error", "from", `another redirect already starts at ${r.from}. It was ignored.`);
      continue;
    }
    seen.add(r.from);
    kept.push({ ...r, to: normaliseTarget(r.to)! });
  }
  const next = new Map<string, string>([...retired, ...kept.map((r) => [r.from, r.to] as const)]);
  const final: Redirect[] = [];
  for (const r of kept) {
    if (!next.has(r.to)) {
      final.push(r);
      continue;
    }
    const visited = new Set([r.from]);
    let t = r.to;
    while (next.has(t) && !visited.has(t) && visited.size < 50) {
      visited.add(t);
      t = next.get(t)!;
    }
    if (visited.has(t) || next.has(t)) say(r, "error", "to", "it's part of a redirect loop. It was ignored.");
    else say(r, "error", "to", `${r.to} itself redirects to ${t}. Point this redirect straight to ${t}. It was ignored.`);
  }
  for (const r of final) {
    if (!live.has(r.to)) say(r, "warning", "to", `${r.to} isn't a page on lidr.io, so visitors will see "page not found".`);
  }
  if (final.length > SEO_RULES.maxRedirects) {
    for (const r of final.slice(SEO_RULES.maxRedirects)) say(r, "error", "from", `the site allows ${SEO_RULES.maxRedirects} redirects. Remove old ones you no longer need. It was ignored.`);
    return final.slice(0, SEO_RULES.maxRedirects);
  }
  return final;
}

/** Full validation. Invalid entries/fields are dropped from `valid`; every drop has an issue. */
export function validateSeo(content: SeoContent, ctx: SeoContext): { valid: SeoContent; issues: SeoIssue[] } {
  const issues: SeoIssue[] = [];
  const pages: SeoContent["pages"] = {};
  for (const [key, o] of Object.entries(content.pages) as [PageKey, PageOverride][]) {
    const bad = pageFieldIssues(key, o);
    const keep: PageOverride = { ...o };
    for (const b of bad) {
      issues.push({ severity: "error", message: b.message, target: { collection: "seo-pages", entry: key, field: b.field } });
      delete keep[b.field];
      if (b.field === "shareImage" || b.field === "shareImageAlt") {
        delete keep.shareImage;
        delete keep.shareImageAlt;
      }
    }
    if (Object.keys(keep).length) pages[key] = keep;
  }
  const site = validateSite(content.site, issues);
  const authors = validateAuthors(content.authors);
  issues.push(...authors.issues);
  const redirects = validateRedirects(content.redirects, ctx, issues);
  return { valid: { pages, site, authors: authors.valid, redirects }, issues };
}
```

- [ ] **Step 4: Run, expect PASS** (`npx vitest run lib/seo/validate.test.ts`). Fix the implementation, not the tests, if a case fails.

- [ ] **Step 5: Commit**

```bash
git add lib/seo/validate.ts lib/seo/validate.test.ts
git commit -m "feat(seo): validator shared by build, editor and connector"
```

---

## Task 5: Generated route list

**Files:**
- Create: `scripts/seo/routes.ts`, `scripts/seo/routes.test.ts`, `lib/seo/routes.generated.ts`

- [ ] **Step 1: Write the failing test**

```ts
// scripts/seo/routes.test.ts
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { ROUTES } from "../../lib/seo/routes.generated";
import { PAGE_PATHS } from "../../lib/seo/rules";
import { listRoutes } from "./routes";

describe("routes", () => {
  test("routes.generated.ts matches app/ (run npm run seo:routes if this fails)", () => {
    expect([...ROUTES]).toEqual(listRoutes(join(process.cwd(), "app")));
  });
  test("every SEO page key is a real route", () => {
    for (const p of Object.values(PAGE_PATHS)) expect(ROUTES).toContain(p);
  });
  test("dynamic routes are excluded", () => {
    expect(ROUTES.some((r) => r.includes("["))).toBe(false);
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement the generator**

```ts
// scripts/seo/routes.ts
import { readdirSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** Static page paths under app/ (folders with page.tsx, excluding dynamic and private segments), with trailing slashes. */
export function listRoutes(appDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    const entries = readdirSync(dir, { withFileTypes: true });
    if (entries.some((e) => e.isFile() && e.name === "page.tsx")) {
      const rel = relative(appDir, dir).split(sep).filter(Boolean);
      out.push(rel.length ? `/${rel.join("/")}/` : "/");
    }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith("[") || e.name.startsWith("_") || e.name.startsWith("(")) continue;
      walk(join(dir, e.name));
    }
  };
  walk(appDir);
  return out.sort();
}

if (process.argv[1]?.endsWith("routes.ts")) {
  const routes = listRoutes(join(process.cwd(), "app"));
  writeFileSync(
    join(process.cwd(), "lib/seo/routes.generated.ts"),
    `// GENERATED by scripts/seo/routes.ts (npm run seo:routes). Do not edit.\nexport const ROUTES = ${JSON.stringify(routes, null, 2)} as const;\n`
  );
  console.log(`seo: ${routes.length} routes`);
}
```

- [ ] **Step 4: Generate and check**

Run: `npm run seo:routes && cat lib/seo/routes.generated.ts`
Expected: includes `/`, `/about/`, `/blog/`, `/contact-us/`, `/delete-account/`, `/download/`, `/features/`, `/pricing/` and the five policy pages; no `[`.

Run: `npx vitest run scripts/seo/routes.test.ts` → PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/seo/routes.ts scripts/seo/routes.test.ts lib/seo/routes.generated.ts
git commit -m "feat(seo): generated route list with drift test"
```

---

## Task 6: Page defaults, `applyPageSeo` and data access

**Files:**
- Create: `lib/seo/defaults.ts`, `lib/seo/page-seo.ts`, `lib/seo/page-seo.test.ts`, `lib/seo/data.ts`

- [ ] **Step 1: Write the failing test**

```ts
// lib/seo/page-seo.test.ts
import type { Metadata } from "next";
import { describe, expect, test } from "vitest";
import { applyPageSeo } from "./page-seo";
import { EMPTY_SEO, type SeoData } from "./types";

const base: Metadata = {
  title: "Pricing",
  description: "Old description",
  alternates: { canonical: "https://lidr.io/pricing/" },
  openGraph: { title: "Pricing - Lidr.io", description: "Old description", url: "https://lidr.io/pricing/", type: "article" },
};
const seo = (s: Partial<SeoData>): SeoData => ({ ...EMPTY_SEO, ...s });
const IMG = { url: "https://lidr.io/images/blog/seo/team-1600.jpg", width: 1600, height: 900 };

describe("applyPageSeo", () => {
  test("no overrides returns the base object unchanged (same reference)", () => {
    expect(applyPageSeo("pricing", base, EMPTY_SEO)).toBe(base);
  });
  test("title and description update metadata and share tags", () => {
    const m = applyPageSeo("pricing", base, seo({ pages: { pricing: { title: "Plans", description: "New description" } } }));
    expect(m.title).toBe("Plans");
    expect(m.description).toBe("New description");
    expect(m.openGraph).toMatchObject({ title: "Plans - Lidr.io", description: "New description", url: "https://lidr.io/pricing/", type: "article" });
    expect(m.alternates).toEqual(base.alternates);
  });
  test("Home's share title has no suffix", () => {
    const m = applyPageSeo("home", { title: "Old", openGraph: { title: "Old" } }, seo({ pages: { home: { title: "Lidr.io photo reports" } } }));
    expect(m.openGraph?.title).toBe("Lidr.io photo reports");
  });
  test("page share image, else site default image", () => {
    const withPage = applyPageSeo("pricing", base, seo({ pages: { pricing: { shareImage: "/p.jpg", shareImageAlt: "Team" } }, images: { "/p.jpg": IMG } }));
    expect(withPage.openGraph?.images).toEqual([{ ...IMG, alt: "Team" }]);
    expect(withPage.twitter).toEqual({ card: "summary_large_image", images: [IMG.url] });
    const withDefault = applyPageSeo("pricing", base, seo({ site: { defaultShareImage: "/d.jpg", defaultShareImageAlt: "App" }, images: { "/d.jpg": IMG } }));
    expect(withDefault.openGraph?.images).toEqual([{ ...IMG, alt: "App" }]);
  });
  test("noindex", () => {
    expect(applyPageSeo("terms", base, seo({ pages: { terms: { noindex: true } } })).robots).toEqual({ index: false, follow: true });
  });
  test("a page with no openGraph gets the site-wide share defaults", () => {
    const m = applyPageSeo("download", {}, seo({ pages: { download: { title: "Download Lidr.io" } } }));
    expect(m.openGraph).toMatchObject({ siteName: "Lidr.io", locale: "en_US", type: "website", title: "Download Lidr.io - Lidr.io" });
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Move page defaults into `lib/seo/defaults.ts`**

Move each static page's `metadata` object literal **verbatim** (cut from the page, paste here, no edits) into `PAGE_METADATA`. Pages: home (`app/page.tsx`), about, features, pricing, contact (`app/contact-us`), privacy (`app/privacy-policy`), gdpr (`app/gdpr-policy`), terms (`app/terms-of-service`), fair-use (`app/fair-use-policy`), complaints (`app/complaints-policy`), delete-account. Move `TITLE` and `DESCRIPTION` from `app/blog/page.tsx` as `BLOG_TITLE` and `BLOG_DESCRIPTION`. Example for one page (repeat the pattern for all):

```ts
// lib/seo/defaults.ts
import type { Metadata } from "next";
import type { PageKey } from "./rules";

/**
 * Each static page's metadata as it was before SEO overrides existed (moved
 * verbatim from app/<page>/page.tsx). Editors override fields from the admin
 * portal; these stay the defaults. Changing text here changes the live site.
 */
export const PAGE_METADATA: Record<Exclude<PageKey, "blog" | "download">, Metadata> = {
  pricing: {
    title: "Pricing",
    description:
      "Simple, transparent pricing for construction teams of every size. Start with a 14-day free trial — no credit card required.",
    alternates: { canonical: "https://lidr.io/pricing/" },
    openGraph: {
      title: "Pricing - Lidr.io",
      description:
        "Simple, transparent pricing for construction teams of every size. Start with a 14-day free trial — no credit card required.",
      url: "https://lidr.io/pricing/",
      type: "article",
    },
  },
  // home, about, features, contact, privacy, gdpr, terms, fair-use, complaints, delete-account:
  // the exact object literal from each page file.
};

export const BLOG_TITLE = /* exact value of TITLE from app/blog/page.tsx */;
export const BLOG_DESCRIPTION = /* exact value of DESCRIPTION from app/blog/page.tsx */;

/** Default title/description per page, for editor hints and the SEO report. */
export function defaultText(key: PageKey): { title: string | null; description: string | null } {
  if (key === "blog") return { title: BLOG_TITLE, description: BLOG_DESCRIPTION };
  if (key === "download") return { title: null, description: null }; // uses the site-wide default title
  const m = PAGE_METADATA[key];
  return { title: typeof m.title === "string" ? m.title : null, description: m.description ?? null };
}
```

(The two `/* exact value */` lines are replaced by the real string literals you cut from `app/blog/page.tsx`.)

- [ ] **Step 4: Implement `applyPageSeo` and data access**

```ts
// lib/seo/page-seo.ts
import type { Metadata } from "next";
import { SHARE_TITLE_SUFFIX, type PageKey } from "./rules";
import type { SeoData } from "./types";

type OpenGraph = NonNullable<Metadata["openGraph"]>;

/** Base metadata + valid overrides. With nothing to apply, returns `base` itself so output is byte-identical. */
export function applyPageSeo(key: PageKey, base: Metadata, seo: SeoData): Metadata {
  const o = seo.pages[key] ?? {};
  const imgPath = o.shareImage ?? seo.site.defaultShareImage;
  const imgAlt = o.shareImage ? o.shareImageAlt : seo.site.defaultShareImageAlt;
  const resolved = imgPath ? seo.images[imgPath] : undefined;
  const image = resolved ? { ...resolved, alt: imgAlt ?? "" } : undefined;
  if (!o.title && !o.description && !image && !o.noindex) return base;

  const m: Metadata = { ...base };
  const og = { ...(base.openGraph ?? { siteName: "Lidr.io", locale: "en_US", type: "website" }) } as OpenGraph & Record<string, unknown>;
  if (o.title) {
    m.title = o.title;
    og.title = key === "home" ? o.title : `${o.title}${SHARE_TITLE_SUFFIX}`;
  }
  if (o.description) {
    m.description = o.description;
    og.description = o.description;
  }
  if (image) {
    og.images = [image];
    m.twitter = { card: "summary_large_image", images: [image.url] };
  }
  if (base.openGraph || o.title || o.description || image) m.openGraph = og;
  if (o.noindex) m.robots = { index: false, follow: true };
  return m;
}
```

```ts
// lib/seo/data.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Metadata } from "next";
import { PAGE_METADATA } from "./defaults";
import { applyPageSeo } from "./page-seo";
import type { PageKey } from "./rules";
import type { SeoData } from "./types";

let cache: SeoData | null = null;

/** Reads the output of `npm run blog:prepare`. Fails loudly if prepare didn't run. */
export function getSeoData(): SeoData {
  if (cache) return cache;
  try {
    cache = JSON.parse(readFileSync(join(process.cwd(), ".blog/seo.json"), "utf8")) as SeoData;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") throw new Error(".blog/seo.json is missing. Run `npm run build` (not `next build`) so `npm run blog:prepare` runs first.");
    throw new Error("Failed to read or parse .blog/seo.json", { cause: err });
  }
  return cache;
}

/** Metadata for a static page: its defaults plus valid overrides. */
export function pageMetadata(key: Exclude<PageKey, "blog" | "download">): Metadata {
  return applyPageSeo(key, PAGE_METADATA[key], getSeoData());
}
```

- [ ] **Step 5: Run, expect PASS** (`npx vitest run lib/seo/page-seo.test.ts`)

- [ ] **Step 6: Commit (pages are wired in Task 8)**

```bash
git add lib/seo/defaults.ts lib/seo/page-seo.ts lib/seo/page-seo.test.ts lib/seo/data.ts
git commit -m "feat(seo): page defaults and override merging"
```

Note: the page files still hold their own literals until Task 8; `PAGE_METADATA` is a copy for now. Task 8 removes the duplicates.

---

## Task 7: Build pipeline — load, validate, write `.blog/seo.json`, report problems

**Files:**
- Create: `scripts/seo/load.ts`, `scripts/seo/build.ts`, `scripts/seo/build.test.ts`
- Modify: `scripts/blog/pipeline.ts` (return manifest, accept authors), `scripts/blog/prepare.ts`, `scripts/blog/notify.ts`

- [ ] **Step 1: Write the failing test**

```ts
// scripts/seo/build.test.ts
import { describe, expect, test } from "vitest";
import { EMPTY_BLOG } from "../../lib/blog/types";
import { parseSeoFiles } from "../../lib/seo/parse";
import { buildSeoData, seoProblems } from "./build";

const manifest = { "/images/blog/seo/team.jpg": { src: "/images/blog/seo/team-1600.jpg", srcset: "", width: 1600, height: 900 } };

describe("buildSeoData", () => {
  test("keeps valid entries, resolves images, reports drops", () => {
    const parsed = parseSeoFiles({
      "seo/pages/about.yml": "title: About the Lidr team\nshareImage: /images/blog/seo/team.jpg\nshareImageAlt: The team\n",
      "seo/pages/pricing.yml": `title: ${"x".repeat(70)}\n`,
      "seo/redirects/a.yml": "from: /old/\nto: /about/\n",
    });
    const { seo, issues } = buildSeoData({ parsed, blog: { ...EMPTY_BLOG, enabled: true }, manifest, commit: "abc" });
    expect(seo.pages).toEqual({ about: { title: "About the Lidr team", shareImage: "/images/blog/seo/team.jpg", shareImageAlt: "The team" } });
    expect(seo.images["/images/blog/seo/team.jpg"]).toEqual({ url: "https://lidr.io/images/blog/seo/team-1600.jpg", width: 1600, height: 900 });
    expect(seo.redirects).toEqual([{ from: "/old/", to: "/about/" }]);
    expect(seo.contentCommit).toBe("abc");
    expect(issues).toHaveLength(1);
  });

  test("a share image that wasn't uploaded is dropped with a warning", () => {
    const parsed = parseSeoFiles({ "seo/pages/about.yml": "shareImage: /images/blog/seo/missing.jpg\nshareImageAlt: X\n" });
    const { seo, issues } = buildSeoData({ parsed, blog: { ...EMPTY_BLOG, enabled: true }, manifest: {}, commit: null });
    expect(seo.pages.about).toBeUndefined();
    expect(issues[0]).toMatchObject({ severity: "warning", target: { entry: "about", field: "shareImage" } });
  });

  test("seoProblems maps issues to soft report problems", () => {
    expect(seoProblems([{ severity: "error", message: "M", target: { collection: "seo-pages", entry: "about", field: "title" } }])).toEqual([
      { level: "soft", field: "SEO → Pages → about → title", message: "M" },
    ]);
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement loader and builder**

```ts
// scripts/seo/load.ts
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** SEO files from a content checkout, as repo-relative path → text. */
export function readSeoFiles(contentDir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rel of ["seo/site.yml", "authors.yml"]) {
    const p = join(contentDir, rel);
    if (existsSync(p)) out[rel] = readFileSync(p, "utf8");
  }
  for (const dir of ["seo/pages", "seo/redirects"]) {
    const abs = join(contentDir, dir);
    if (!existsSync(abs)) continue;
    for (const f of readdirSync(abs).sort()) if (/\.ya?ml$/.test(f)) out[`${dir}/${f}`] = readFileSync(join(abs, f), "utf8");
  }
  return out;
}

export function contentCommit(contentDir: string): string | null {
  try {
    return execFileSync("git", ["-C", contentDir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim() || null;
  } catch {
    return null;
  }
}
```

```ts
// scripts/seo/build.ts
import { absolute } from "../../lib/blog/jsonld";
import { lookupImage, type ImageManifest } from "../../lib/blog/markdown";
import type { BlogData, Problem } from "../../lib/blog/types";
import type { parseSeoFiles } from "../../lib/seo/parse";
import { ROUTES } from "../../lib/seo/routes.generated";
import type { PageKey } from "../../lib/seo/rules";
import type { SeoData, SeoIssue } from "../../lib/seo/types";
import { validateSeo } from "../../lib/seo/validate";

const COLLECTION_LABEL: Record<SeoIssue["target"]["collection"], string> = {
  "seo-pages": "SEO → Pages",
  "seo-redirects": "SEO → Redirects",
  "seo-settings": "SEO → Site settings",
  settings: "Settings",
  blog: "Blog posts",
};

export function buildSeoData(input: {
  parsed: ReturnType<typeof parseSeoFiles>;
  blog: BlogData;
  manifest: ImageManifest;
  commit: string | null;
}): { seo: SeoData; issues: SeoIssue[] } {
  const ctx = {
    routes: ROUTES,
    postSlugs: input.blog.posts.map((p) => p.slug),
    topicSlugs: input.blog.tags.map((t) => t.slug),
    retired: input.blog.redirects,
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
    field: [COLLECTION_LABEL[i.target.collection], i.target.entry, i.target.field].filter(Boolean).join(" → "),
    message: i.message,
  }));
}
```

- [ ] **Step 4: Return the image manifest from the blog pipeline and accept authors**

In `scripts/blog/pipeline.ts`:
- Change the signature to `export async function buildBlogData(opts: { contentDir: string | null; publicDir: string; authors?: Author[] }): Promise<{ data: BlogData; report: BlogReport; manifest: ImageManifest }>` (import `Author` from `../../lib/seo/types` and `type ImageManifest` from `../../lib/blog/markdown`).
- The early return becomes `return { data: structuredClone(EMPTY_BLOG), report, manifest: {} };`
- The final return becomes `return { data: { ...as today... }, report, manifest };`

(Authors are used in Task 10.)

- [ ] **Step 5: Wire prepare.ts**

In `scripts/blog/prepare.ts`, add imports:

```ts
import { parseSeoFiles } from "../../lib/seo/parse";
import { validateAuthors } from "../../lib/seo/validate";
import { EMPTY_SEO } from "../../lib/seo/types";
import { buildSeoData, seoProblems } from "../seo/build";
import { contentCommit, readSeoFiles } from "../seo/load";
```

Replace `result = await buildBlogData({ contentDir, publicDir });` with:

```ts
    const parsedSeo = parseSeoFiles(contentDir ? readSeoFiles(contentDir) : {});
    const authors = validateAuthors(parsedSeo.content.authors).valid;
    result = await buildBlogData({ contentDir, publicDir, authors });
    seoResult = contentDir
      ? buildSeoData({ parsed: parsedSeo, blog: result.data, manifest: result.manifest, commit: contentCommit(contentDir) })
      : { seo: EMPTY_SEO, issues: [] };
```

with `let seoResult: ReturnType<typeof buildSeoData> | { seo: typeof EMPTY_SEO; issues: [] };` declared next to `let result;`. After `const { data, report } = result;` add:

```ts
  const seoIssues = seoResult.issues;
  if (seoIssues.length) report.problems._seo = seoProblems(seoIssues);
```

Inside `if (!check) { ... }`, after writing `.blog/report.json`, add:

```ts
    writeFileSync(join(cwd, ".blog/seo.json"), JSON.stringify(seoResult.seo));
    writeFileSync(join(cwd, ".blog/seo-issues.json"), JSON.stringify(seoIssues, null, 2));
```

- [ ] **Step 6: Tell the owner about SEO problems**

In `scripts/blog/notify.ts` change `const SETUP_KEYS = new Set(["_tags", "_content", "_images"]);` to `new Set(["_tags", "_content", "_images", "_seo"]);`. Add a test in `scripts/blog/notify.test.ts` following the existing `_tags` setup-issue test, asserting an `_seo` problem goes into the "Blog setup needs attention" issue assigned to the owner.

- [ ] **Step 7: Run everything**

Run: `npx vitest run scripts/seo scripts/blog lib/seo`
Expected: PASS.

Run: `BLOG_CONTENT_DIR=/tmp/lidr-blog-live npm run blog:prepare && cat .blog/seo.json`
Expected: `{"pages":{},"redirects":[],"site":{},"authors":[],"images":{},"contentCommit":"<sha>"}`.

- [ ] **Step 8: Commit**

```bash
git add scripts/seo/load.ts scripts/seo/build.ts scripts/seo/build.test.ts scripts/blog/pipeline.ts scripts/blog/prepare.ts scripts/blog/notify.ts scripts/blog/notify.test.ts
git commit -m "feat(seo): build reads, validates and reports SEO content"
```

---

## Task 8: Wire every page (zero-diff)

**Files:**
- Modify: each `app/*/page.tsx` listed in Task 6, `app/blog/page.tsx`
- Create: `app/download/layout.tsx`

- [ ] **Step 1: Replace each static page's literal**

In each of the 11 page files, delete the moved literal and use:

```ts
import { pageMetadata } from "../../lib/seo/data"; // "../lib/seo/data" in app/page.tsx

export const metadata = pageMetadata("pricing"); // the page's key
```

Remove now-unused `import type { Metadata } from "next";` lines.

- [ ] **Step 2: Blog home**

In `app/blog/page.tsx` import `BLOG_TITLE`, `BLOG_DESCRIPTION` from `../../lib/seo/defaults`, `applyPageSeo` from `../../lib/seo/page-seo` and `getSeoData` from `../../lib/seo/data`; replace `TITLE`/`DESCRIPTION` with the imports, and wrap the existing metadata object: `export const metadata: Metadata = applyPageSeo("blog", { ...existing object... }, getSeoData());`.

- [ ] **Step 3: Download layout**

```tsx
// app/download/layout.tsx
import { applyPageSeo } from "../../lib/seo/page-seo";
import { getSeoData } from "../../lib/seo/data";

// page.tsx is a client component and can't export metadata.
export const metadata = applyPageSeo("download", {}, getSeoData());

export default function DownloadLayout({ children }: { children: React.ReactNode }) {
  return children;
}
```

- [ ] **Step 4: Prove nothing changed**

```bash
BLOG_CONTENT_DIR=/tmp/lidr-blog-live npm run build
npx tsx scripts/seo/head-snapshot.ts compare out /tmp/seo-baseline.json
```

Expected: `seo: no differences`. Any difference means a literal wasn't moved verbatim: fix it, never update the baseline.

- [ ] **Step 5: Lint, unit tests, commit**

Run: `npm run lint && npm run test:unit` → pass.

```bash
git add app lib/seo
git commit -m "refactor(seo): pages read metadata through pageMetadata (no output change)"
```

---

## Task 9: Layout, robots and sitemap

**Files:**
- Modify: `app/layout.tsx`, `app/robots.ts`, `app/sitemap.ts`
- Create: `lib/seo/site.ts`, `lib/seo/site.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// lib/seo/site.test.ts
import { describe, expect, test } from "vitest";
import { robotsRules, sameAsLinks, siteMetadataPatch } from "./site";
import { EMPTY_SEO } from "./types";

const BASE_SAME_AS = ["https://www.facebook.com/lidr.io", "https://www.linkedin.com/company/lidr-io", "https://www.tiktok.com/@lidr.io"];

describe("site-wide SEO", () => {
  test("robots: unchanged object when AI is allowed", () => {
    expect(robotsRules(EMPTY_SEO)).toEqual({ userAgent: "*", allow: "/", disallow: "/admin/" });
  });
  test("robots: blocks AI bots when switched off", () => {
    const rules = robotsRules({ ...EMPTY_SEO, site: { aiCrawlers: "block" } });
    expect(Array.isArray(rules)).toBe(true);
    expect(rules).toContainEqual(expect.objectContaining({ userAgent: expect.arrayContaining(["GPTBot", "ClaudeBot"]), disallow: "/" }));
  });
  test("sameAs merges profiles without duplicates", () => {
    expect(sameAsLinks(BASE_SAME_AS, EMPTY_SEO)).toEqual(BASE_SAME_AS);
    expect(sameAsLinks(BASE_SAME_AS, { ...EMPTY_SEO, site: { profiles: { linkedin: "https://www.linkedin.com/company/lidr-io", x: "https://x.com/lidr" } } })).toEqual([...BASE_SAME_AS, "https://x.com/lidr"]);
  });
  test("metadata patch: verification codes and default share image", () => {
    expect(siteMetadataPatch(EMPTY_SEO)).toEqual({});
    const img = { url: "https://lidr.io/i.jpg", width: 1200, height: 630 };
    expect(siteMetadataPatch({ ...EMPTY_SEO, site: { verification: { google: "g".repeat(20), bing: "A".repeat(32) }, defaultShareImage: "/d.jpg", defaultShareImageAlt: "App" }, images: { "/d.jpg": img } })).toEqual({
      verification: { google: "g".repeat(20), other: { "msvalidate.01": "A".repeat(32) } },
      openGraphImages: [{ ...img, alt: "App" }],
    });
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**

```ts
// lib/seo/site.ts
import type { Metadata, MetadataRoute } from "next";
import { AI_BOTS } from "./rules";
import type { SeoData } from "./types";

export function robotsRules(seo: SeoData): MetadataRoute.Robots["rules"] {
  const base = { userAgent: "*", allow: "/", disallow: "/admin/" };
  if (seo.site.aiCrawlers !== "block") return base;
  return [base, { userAgent: [...AI_BOTS], disallow: "/" }];
}

export function sameAsLinks(base: string[], seo: SeoData): string[] {
  const out = [...base];
  for (const url of Object.values(seo.site.profiles ?? {})) if (url && !out.includes(url)) out.push(url);
  return out;
}

export function siteMetadataPatch(seo: SeoData): { verification?: Metadata["verification"]; openGraphImages?: { url: string; width: number; height: number; alt: string }[] } {
  const out: ReturnType<typeof siteMetadataPatch> = {};
  const v = seo.site.verification;
  if (v?.google || v?.bing) out.verification = { ...(v.google ? { google: v.google } : {}), ...(v.bing ? { other: { "msvalidate.01": v.bing } } : {}) };
  const img = seo.site.defaultShareImage ? seo.images[seo.site.defaultShareImage] : undefined;
  if (img) out.openGraphImages = [{ ...img, alt: seo.site.defaultShareImageAlt ?? "" }];
  return out;
}
```

- [ ] **Step 4: Wire the layout, robots and sitemap**

`app/layout.tsx`: import `getSeoData` and `sameAsLinks, siteMetadataPatch`. Rename the existing `metadata` constant to `baseMetadata` and add:

```ts
const seo = getSeoData();
const patch = siteMetadataPatch(seo);
export const metadata: Metadata = {
  ...baseMetadata,
  ...(patch.verification ? { verification: patch.verification } : {}),
  ...(patch.openGraphImages ? { openGraph: { ...baseMetadata.openGraph, images: patch.openGraphImages } } : {}),
};
```

In the JSON-LD Organization, replace the `sameAs: [ ...three urls... ]` literal with `sameAs: sameAsLinks([ ...the same three urls... ], seo)`.

`app/robots.ts`: `rules: robotsRules(getSeoData()),` (imports from `../lib/seo/site` and `../lib/seo/data`).

`app/sitemap.ts`: import `getSeoData`, `PAGE_PATHS`, `type PageKey`. Build a set of hidden URLs and filter the `core` list:

```ts
  const seo = getSeoData();
  const hidden = new Set((Object.keys(seo.pages) as PageKey[]).filter((k) => seo.pages[k]?.noindex).map((k) => `${BASE}${PAGE_PATHS[k]}`));
  // ...existing code...
  return core.filter((e) => !hidden.has(e.url)).concat(blog);
```

(Posts and topics are filtered in Tasks 10–11.)

- [ ] **Step 5: Run tests and the safety net**

Run: `npx vitest run lib/seo/site.test.ts` → PASS.
Run the Task 8 Step 4 build + compare → `seo: no differences`.

- [ ] **Step 6: Commit**

```bash
git add lib/seo/site.ts lib/seo/site.test.ts app/layout.tsx app/robots.ts app/sitemap.ts
git commit -m "feat(seo): verification, default share image, profiles, AI crawler switch, hidden pages leave the sitemap"
```

---

## Task 10: Blog posts — author, share image, hide from Google

**Files:**
- Modify: `lib/blog/types.ts`, `lib/blog/validate.ts`, `lib/blog/validate.test.ts`, `scripts/blog/pipeline.ts`, `scripts/blog/pipeline.test.ts`, `lib/blog/jsonld.ts`, `lib/blog/jsonld.test.ts`, `app/blog/[slug]/page.tsx`, `app/blog/rss.xml/route.ts`, `app/sitemap.ts`, `components/blog/PostArticle.tsx`, `components/blog/Post.module.css`

- [ ] **Step 1: Failing validator tests** (add to `lib/blog/validate.test.ts`, using its existing helper for building a valid post input):

```ts
test("author, share image and noindex are read", () => {
  const r = validatePost(input({ author: "eoin", shareImage: "/images/blog/x/share.jpg", shareImageAlt: "Site", noindex: true }));
  expect(r.meta).toMatchObject({ author: "eoin", shareImage: "/images/blog/x/share.jpg", shareImageAlt: "Site", noindex: true });
});
test("share image without alt is dropped with a soft problem", () => {
  const r = validatePost(input({ shareImage: "/images/blog/x/share.jpg" }));
  expect(r.meta?.shareImage).toBeUndefined();
  expect(r.problems).toContainEqual(expect.objectContaining({ level: "soft", field: "shareImageAlt" }));
});
test("an invalid author slug is dropped", () => {
  expect(validatePost(input({ author: "Not A Slug" })).meta?.author).toBeUndefined();
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Types and validator**

`lib/blog/types.ts`: add to `PostMeta`: `author?: string; shareImage?: string; shareImageAlt?: string; noindex: boolean;`. Add to `BuiltPost`: `author?: { slug: string; name: string; role?: string; bio?: string; linkedin?: string; photo?: { url: string; alt: string } }; share?: ImageRef; noindex?: boolean;`.

`lib/blog/validate.ts`, in `validatePost` after the `coverAlt` check:

```ts
  let author = str(data.author) || undefined;
  if (author && !RULES.slugPattern.test(author)) {
    p.push(soft("author", "The author isn't from the author list, so no byline is shown. Pick an author in the editor."));
    author = undefined;
  }
  let shareImage = str(data.shareImage) || undefined;
  const shareImageAlt = str(data.shareImageAlt) || undefined;
  if (shareImage && !shareImageAlt) {
    p.push(soft("shareImageAlt", "The share image has no description (alt text), so the automatic share image is used. Describe what the photo shows."));
    shareImage = undefined;
  }
  const noindex = data.noindex === true;
```

and add `author, shareImage, shareImageAlt: shareImage ? shareImageAlt : undefined, noindex` to the returned `meta` object. In the retired-post early return add `noindex: false`.

- [ ] **Step 4: Pipeline** — in `scripts/blog/pipeline.ts` inside `buildBlogData`:

```ts
  const authorsBySlug = new Map((opts.authors ?? []).map((a) => [a.slug, a] as const));
```

and, in the post loop after `cover` is resolved:

```ts
    let author: BuiltPost["author"];
    if (meta.author) {
      const a = authorsBySlug.get(meta.author);
      if (a) {
        const photo = a.photo ? lookupImage(manifest, a.photo) : undefined;
        author = { slug: a.slug, name: a.name, role: a.role, bio: a.bio, linkedin: a.linkedin, photo: photo && a.photoAlt ? { url: photo.src, alt: a.photoAlt } : undefined };
      } else add(slug, [soft("author", `The author "${meta.author}" isn't in the author list, so no byline is shown.`)]);
    } else if (meta.date >= SEO_RULES.authorExpectedFrom) {
      add(slug, [soft("author", "Pick an author so readers and Google can see who wrote this post.")]);
    }
    let share: ImageRef | undefined;
    if (meta.shareImage) {
      const img = lookupImage(manifest, meta.shareImage);
      if (img) share = { ...img, alt: meta.shareImageAlt ?? "" };
      else add(slug, [soft("shareImage", `Share image not found: ${meta.shareImage}. Upload it again in the editor.`)]);
    }
```

Change `let ogImage = cover?.src;` to `let ogImage = share?.src ?? cover?.src;`, and add `author, share, noindex: meta.noindex || undefined` to the object pushed into `built`. Import `SEO_RULES` from `../../lib/seo/rules` and `type ImageRef` from the types import. Add pipeline tests in `scripts/blog/pipeline.test.ts` (follow its fixture-writing helpers): unknown author → soft problem + no author; known author → `author.name`; share image → `ogImage` is the share image; post dated `2027-01-02` without author → soft problem; `noindex: true` → `noindex: true` on the built post.

- [ ] **Step 5: Post page, JSON-LD, RSS, sitemap**

`lib/blog/jsonld.ts`: in `blogPostingJsonLd`, replace `author: ORG,` with:

```ts
    author: post.author
      ? { "@type": "Person", name: post.author.name, ...(post.author.role ? { jobTitle: post.author.role } : {}), ...(post.author.linkedin ? { sameAs: [post.author.linkedin] } : {}) }
      : ORG,
```

with a test in `lib/blog/jsonld.test.ts` for both cases.

`app/blog/[slug]/page.tsx`: in `shareImage(post)` add first: `if (post.share && post.ogImage === post.share.src) return { url, width: post.share.width, height: post.share.height, alt: post.share.alt || post.title };`. In `generateMetadata` add `...(post.noindex ? { robots: { index: false, follow: true } } : {}),` to the returned object.

`app/blog/rss.xml/route.ts`: `const posts = getPosts().filter((p) => !p.noindex);`

`app/sitemap.ts`: `const posts = getPosts().filter((p) => !p.noindex);`

`components/blog/PostArticle.tsx`: after the date/meta line render:

```tsx
{post.author && (
  <p className={styles.byline}>
    By {post.author.name}
    {post.author.role ? `, ${post.author.role}` : ""}
  </p>
)}
```

and add `.byline { margin: 0.25rem 0 0; color: var(--color-text-muted, #5b6470); font-size: 0.95rem; }` to `components/blog/Post.module.css` (match existing token names in that file), placed after the `<h1>` and `.bar` in the header.

- [ ] **Step 6: Tests and safety net**

Run: `npm run test:unit` → PASS. Run the Task 8 Step 4 compare → `seo: no differences` (live posts have none of the new fields).

- [ ] **Step 7: Commit**

```bash
git add lib/blog scripts/blog app/blog app/sitemap.ts components/blog
git commit -m "feat(seo): post author byline, custom share image, hide from Google"
```

---

## Task 11: Topic SEO

**Files:**
- Modify: `lib/blog/types.ts`, `lib/blog/validate.ts` (`parseTags`), `lib/blog/validate.test.ts`, `app/blog/tag/[tag]/page.tsx`, `app/sitemap.ts`

- [ ] **Step 1: Failing test** (in `lib/blog/validate.test.ts`):

```ts
test("topics read SEO fields; out-of-range ones are dropped with a problem", () => {
  const { tags, problems } = parseTags(`tags:\n  - slug: site-photos\n    name: Site photos\n    seoTitle: Site photo guides for construction teams\n    seoDescription: Practical guides to taking site photos that are clear, timestamped and easy to find.\n    noindex: true\n  - slug: safety\n    name: Safety\n    seoTitle: X\n`);
  expect(tags.get("site-photos")).toMatchObject({ seoTitle: "Site photo guides for construction teams", noindex: true });
  expect(tags.get("safety")?.seoTitle).toBeUndefined();
  expect(problems).toHaveLength(1);
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement** — `TagDef` gains `seoTitle?: string; seoDescription?: string; noindex?: boolean;`. In `parseTags`, when building a tag:

```ts
      const def: TagDef = { slug: e.slug, name: e.name.trim(), description: typeof e.description === "string" ? e.description.trim() : "" };
      const st = typeof e.seoTitle === "string" ? e.seoTitle.trim() : "";
      if (st) {
        const n = charCount(displayedTitle(st, false));
        if (n >= SEO_RULES.title.min && n <= SEO_RULES.title.max) def.seoTitle = st;
        else problems.push(soft("tags.yml", `The Google title for the topic "${def.name}" is ${n} characters as Google shows it. It must be ${SEO_RULES.title.min}–${SEO_RULES.title.max}, so the default is used.`));
      }
      const sd = typeof e.seoDescription === "string" ? e.seoDescription.trim() : "";
      if (sd) {
        const n = charCount(sd);
        if (n >= SEO_RULES.description.min && n <= SEO_RULES.description.max) def.seoDescription = sd;
        else problems.push(soft("tags.yml", `The Google description for the topic "${def.name}" is ${n} characters. It must be ${SEO_RULES.description.min}–${SEO_RULES.description.max}, so the default is used.`));
      }
      if ((e as { noindex?: unknown }).noindex === true) def.noindex = true;
      tags.set(e.slug, def);
```

(Import `SEO_RULES`, `charCount`, `displayedTitle` from `../seo/rules`; widen the `e` cast to `Partial<TagDef> & Record<string, unknown>`.)

Tag page `generateMetadata`: `title: t.seoTitle ?? \`${t.name}: Blog\``, `const description = t.seoDescription || t.description || ...existing fallback`, and `...(t.noindex ? { robots: { index: false, follow: true } } : {})`. Sitemap: `...getTags().filter((t) => !t.noindex).map(...)`.

- [ ] **Step 4: Run tests + safety net** (as Task 10 Step 6). Expected: pass, no differences.

- [ ] **Step 5: Commit**

```bash
git add lib/blog app/blog/tag app/sitemap.ts
git commit -m "feat(seo): topic page Google title, description and hide from Google"
```

---

## Task 12: Redirects output and `build.json`

**Files:**
- Modify: `scripts/blog/finalize.ts`, `scripts/blog/finalize.test.ts`

- [ ] **Step 1: Failing tests** (add to `scripts/blog/finalize.test.ts`, following its temp-dir pattern):

```ts
test("SEO redirects are written after blog redirects, with and without the trailing slash", () => {
  const out = tmpOut(); // existing helper or mkdtemp + public _redirects copy
  finalizeOut(out, { ...EMPTY_BLOG, redirects: [{ from: "/blog/a/", to: "/blog/b/" }] }, { ...EMPTY_SEO, redirects: [{ from: "/old-features/", to: "/features/" }] });
  const text = readFileSync(join(out, "_redirects"), "utf8");
  expect(text).toContain("/blog/a/  /blog/b/  301\n/blog/a  /blog/b/  301\n/old-features/  /features/  301\n/old-features  /features/  301");
});
test("build.json records the content and site commits", () => {
  const out = tmpOut();
  finalizeOut(out, EMPTY_BLOG, { ...EMPTY_SEO, contentCommit: "abc" }, { siteCommit: "def", now: "2026-12-30T12:00:00.000Z" });
  expect(JSON.parse(readFileSync(join(out, "build.json"), "utf8"))).toEqual({ contentCommit: "abc", siteCommit: "def", builtAt: "2026-12-30T12:00:00.000Z" });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement** — change `finalizeOut(outDir: string, data: BlogData, seo: SeoData = EMPTY_SEO, meta: { siteCommit?: string | null; now?: string } = {})`. Build `lines` from `[...data.redirects, ...seo.redirects]` (same two-line format), write when non-empty (same marker logic). Then:

```ts
  writeFileSync(
    join(outDir, "build.json"),
    JSON.stringify({ contentCommit: seo.contentCommit, siteCommit: meta.siteCommit ?? null, builtAt: meta.now ?? new Date().toISOString() })
  );
```

In the CLI block, read `.blog/seo.json` if present (else `EMPTY_SEO`) and pass `siteCommit: process.env.CF_PAGES_COMMIT_SHA ?? gitHead()` where `gitHead()` runs `git rev-parse HEAD` in `process.cwd()` and returns `null` on error. Log `(N redirect(s), M SEO redirect(s))`.

- [ ] **Step 4: Run tests; build; compare**

Run: `npm run test:unit` → PASS. Build + compare: the only difference allowed is none (build.json isn't snapshotted). Confirm `out/build.json` exists.

- [ ] **Step 5: Commit**

```bash
git add scripts/blog/finalize.ts scripts/blog/finalize.test.ts
git commit -m "feat(seo): SEO redirects in _redirects; build.json for live status"
```

---

## Task 13: Content-repo check uses the new rules

**Files:** depends on Task 0 Step 3 findings.

- [ ] **Step 1:** If `lidr-blog/.github/workflows/check.yml` runs this repo's `scripts/blog/prepare.ts` (or `check-content.sh`) from `main`, no change is needed: `_seo` problems flow through the existing report and notifier once this ships. Record that in the commit message of Task 16.
- [ ] **Step 2:** If it pins a ref or copies the validator, prepare a one-line change to that workflow on a branch in `lidr-blog` (do not merge without the owner) so it runs the updated site code.

---

## Task 14: Editor config — SEO collections, Authors, topic and post fields

**Files:**
- Modify: `scripts/blog/cms-config.ts`, `scripts/blog/cms-config.test.ts`

- [ ] **Step 1: Failing tests** (add to `scripts/blog/cms-config.test.ts`):

```ts
test("SEO collections exist with one file per page and the right fields", () => {
  const c = buildCmsConfig();
  const pages = c.collections.find((x) => x.name === "seo-pages") as { files: { name: string; file: string; fields: { name: string; hint?: string }[] }[] };
  expect(pages.files.map((f) => f.name)).toEqual([...PAGE_KEYS]);
  expect(pages.files.find((f) => f.name === "pricing")?.file).toBe("seo/pages/pricing.yml");
  expect(pages.files.find((f) => f.name === "pricing")?.fields.map((f) => f.name)).toEqual(["title", "description", "shareImage", "shareImageAlt"]);
  expect(pages.files.find((f) => f.name === "terms")?.fields.map((f) => f.name)).toContain("noindex");
  expect(pages.files.find((f) => f.name === "pricing")?.fields[0].hint).toContain("Currently: Pricing | Lidr.io");
});
test("redirects are a folder collection; site settings and authors exist", () => {
  const c = buildCmsConfig();
  expect(c.collections.find((x) => x.name === "seo-redirects")).toMatchObject({ folder: "seo/redirects", create: true, delete: true, extension: "yml" });
  expect(c.collections.find((x) => x.name === "seo-settings")).toBeTruthy();
  const settings = c.collections.find((x) => x.name === "settings") as { files: { name: string }[] };
  expect(settings.files.map((f) => f.name)).toEqual(["tags", "authors"]);
});
test("posts gain author, share image and hide-from-Google fields", () => {
  const blog = buildCmsConfig().collections.find((x) => x.name === "blog") as { fields: { name: string }[] };
  expect(blog.fields.map((f) => f.name)).toEqual(expect.arrayContaining(["author", "shareImage", "shareImageAlt", "noindex"]));
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement** — in `scripts/blog/cms-config.ts` import `PAGE_KEYS, PAGE_LABELS, HIDEABLE_PAGES, SEO_RULES, TITLE_SUFFIX, charCount, displayedTitle` from `../../lib/seo/rules` and `defaultText` from `../../lib/seo/defaults`. Add helpers and collections:

```ts
const SUFFIX_LEN = charCount(TITLE_SUFFIX);
const titlePattern = (isHome: boolean): [string, string] => {
  const min = SEO_RULES.title.min - (isHome ? 0 : SUFFIX_LEN);
  const max = SEO_RULES.title.max - (isHome ? 0 : SUFFIX_LEN);
  return [`^[\\s\\S]{${Math.max(1, min)},${max}}$`, `Keep it to ${Math.max(1, min)}–${max} characters${isHome ? "" : ` (Google also shows "${TITLE_SUFFIX.trim()}")`}`];
};
const currently = (v: string | null) => (v ? ` Currently: ${v}` : " Currently: the site's default.");

function seoPageFile(key: (typeof PAGE_KEYS)[number]) {
  const isHome = key === "home";
  const d = defaultText(key);
  const fields: Record<string, unknown>[] = [
    { name: "title", label: "Google title", widget: "string", required: false, pattern: titlePattern(isHome), hint: `The blue link in Google. Leave empty to keep the current one.${currently(d.title ? displayedTitle(d.title, isHome) : null)}` },
    { name: "description", label: "Google description", widget: "text", required: false, pattern: lengthPattern(SEO_RULES.description.min, SEO_RULES.description.max, "The description"), hint: `The grey text under the link in Google.${currently(d.description)}` },
    { name: "shareImage", label: "Share image", widget: "image", required: false, choose_url: false, hint: "Shown when the page is shared on LinkedIn, WhatsApp and so on. Leave empty to use the site's default share image." },
    { name: "shareImageAlt", label: "Describe the share image", widget: "string", required: false, hint: "What the photo shows. Needed if you add a share image." },
  ];
  if (HIDEABLE_PAGES.includes(key)) fields.push({ name: "noindex", label: "Hide from Google", widget: "boolean", default: false, required: false, hint: "People with the link can still open the page." });
  return { name: key, label: PAGE_LABELS[key], file: `seo/pages/${key}.yml`, fields };
}

const urlPattern = (hosts: readonly string[]): [string, string] => [`^https://(?:${hosts.map((h) => h.replace(/\./g, "\\.")).join("|")})/.+$`, `Use a full https:// link on ${hosts[0]}`];
```

Collections to append to `collections` (after `settings`):

```ts
      {
        name: "seo-pages",
        label: "SEO: Pages",
        label_singular: "Page",
        description: "How each page looks in Google and when shared. Leave a field empty to keep the current text. Live in about 3 minutes.",
        media_folder: "/images/seo",
        public_folder: "/images/blog/seo",
        files: PAGE_KEYS.map(seoPageFile),
      },
      {
        name: "seo-redirects",
        label: "SEO: Redirects",
        label_singular: "Redirect",
        description: "Send visitors from an old address to a new one. Problems are listed at lidr.io/admin/seo/.",
        folder: "seo/redirects",
        create: true,
        delete: true,
        extension: "yml",
        format: "yml",
        identifier_field: "from",
        slug: "{{from}}",
        summary: "{{from}} → {{to}}",
        editor: { preview: true },
        fields: [
          { name: "from", label: "Old address", widget: "string", pattern: [SEO_RULES.redirectFrom.source, "Use a lowercase lidr.io path like /old-page/"], hint: "The address people used to visit, e.g. /old-page/." },
          { name: "to", label: "New address", widget: "string", pattern: ["^(?:https://(?:www\\.)?lidr\\.io)?/(?:[a-z0-9-]+/?)*$", "Use a lidr.io path like /features/"], hint: "Where to send them, e.g. /features/." },
          { name: "note", label: "Note (optional)", widget: "string", required: false, pattern: [`^[\\s\\S]{0,${SEO_RULES.noteMax}}$`, `Up to ${SEO_RULES.noteMax} characters`] },
        ],
      },
      {
        name: "seo-settings",
        label: "SEO: Site settings",
        delete: false,
        editor: { preview: false },
        media_folder: "/images/seo",
        public_folder: "/images/blog/seo",
        files: [
          {
            name: "site",
            label: "Site settings",
            file: "seo/site.yml",
            fields: [
              { name: "defaultShareImage", label: "Default share image", widget: "image", required: false, choose_url: false, hint: "Used when a page has no share image of its own." },
              { name: "defaultShareImageAlt", label: "Describe the default share image", widget: "string", required: false },
              {
                name: "profiles",
                label: "Company profiles",
                widget: "object",
                required: false,
                fields: [
                  { name: "linkedin", label: "LinkedIn", widget: "string", required: false, pattern: urlPattern(["www.linkedin.com", "linkedin.com"]) },
                  { name: "x", label: "X (Twitter)", widget: "string", required: false, pattern: urlPattern(["x.com", "twitter.com", "www.x.com", "www.twitter.com"]) },
                  { name: "facebook", label: "Facebook", widget: "string", required: false, pattern: urlPattern(["www.facebook.com", "facebook.com"]) },
                  { name: "instagram", label: "Instagram", widget: "string", required: false, pattern: urlPattern(["www.instagram.com", "instagram.com"]) },
                ],
              },
              {
                name: "verification",
                label: "Search engine verification",
                widget: "object",
                required: false,
                hint: "Only add codes from your own company Google/Bing account. Anyone whose code is on the site can control its search settings.",
                fields: [
                  { name: "google", label: "Google Search Console code", widget: "string", required: false, hint: "Paste the code (or the whole <meta> tag) from Search Console." },
                  { name: "bing", label: "Bing code", widget: "string", required: false },
                ],
              },
              {
                name: "aiCrawlers",
                label: "Let AI assistants read the site",
                widget: "select",
                options: [{ label: "Allow", value: "allow" }, { label: "Block", value: "block" }],
                default: "allow",
                required: false,
                hint: "Block stops ChatGPT, Claude, Perplexity and similar bots that respect robots.txt. It doesn't affect Google or Bing search, or Google's AI Overviews.",
              },
            ],
          },
        ],
      },
```

In the existing `settings` collection `files`, add after `tags`:

```ts
          {
            name: "authors",
            label: "Authors",
            file: "authors.yml",
            media_folder: "/images/authors",
            public_folder: "/images/blog/authors",
            fields: [
              {
                name: "authors",
                label: "Authors",
                widget: "list",
                summary: "{{fields.name}}",
                fields: [
                  { name: "name", label: "Name", widget: "string", pattern: [`^[\\s\\S]{1,${SEO_RULES.nameMax}}$`, `Up to ${SEO_RULES.nameMax} characters`] },
                  { name: "slug", label: "Web address part", widget: "string", pattern: [RULES.slugPattern.source, "Lowercase letters, numbers and hyphens only, e.g. eoin-smith"], hint: "Never change it once posts use this author." },
                  { name: "role", label: "Role", widget: "string", required: false, hint: "e.g. Site manager" },
                  { name: "bio", label: "Short bio", widget: "text", required: false, pattern: [`^[\\s\\S]{0,${SEO_RULES.bioMax}}$`, `Up to ${SEO_RULES.bioMax} characters`] },
                  { name: "photo", label: "Photo", widget: "image", required: false, choose_url: false },
                  { name: "photoAlt", label: "Describe the photo", widget: "string", required: false },
                  { name: "linkedin", label: "LinkedIn", widget: "string", required: false, pattern: urlPattern(["www.linkedin.com", "linkedin.com"]) },
                ],
              },
            ],
          },
```

In the `tags` list `fields`, append:

```ts
                  { name: "seoTitle", label: "Google title", widget: "string", required: false, pattern: titlePattern(false), hint: "Leave empty to use '<Name>: Blog'." },
                  { name: "seoDescription", label: "Google description", widget: "text", required: false, pattern: lengthPattern(SEO_RULES.description.min, SEO_RULES.description.max, "The description") },
                  { name: "noindex", label: "Hide this topic page from Google", widget: "boolean", default: false, required: false, hint: "Useful while a topic has only one post." },
```

In the `blog` collection `fields`, insert before `draft`:

```ts
          { name: "author", label: "Author", widget: "relation", collection: "settings", file: "authors", value_field: "authors.*.slug", search_fields: ["authors.*.name"], display_fields: ["authors.*.name"], required: false, hint: "Add people in Settings → Authors." },
          { name: "shareImage", label: "Share image (optional)", widget: "image", required: false, choose_url: false, hint: "Replaces the automatic share image." },
          { name: "shareImageAlt", label: "Describe the share image", widget: "string", required: false },
          { name: "noindex", label: "Hide from Google", widget: "boolean", default: false, required: false, hint: "The post stays on the blog for people, but Google won't list it." },
```

- [ ] **Step 4: Run, expect PASS**; regenerate and eyeball: `BLOG_CONTENT_DIR=tests/fixtures/blog npm run blog:prepare && grep -n "seo-pages\|seo-redirects\|authors" public/admin/config.yml | head`.

- [ ] **Step 5: Commit**

```bash
git add scripts/blog/cms-config.ts scripts/blog/cms-config.test.ts
git commit -m "feat(seo): admin portal SEO screens, authors, topic and post SEO fields"
```

---

## Task 15: Editor preview — Google preview, SEO page and redirect previews

**Files:**
- Create: `lib/seo/browser.ts`
- Modify: `scripts/blog/prepare.ts`, `package.json` (devDependency), `.gitignore`, `public/admin/index.html`, `public/admin/preview.js`, `public/admin/preview.css`

- [ ] **Step 1: Browser entry**

```ts
// lib/seo/browser.ts
// Bundled to public/admin/seo-lib.js (window.LidrSeo) for the editor preview.
export { PAGE_PATHS, PAGE_LABELS, SEO_RULES, TITLE_SUFFIX, displayedTitle, charCount } from "./rules";
export { pageFieldIssues, redirectRowIssues, normaliseTarget } from "./validate";
```

- [ ] **Step 2: Bundle in prepare.ts**

Add `"esbuild": "<installed version>"` to `devDependencies` (read the version from `node_modules/esbuild/package.json`; run `npm install` to update the lockfile). In `prepare.ts`, inside `if (!check)`, after writing `config.yml`:

```ts
    await esbuild({
      entryPoints: [join(cwd, "lib/seo/browser.ts")],
      bundle: true,
      format: "iife",
      globalName: "LidrSeo",
      target: "es2019",
      minify: true,
      outfile: join(adminDir, "seo-lib.js"),
      logLevel: "warning",
    });
```

with `import { build as esbuild } from "esbuild";`. Add `/public/admin/seo-lib.js` to `.gitignore`.

- [ ] **Step 3: Load it in the editor**

In `public/admin/index.html` add `<script src="/admin/seo-lib.js"></script>` immediately before `<script src="/admin/preview.js"></script>`.

- [ ] **Step 4: Preview additions** — in `public/admin/preview.js`, before `CMS.registerPreviewTemplate("blog", PostPreview);` add:

```js
  var Seo = window.LidrSeo;
  function googleCard(title, path, description) {
    return h("div", { className: "serp" },
      h("p", { className: "serp-url" }, "lidr.io" + (path === "/" ? "" : path.replace(/\/$/, " › ").replace(/\//g, " › ").replace(/^ › /, ""))),
      h("p", { className: "serp-title" }, title),
      h("p", { className: "serp-desc" }, description || "Google will pick text from the page.")
    );
  }
  function problems(list) {
    return list.length ? h("ul", { className: "problems" }, list.map(function (p, i) { return h("li", { key: i }, p.message); })) : h("p", { className: "ok" }, "No problems found.");
  }
  function pagePreview(key) {
    return createClass({
      render: function () {
        var e = this.props.entry;
        var get = function (k) { var v = e.getIn(["data", k]); return v === undefined || v === null || v === "" ? undefined : v; };
        var o = { title: get("title"), description: get("description"), shareImage: get("shareImage"), shareImageAlt: get("shareImageAlt"), noindex: get("noindex") === true };
        var shown = o.title ? Seo.displayedTitle(o.title, key === "home") : "(current title)";
        return h("div", { className: "seo-preview" },
          h("h2", null, "How " + Seo.PAGE_LABELS[key] + " looks in Google"),
          googleCard(shown, Seo.PAGE_PATHS[key], o.description),
          o.title ? h("p", { className: "count" }, Seo.charCount(shown) + " of " + Seo.SEO_RULES.title.max + " characters as Google shows it") : null,
          o.noindex ? h("p", { className: "notice" }, "Hidden from Google: this page won't appear in search results.") : null,
          problems(Seo.pageFieldIssues(key, o))
        );
      },
    });
  }
  Object.keys(Seo.PAGE_PATHS).forEach(function (key) { CMS.registerPreviewTemplate(key, pagePreview(key)); });
  CMS.registerPreviewTemplate("seo-redirects", createClass({
    render: function () {
      var e = this.props.entry;
      var from = e.getIn(["data", "from"]) || "";
      var to = e.getIn(["data", "to"]) || "";
      var target = Seo.normaliseTarget(to);
      return h("div", { className: "seo-preview" },
        h("h2", null, "Redirect"),
        h("p", null, (from || "/old-page/") + "  →  " + (target || to || "/new-page/")),
        problems(from && to ? Seo.redirectRowIssues(from, to) : []),
        h("p", { className: "hint" }, "Chains, loops and clashes with live pages are checked when the site builds; see lidr.io/admin/seo/.")
      );
    },
  }));
```

In `PostPreview.render`, add after the `h("h1", ...)` line:

```js
        h("p", { className: "address" }, "Web address: lidr.io/blog/" + (entry.get("slug") || "…") + "/ (to change it on a live post, ask Claude to move the post, or a developer)"),
        googleCard(get("title") ? Seo.displayedTitle(get("title"), false) : "Untitled post", "/blog/" + (entry.get("slug") || "") + "/", get("description")),
        get("noindex") ? h("p", { className: "notice" }, "Hidden from Google: the post stays on the blog, but Google won't list it.") : null,
```

Add to `public/admin/preview.css`:

```css
.serp { font-family: Arial, sans-serif; max-width: 600px; margin: 0 0 1rem; }
.serp-url { color: #202124; font-size: 14px; margin: 0; }
.serp-title { color: #1a0dab; font-size: 20px; margin: 2px 0; }
.serp-desc { color: #4d5156; font-size: 14px; margin: 0; }
.seo-preview { padding: 1.5rem; font-family: var(--font-montserrat, sans-serif); }
.problems { color: #b3261e; }
.ok { color: #1e7d32; }
.count, .hint, .address { color: #5b6470; font-size: 0.9rem; }
```

- [ ] **Step 5: Manual check in the editor**

Run `npm run dev`, open `http://localhost:3000/admin/` with Decap's local backend if configured in `docs/blog-setup.md` (follow that doc's local-testing section). Check: SEO: Pages → Pricing shows the Google card and the character count; an 80-character title shows a problem; a redirect `/Old/` shows a problem. Take screenshots for the owner (Task 16).

- [ ] **Step 6: Commit**

```bash
git add lib/seo/browser.ts scripts/blog/prepare.ts package.json package-lock.json .gitignore public/admin/index.html public/admin/preview.js public/admin/preview.css
git commit -m "feat(seo): Google preview and SEO checks in the editor"
```

---

## Task 16: Fixtures, Playwright checks, Phase A release

**Files:**
- Create: `tests/fixtures/blog/seo/pages/pricing.yml`, `tests/fixtures/blog/seo/pages/terms.yml`, `tests/fixtures/blog/seo/redirects/old-features.yml`, `tests/fixtures/blog/seo/redirects/broken-chain.yml`, `tests/fixtures/blog/seo/site.yml`, `tests/fixtures/blog/authors.yml`, `tests/seo.spec.ts`
- Modify: `package.json` (`test:a11y` includes `tests/seo.spec.ts`), one fixture post gains `author: eoin`

- [ ] **Step 1: Fixture content**

```yaml
# tests/fixtures/blog/seo/pages/pricing.yml
title: Pricing for construction teams
description: Simple plans for site teams of every size, with a 14-day free trial and no credit card needed.
```

```yaml
# tests/fixtures/blog/seo/pages/terms.yml
noindex: true
```

```yaml
# tests/fixtures/blog/seo/redirects/old-features.yml
from: /old-features/
to: /features/
note: renamed page
```

```yaml
# tests/fixtures/blog/seo/redirects/broken-chain.yml
from: /older-features/
to: /old-features/
```

```yaml
# tests/fixtures/blog/seo/site.yml
aiCrawlers: block
verification:
  google: abcdefghijklmnopqrstuvwxyz12
profiles:
  x: https://x.com/lidr
```

```yaml
# tests/fixtures/blog/authors.yml
authors:
  - slug: eoin
    name: Eoin Smith
    role: Site manager
```

Add `author: eoin` to the front matter of `tests/fixtures/blog/posts/photo-reports-that-hold-up.md`.

- [ ] **Step 2: Playwright checks**

```ts
// tests/seo.spec.ts
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// Requires `npm run build:fixtures` (tests/fixtures/blog). test:a11y does this.

test("page override: title, description, share title", async ({ page }) => {
  await page.goto("/pricing/");
  await expect(page).toHaveTitle("Pricing for construction teams | Lidr.io");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /Simple plans for site teams/);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Pricing for construction teams - Lidr.io");
});

test("hidden page: noindex and not in the sitemap", async ({ page, request }) => {
  await page.goto("/terms-of-service/");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect(await (await request.get("/sitemap.xml")).text()).not.toContain("/terms-of-service/");
});

test("site settings: verification, profiles, AI bots blocked", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.locator('meta[name="google-site-verification"]')).toHaveAttribute("content", "abcdefghijklmnopqrstuvwxyz12");
  const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
  expect(ld).toContain("https://x.com/lidr");
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toMatch(/User-Agent: GPTBot[\s\S]*Disallow: \//);
});

test("redirects: valid one written, chained one dropped", () => {
  const text = readFileSync("out/_redirects", "utf8");
  expect(text).toContain("/old-features/  /features/  301");
  expect(text).not.toContain("/older-features/");
});

test("post author byline and Person JSON-LD", async ({ page }) => {
  await page.goto("/blog/photo-reports-that-hold-up/");
  await expect(page.getByText("By Eoin Smith, Site manager")).toBeVisible();
  const ld = JSON.parse((await page.locator('script[type="application/ld+json"]').last().textContent())!);
  expect(ld[0].author).toMatchObject({ "@type": "Person", name: "Eoin Smith", jobTitle: "Site manager" });
});

test("build.json exists", async ({ request }) => {
  const b = await (await request.get("/build.json")).json();
  expect(b).toHaveProperty("builtAt");
});
```

Add `tests/seo.spec.ts` to the `test:a11y` script's file list in `package.json`.

- [ ] **Step 3: Run all gates**

```bash
npm run lint && npm run test:unit && npm run test:a11y && npm run test:visual && npm run typecheck:blog-mcp
```

Expected: all pass. If `test:visual` diffs, check whether the byline on the fixture post caused it; update only that snapshot, with the owner's approval of the screenshot.

- [ ] **Step 4: Final safety net against live content**

```bash
BLOG_CONTENT_DIR=/tmp/lidr-blog-live npm run build
npx tsx scripts/seo/head-snapshot.ts compare out /tmp/seo-baseline.json
```

Expected: `seo: no differences`.

- [ ] **Step 5: Screenshots for the owner**

Screenshots of: SEO: Pages → Pricing (with preview), SEO: Redirects → new redirect, SEO: Site settings, Settings → Authors, a post's new fields and Google preview. Send for approval before Step 7.

- [ ] **Step 6: Commit**

```bash
git add tests package.json
git commit -m "test(seo): fixture SEO content and Playwright checks"
```

- [ ] **Step 7: Release Phase A (owner's OK required)**

Ask the owner before merging to `main` (deploys lidr.io). After deploy: `curl -s https://lidr.io/build.json`, check `/robots.txt`, `/sitemap.xml` and one page's head match the pre-release live site (no SEO files exist in content yet).

---

## Task 17 (Phase C): Connector — shared SEO loading

**Files:**
- Modify: `workers/blog-mcp/tsconfig.json`
- Create: `workers/blog-mcp/src/seo.ts`, `workers/blog-mcp/src/seo.test.ts`

- [ ] **Step 1:** In `workers/blog-mcp/tsconfig.json` `include`, add `"../../lib/seo/rules.ts", "../../lib/seo/types.ts", "../../lib/seo/parse.ts", "../../lib/seo/validate.ts", "../../lib/seo/routes.generated.ts"`. Run `npm run typecheck:blog-mcp` → pass (these files have no Node imports).

- [ ] **Step 2: Failing test**

```ts
// workers/blog-mcp/src/seo.test.ts
import { describe, expect, test } from "vitest";
import { loadSeo, newErrors } from "./seo";

const files = new Map<string, string>([
  ["tags.yml", "tags:\n  - slug: site-photos\n    name: Site photos\n"],
  ["posts/a-post.md", "---\ntitle: A post\n---\nBody"],
  ["seo/pages/pricing.yml", "title: Pricing for construction teams\n"],
  ["seo/redirects/old.yml", "from: /old/\nto: /features/\n"],
  ["seo/site.yml", "verification:\n  google: abcdefghijklmnopqrstuvwxyz12\n"],
]);
const gh = {
  async readFile(_r: string, p: string) { return files.get(p) ?? null; },
  async listDir(_r: string, p: string) { return [...files.keys()].filter((k) => k.startsWith(`${p}/`)).map((k) => k.slice(p.length + 1)); },
};

describe("loadSeo", () => {
  test("reads content and validates against posts and topics", async () => {
    const s = await loadSeo(gh, "r");
    expect(s.content.pages.pricing?.title).toBe("Pricing for construction teams");
    expect(s.content.redirects).toHaveLength(1);
    expect(s.ctx.postSlugs).toEqual(["a-post"]);
    expect(s.issues).toEqual([]);
  });
  test("newErrors only reports errors the change introduced", () => {
    const before = [{ severity: "error" as const, message: "old", target: { collection: "seo-pages" as const } }];
    const after = [...before, { severity: "error" as const, message: "new", target: { collection: "seo-pages" as const } }];
    expect(newErrors(before, after).map((i) => i.message)).toEqual(["new"]);
  });
});
```

- [ ] **Step 3: Implement**

```ts
// workers/blog-mcp/src/seo.ts
import { parseTags } from "../../../lib/blog/validate";
import { parseSeoFiles } from "../../../lib/seo/parse";
import { ROUTES } from "../../../lib/seo/routes.generated";
import { PAGE_KEYS } from "../../../lib/seo/rules";
import type { SeoContent, SeoIssue } from "../../../lib/seo/types";
import { validateSeo, type SeoContext } from "../../../lib/seo/validate";
import { parsePostFile } from "../../../lib/blog/validate";

type ReadRepo = { readFile(repo: string, path: string): Promise<string | null>; listDir(repo: string, path: string): Promise<string[]> };

export type LoadedSeo = { files: Record<string, string>; content: SeoContent; ctx: SeoContext; issues: SeoIssue[] };

/** Reads the SEO files and the facts needed to validate them, the way the site build does. */
export async function loadSeo(gh: ReadRepo, repo: string): Promise<LoadedSeo> {
  const files: Record<string, string> = {};
  const read = async (p: string) => {
    const t = await gh.readFile(repo, p);
    if (t !== null) files[p] = t;
  };
  await read("seo/site.yml");
  await read("authors.yml");
  for (const k of PAGE_KEYS) await read(`seo/pages/${k}.yml`);
  for (const f of await gh.listDir(repo, "seo/redirects")) if (/\.ya?ml$/.test(f)) await read(`seo/redirects/${f}`);
  const tags = parseTags((await gh.readFile(repo, "tags.yml")) ?? "").tags;
  const postSlugs: string[] = [];
  const retired: { from: string; to: string }[] = [];
  for (const f of (await gh.listDir(repo, "posts")).filter((x) => x.endsWith(".md"))) {
    const slug = f.replace(/\.md$/, "");
    const raw = await gh.readFile(repo, `posts/${f}`);
    const p = raw ? parsePostFile(raw) : null;
    if (!p?.ok) continue;
    if (typeof p.data.redirectTo === "string" && p.data.redirectTo) retired.push({ from: `/blog/${slug}/`, to: p.data.redirectTo });
    else if (p.data.draft !== true) postSlugs.push(slug);
  }
  const ctx: SeoContext = { routes: ROUTES, postSlugs, topicSlugs: [...tags.keys()], retired };
  const parsed = parseSeoFiles(files);
  const { issues } = validateSeo(parsed.content, ctx);
  return { files, content: parsed.content, ctx, issues: [...parsed.issues, ...issues] };
}

/** Errors present after a change that weren't there before it. */
export function newErrors(before: SeoIssue[], after: SeoIssue[]): SeoIssue[] {
  const old = new Set(before.filter((i) => i.severity === "error").map((i) => i.message));
  return after.filter((i) => i.severity === "error" && !old.has(i.message));
}

/** Validates content after a proposed file change. */
export function checkChange(loaded: LoadedSeo, path: string, text: string | null): SeoIssue[] {
  const files = { ...loaded.files };
  if (text === null) delete files[path];
  else files[path] = text;
  const parsed = parseSeoFiles(files);
  const { issues } = validateSeo(parsed.content, loaded.ctx);
  return newErrors(loaded.issues, [...parsed.issues, ...issues]);
}
```

Note: `GitHub` (the real client) needs a `deleteFile`-capable commit for removing redirects. Check `workers/blog-mcp/src/github.ts` `commit()`: if `FileChange` can't express deletion, add `{ path, delete: true }` support (tree entry with `sha: null`) with a test in `github.test.ts` following its existing commit test.

- [ ] **Step 4: Run, expect PASS**; `npm run typecheck:blog-mcp` passes.

- [ ] **Step 5: Commit**

```bash
git add workers/blog-mcp/tsconfig.json workers/blog-mcp/src/seo.ts workers/blog-mcp/src/seo.test.ts workers/blog-mcp/src/github.ts workers/blog-mcp/src/github.test.ts
git commit -m "feat(blog-mcp): load and validate SEO content like the site build"
```

---

## Task 18 (Phase C): Connector SEO tools

**Files:**
- Modify: `workers/blog-mcp/src/tools.ts`, `workers/blog-mcp/src/tools.test.ts`

- [ ] **Step 1: Failing tests** (add to `tools.test.ts`; reuse `FakeRepo`, `call`, `gh`):

```ts
describe("seo tools", () => {
  test("get_seo redacts verification codes", async () => {
    gh.files.set("seo/site.yml", "verification:\n  google: abcdefghijklmnopqrstuvwxyz12\n");
    const r = await call("get_seo");
    expect(JSON.stringify(r.structured)).not.toContain("abcdefghijklmnopqrstuvwxyz12");
    expect((r.structured as { site: { verification: { google: string } } }).site.verification.google).toBe("set");
  });
  test("update_page_seo saves one file in one commit", async () => {
    const r = await call("update_page_seo", { page: "pricing", title: "Pricing for construction teams" });
    expect(r.isError).toBeFalsy();
    expect(gh.commits).toHaveLength(1);
    expect(gh.files.get("seo/pages/pricing.yml")).toContain("title: Pricing for construction teams");
  });
  test("update_page_seo refuses a too-long title and commits nothing", async () => {
    const r = await call("update_page_seo", { page: "pricing", title: "x".repeat(80) });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("characters as Google shows it");
    expect(gh.commits).toHaveLength(0);
  });
  test("manage_redirects refuses a chain and accepts a direct redirect", async () => {
    await call("manage_redirects", { add: [{ from: "/two/", to: "/features/" }] });
    const bad = await call("manage_redirects", { add: [{ from: "/one/", to: "/two/" }] });
    expect(bad.isError).toBe(true);
    expect(gh.commits).toHaveLength(1);
  });
  test("update_site_seo can't set verification codes", async () => {
    const r = await call("update_site_seo", { verification: { google: "abcdefghijklmnopqrstuvwxyz12" } });
    expect(r.isError).toBe(true);
  });
  test("seo_check lists problems", async () => {
    gh.files.set("seo/redirects/a.yml", "from: /pricing/\nto: /features/\n");
    const r = await call("seo_check");
    expect(r.text).toContain("live page");
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement** — in `tools.ts`, import `stringify` from `yaml`, `loadSeo, checkChange` from `./seo`, `PAGE_KEYS, PAGE_LABELS, AI_BOTS` from `../../../lib/seo/rules`. Add to `TOOL_DEFS`:

```ts
  {
    name: "get_seo",
    title: "Get SEO settings",
    description: "Returns lidr.io's SEO overrides (pages, redirects, site settings, topic SEO, authors) and current problems. Verification codes show only as set/not set.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "seo_check",
    title: "Check SEO settings",
    description: "Runs lidr.io's SEO rules on the saved settings and lists problems (must fix / should fix).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "update_page_seo",
    title: "Update a page's SEO",
    description: "Sets a main page's Google title, Google description or hide-from-Google switch. Empty string clears a field (back to the page's default). Refuses changes that break the SEO rules.",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "string", enum: [...PAGE_KEYS] },
        title: { type: "string", description: "Google title without the ' | Lidr.io' suffix (added automatically except on home)." },
        description: { type: "string", description: "Google description, 50–160 characters." },
        noindex: { type: "boolean", description: "Hide from Google (legal pages, download and delete-account only)." },
      },
      required: ["page"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  {
    name: "manage_redirects",
    title: "Add or remove redirects",
    description: "Adds redirects (old lidr.io address → new lidr.io address) and/or removes them by old address. Refuses loops, chains, live pages and system addresses.",
    inputSchema: {
      type: "object",
      properties: {
        add: { type: "array", items: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, note: { type: "string" } }, required: ["from", "to"], additionalProperties: false } },
        remove: { type: "array", items: { type: "string" }, description: "Old addresses to stop redirecting." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  },
  {
    name: "update_site_seo",
    title: "Update site-wide SEO",
    description: `Sets company profile links and the AI assistants switch (block stops ${AI_BOTS.join(", ")} via robots.txt). Search engine verification codes can only be changed in lidr.io/admin.`,
    inputSchema: {
      type: "object",
      properties: {
        profiles: { type: "object", properties: { linkedin: { type: "string" }, x: { type: "string" }, facebook: { type: "string" }, instagram: { type: "string" } }, additionalProperties: false },
        aiCrawlers: { type: "string", enum: ["allow", "block"] },
        verification: { type: "object", description: "Not allowed here; use lidr.io/admin." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  {
    name: "update_topic_seo",
    title: "Update a topic page's SEO",
    description: "Sets a topic page's Google title, Google description or hide-from-Google switch in tags.yml.",
    inputSchema: {
      type: "object",
      properties: { topic: { type: "string" }, seoTitle: { type: "string" }, seoDescription: { type: "string" }, noindex: { type: "boolean" } },
      required: ["topic"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
```

Handlers (inside `createTools`, added to `handlers`):

```ts
    async get_seo() {
      const s = await loadSeo(gh, repo);
      const v = s.content.site.verification ?? {};
      const site = { ...s.content.site, verification: { google: v.google ? "set" : "not set", bing: v.bing ? "set" : "not set" } };
      const tags = await loadTags();
      const topics = [...tags.values()].map((t) => ({ slug: t.slug, name: t.name, seoTitle: t.seoTitle, seoDescription: t.seoDescription, noindex: t.noindex ?? false }));
      const structured = { pages: s.content.pages, redirects: s.content.redirects.map(({ from, to, note }) => ({ from, to, note })), site, topics, authors: s.content.authors.map((a) => ({ slug: a.slug, name: a.name })), problems: s.issues.map((i) => ({ severity: i.severity, message: i.message })) };
      const text = [
        `Pages with overrides: ${Object.keys(s.content.pages).map((k) => PAGE_LABELS[k as keyof typeof PAGE_LABELS]).join(", ") || "none"}`,
        `Redirects: ${s.content.redirects.length}`,
        `AI assistants: ${s.content.site.aiCrawlers ?? "allow"}`,
        `Problems: ${s.issues.length}`,
      ].join("\n");
      return { text, structured };
    },

    async seo_check() {
      const s = await loadSeo(gh, repo);
      const must = s.issues.filter((i) => i.severity === "error");
      const should = s.issues.filter((i) => i.severity === "warning");
      const lines = [...(must.length ? ["Must fix:", ...must.map((i) => `- ${i.message}`)] : []), ...(should.length ? ["Should fix:", ...should.map((i) => `- ${i.message}`)] : [])];
      return { text: lines.length ? lines.join("\n") : "No SEO problems found.", structured: { mustFix: must.map((i) => i.message), shouldFix: should.map((i) => i.message) } };
    },

    async update_page_seo(args) {
      const page = str(args, "page");
      if (!(PAGE_KEYS as readonly string[]).includes(page)) throw new InputError(`"${page}" isn't a page. Use one of: ${PAGE_KEYS.join(", ")}.`);
      const s = await loadSeo(gh, repo);
      const path = `seo/pages/${page}.yml`;
      const cur = { ...(s.content.pages[page as keyof typeof s.content.pages] ?? {}) } as Record<string, unknown>;
      for (const k of ["title", "description"] as const) if (args[k] !== undefined) {
        const v = str(args, k, false).trim();
        if (v) cur[k] = v;
        else delete cur[k];
      }
      if (args.noindex !== undefined) {
        if (args.noindex === true) cur.noindex = true;
        else delete cur.noindex;
      }
      const text = Object.keys(cur).length ? stringify(cur, { lineWidth: 0 }) : "";
      const errs = checkChange(s, path, text);
      if (errs.length) return { text: `Not saved. ${errs.map((e) => e.message).join(" ")}`, isError: true };
      await rateLimit();
      const { sha } = await gh.commit(repo, [{ path, content: text }], `Update SEO for page "${page}"`);
      return { text: `Saved. ${PAGE_LABELS[page as keyof typeof PAGE_LABELS]} updates on lidr.io in about 3 minutes.`, structured: { page, commit: sha } };
    },

    async manage_redirects(args) {
      const add = Array.isArray(args.add) ? (args.add as Record<string, unknown>[]) : [];
      const remove = Array.isArray(args.remove) ? (args.remove as unknown[]).map(String) : [];
      if (!add.length && !remove.length) throw new InputError('Give "add" and/or "remove".');
      let s = await loadSeo(gh, repo);
      const changes: FileChange[] = [];
      for (const from of remove) {
        const r = s.content.redirects.find((x) => x.from === from);
        if (!r) throw new InputError(`There's no redirect from ${from}.`);
        changes.push({ path: `seo/redirects/${r.id}.yml`, delete: true });
      }
      for (const a of add) {
        const from = str(a, "from").trim();
        const to = str(a, "to").trim();
        const id = from.replace(/^\/|\/$/g, "").replace(/[^a-z0-9]+/g, "-") || "redirect";
        const path = `seo/redirects/${id}.yml`;
        const text = stringify({ from, to, ...(a.note ? { note: str(a, "note") } : {}) }, { lineWidth: 0 });
        const errs = checkChange(s, path, text);
        if (errs.length) return { text: `Not saved. ${errs.map((e) => e.message).join(" ")}`, isError: true };
        changes.push({ path, content: text });
        s = { ...s, files: { ...s.files, [path]: text } };
      }
      await rateLimit();
      const { sha } = await gh.commit(repo, changes, `Update redirects (+${add.length} −${remove.length})`);
      return { text: `Saved. Redirects update on lidr.io in about 3 minutes.`, structured: { added: add.length, removed: remove.length, commit: sha } };
    },

    async update_site_seo(args) {
      if (args.verification !== undefined) throw new InputError("Search engine verification codes can only be changed in lidr.io/admin (SEO: Site settings), for security.");
      const s = await loadSeo(gh, repo);
      const path = "seo/site.yml";
      const doc = parseDocument(s.files[path] ?? "");
      if (args.aiCrawlers !== undefined) doc.set("aiCrawlers", str(args, "aiCrawlers"));
      if (args.profiles && typeof args.profiles === "object") for (const [k, v] of Object.entries(args.profiles as Record<string, unknown>)) {
        if (typeof v !== "string") continue;
        if (v.trim()) doc.setIn(["profiles", k], v.trim());
        else doc.deleteIn(["profiles", k]);
      }
      const text = doc.toString({ lineWidth: 0 });
      const errs = checkChange(s, path, text);
      if (errs.length) return { text: `Not saved. ${errs.map((e) => e.message).join(" ")}`, isError: true };
      await rateLimit();
      const { sha } = await gh.commit(repo, [{ path, content: text }], "Update site SEO settings");
      return { text: "Saved. Live on lidr.io in about 3 minutes.", structured: { commit: sha } };
    },

    async update_topic_seo(args) {
      const topic = str(args, "topic");
      const raw = (await gh.readFile(repo, "tags.yml")) ?? "";
      const doc = parseDocument(raw);
      const list = doc.get("tags") as { items?: { get(k: string): unknown; set(k: string, v: unknown): void; delete(k: string): void }[] } | undefined;
      const item = list?.items?.find((it) => it.get("slug") === topic);
      if (!item) throw new InputError(`There's no topic "${topic}".`);
      for (const k of ["seoTitle", "seoDescription"] as const) if (args[k] !== undefined) {
        const v = str(args, k, false).trim();
        if (v) item.set(k, v);
        else item.delete(k);
      }
      if (args.noindex !== undefined) {
        if (args.noindex === true) item.set("noindex", true);
        else item.delete("noindex");
      }
      const text = doc.toString({ lineWidth: 0 });
      const before = parseTags(raw).problems.map((p) => p.message);
      const added = parseTags(text).problems.filter((p) => !before.includes(p.message));
      if (added.length) return { text: `Not saved. ${added.map((p) => p.message).join(" ")}`, isError: true };
      await rateLimit();
      const { sha } = await gh.commit(repo, [{ path: "tags.yml", content: text }], `Update SEO for topic "${topic}"`);
      return { text: "Saved. Live on lidr.io in about 3 minutes.", structured: { topic, commit: sha } };
    },
```

(`FileChange` gains the `delete: true` variant from Task 17. The rate limit is shared with publishing, by design.)

- [ ] **Step 4: Run, expect PASS**; `npm run typecheck:blog-mcp` passes.

- [ ] **Step 5: Commit**

```bash
git add workers/blog-mcp/src/tools.ts workers/blog-mcp/src/tools.test.ts
git commit -m "feat(blog-mcp): SEO tools (read, check, pages, redirects, site, topics)"
```

---

## Task 19 (Phase C): Post SEO, authors in existing tools, `move_post`

**Files:**
- Modify: `workers/blog-mcp/src/content.ts`, `workers/blog-mcp/src/content.test.ts`, `workers/blog-mcp/src/tools.ts`, `workers/blog-mcp/src/tools.test.ts`

- [ ] **Step 1: Failing tests** (in `tools.test.ts`):

```ts
describe("post SEO and moves", () => {
  beforeEach(() => gh.files.set("authors.yml", "authors:\n  - slug: eoin\n    name: Eoin Smith\n"));
  test("publish_post accepts a known author and rejects an unknown one", async () => {
    expect((await call("publish_post", { ...DRAFT, author: "eoin" })).isError).toBeFalsy();
    expect(gh.files.get(`posts/${SLUG}.md`)).toContain("author: eoin");
    const bad = await call("publish_post", { ...DRAFT, slug: "other-post", author: "nobody" });
    expect(bad.isError).toBe(true);
  });
  test("get_blog_context lists authors", async () => {
    expect((await call("get_blog_context")).text).toContain("Eoin Smith (eoin)");
  });
  test("update_post_seo sets author and hide-from-Google without touching the text", async () => {
    await call("publish_post", DRAFT);
    const r = await call("update_post_seo", { slug: SLUG, author: "eoin", noindex: true });
    expect(r.isError).toBeFalsy();
    const raw = gh.files.get(`posts/${SLUG}.md`) as string;
    expect(raw).toContain("author: eoin");
    expect(raw).toContain("noindex: true");
    expect(raw).toContain(BODY.split("\n")[0]);
  });
  test("move_post writes the new post and a retire record in one commit", async () => {
    await call("publish_post", DRAFT);
    const n = gh.commits.length;
    const r = await call("move_post", { slug: SLUG, new_slug: "snagging-photos" });
    expect(r.isError).toBeFalsy();
    expect(gh.commits).toHaveLength(n + 1);
    expect(gh.files.get("posts/snagging-photos.md")).toContain("title: Snagging photos");
    expect(parsePostFile(gh.files.get(`posts/${SLUG}.md`) as string)).toMatchObject({ ok: true, data: expect.objectContaining({ redirectTo: "/blog/snagging-photos/" }) });
  });
  test("move_post refuses an existing target", async () => {
    await call("publish_post", DRAFT);
    await call("publish_post", { ...DRAFT, slug: "taken" });
    expect((await call("move_post", { slug: SLUG, new_slug: "taken" })).isError).toBe(true);
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**
  - `content.ts`: `Draft` gains `author?: string`; `buildPostFile` writes `if (d.author) data.author = d.author;` after `tags`. `checkDraft` ctx gains `authors?: Set<string>`; after `validatePost`, if `d.author && ctx.authors && !ctx.authors.has(d.author)` push a **hard** problem `{ level: "hard", field: "author", message: \`"${d.author}" isn't in the author list. Use one from get_blog_context.\` }` (hard in the connector so Claude fixes it; the site build treats it as soft).
  - `tools.ts`:
    - `draftProps` gains `author: { type: "string", description: "Optional author web-address part from get_blog_context." }`; `readDraft` sets `author: str(args, "author", false) || undefined`.
    - Add `async function loadAuthors(): Promise<Map<string, string>>` reading `authors.yml` via `parseSeoFiles({ "authors.yml": raw })` + `validateAuthors`, returning slug → name.
    - `check_post` and `publish_post` pass `authors: new Set((await loadAuthors()).keys())` to `checkDraft`.
    - `get_blog_context`: add `authors` to `structured` and a line `Authors: Name (slug), …` to `text`.
    - `knownImages`: also list `images/<folder>` for every `/images/blog/<folder>/` path referenced in the draft, so a moved post's photos (still in the old folder) are known.
    - New tool defs `update_post_seo` (`slug`, `author?`, `shareImage?`, `shareImageAlt?`, `noindex?`) and `move_post` (`slug`, `new_slug`), and handlers:

```ts
    async update_post_seo(args) {
      const slug = str(args, "slug");
      if (!isValidSlug(slug)) throw new InputError(`"${slug}" isn't a post address.`);
      const raw = await gh.readFile(repo, postRepoPath(slug));
      if (raw === null) return { text: `There's no post at ${site}/blog/${slug}/.`, isError: true };
      const lines = raw.replace(/^\uFEFF/, "").split(/\r\n|\n/);
      const close = lines.findIndex((l, i) => i > 0 && l.trimEnd() === "---");
      if (lines[0].trimEnd() !== "---" || close === -1) return { text: "That post's settings block can't be read. Open it in lidr.io/admin instead.", isError: true };
      const doc = parseDocument(lines.slice(1, close).join("\n"));
      if (args.author !== undefined) {
        const a = str(args, "author", false).trim();
        if (a && !(await loadAuthors()).has(a)) throw new InputError(`"${a}" isn't in the author list. Use one from get_blog_context.`);
        if (a) doc.set("author", a);
        else doc.delete("author");
      }
      for (const k of ["shareImage", "shareImageAlt"] as const) if (args[k] !== undefined) {
        const v = str(args, k, false).trim();
        if (v) doc.set(k, v);
        else doc.delete(k);
      }
      if (args.noindex !== undefined) doc.set("noindex", args.noindex === true);
      if (doc.get("shareImage") && !doc.get("shareImageAlt")) throw new InputError("A share image needs shareImageAlt (what the photo shows).");
      await rateLimit();
      const content = `---\n${doc.toString({ lineWidth: 0 })}---\n${lines.slice(close + 1).join("\n")}`;
      const { sha } = await gh.commit(repo, [{ path: postRepoPath(slug), content }], `Update SEO for blog post "${slug}"`);
      return { text: `Saved. ${site}/blog/${slug}/ updates in about 3 minutes.`, structured: { slug, commit: sha } };
    },

    async move_post(args) {
      const slug = str(args, "slug");
      const to = str(args, "new_slug");
      if (!isValidSlug(slug) || !isValidSlug(to)) throw new InputError("Both addresses must be lowercase words joined by hyphens, e.g. snagging-photos.");
      if (slug === to) throw new InputError("The new address is the same as the old one.");
      const raw = await gh.readFile(repo, postRepoPath(slug));
      if (raw === null) return { text: `There's no post at ${site}/blog/${slug}/.`, isError: true };
      if ((await gh.readFile(repo, postRepoPath(to))) !== null) return { text: `${site}/blog/${to}/ is already taken. Pick another address.`, isError: true };
      const p = parsePostFile(raw);
      if (!p.ok || p.data.draft === true || p.data.redirectTo) return { text: "Only a live post can be moved.", isError: true };
      const lines = raw.replace(/^\uFEFF/, "").split(/\r\n|\n/);
      const close = lines.findIndex((l, i) => i > 0 && l.trimEnd() === "---");
      const doc = parseDocument(lines.slice(1, close).join("\n"));
      doc.set("redirectTo", `/blog/${to}/`);
      const retired = `---\n${doc.toString({ lineWidth: 0 })}---\n${lines.slice(close + 1).join("\n")}`;
      await rateLimit();
      const { sha } = await gh.commit(repo, [{ path: postRepoPath(to), content: raw }, { path: postRepoPath(slug), content: retired }], `Move blog post "${slug}" to "${to}"`);
      return { text: `Moved: ${site}/blog/${to}/ is live in about 3 minutes, and ${site}/blog/${slug}/ will redirect there.`, structured: { from: slug, to, commit: sha } };
    },
```

- [ ] **Step 4: Run, expect PASS**; typecheck passes.

- [ ] **Step 5: Commit**

```bash
git add workers/blog-mcp/src
git commit -m "feat(blog-mcp): authors, post SEO and safe post moves"
```

---

## Task 20 (Phase C): Runbook and deploy

**Files:** Modify `docs/blog-setup.md`.

- [ ] **Step 1:** Add a "SEO from Claude" section: the new tools, that verification codes and pricing are admin-only, that every save is one commit and checked first, and how to undo (revert the commit in `lidr-blog`).
- [ ] **Step 2:** Commit `docs(blog-mcp): SEO tools runbook`.
- [ ] **Step 3: Deploy (owner's OK required).** Follow the existing deploy section of `docs/blog-setup.md` for `workers/blog-mcp` (wrangler). After deploy, in Claude.ai with the Lidr Blog connector: `get_seo`, then `seo_check`. Expected: no errors; verification shows as set/not set.

---

## Task 21 (Phase B): Report data

**Files:**
- Create: `lib/seo/report.ts`, `lib/seo/report.test.ts`
- Modify: `scripts/blog/prepare.ts`, `.gitignore`

- [ ] **Step 1: Failing test**

```ts
// lib/seo/report.test.ts
import { describe, expect, test } from "vitest";
import { EMPTY_BLOG, type BuiltPost } from "../blog/types";
import { buildSeoReport } from "./report";
import { EMPTY_SEO } from "./types";

const post = (slug: string, title: string, extra: Partial<BuiltPost> = {}): BuiltPost => ({ slug, title, description: "d".repeat(80), date: "2027-02-01", tags: [], html: "", readingMinutes: 1, related: [], ogImage: "/x.png", source: "current", ...extra });

describe("buildSeoReport", () => {
  test("groups issues with Fix links", () => {
    const r = buildSeoReport({
      seo: EMPTY_SEO,
      issues: [{ severity: "error", message: "Bad title", target: { collection: "seo-pages", entry: "pricing", field: "title" } }],
      blog: EMPTY_BLOG,
      now: "2026-12-30T12:00:00Z",
    });
    expect(r.mustFix).toEqual([{ message: "Bad title", fix: "/admin/#/collections/seo-pages/entries/pricing" }]);
  });
  test("flags default text that is too long, duplicate titles, missing authors and hidden items", () => {
    const r = buildSeoReport({
      seo: { ...EMPTY_SEO, pages: { terms: { noindex: true } } },
      issues: [],
      blog: { ...EMPTY_BLOG, posts: [post("a", "Same"), post("b", "Same", { noindex: true })], tags: [{ slug: "t", name: "T", description: "", count: 1 }] },
      now: "2026-12-30T12:00:00Z",
    });
    expect(r.shouldFix.some((x) => x.message.includes("Home"))).toBe(true); // Home's default title is 61 characters
    expect(r.shouldFix.some((x) => x.message.includes("same title"))).toBe(true);
    expect(r.shouldFix.some((x) => x.message.includes("no author"))).toBe(true);
    expect(r.hidden.map((x) => x.message)).toEqual(expect.arrayContaining([expect.stringContaining("Terms of service"), expect.stringContaining("/blog/b/")]));
    expect(r.info.some((x) => x.message.includes("only one post"))).toBe(true);
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**

```ts
// lib/seo/report.ts
import type { BlogData } from "../blog/types";
import { defaultText } from "./defaults";
import { PAGE_KEYS, PAGE_LABELS, PAGE_PATHS, SEO_RULES, charCount, displayedTitle } from "./rules";
import type { SeoData, SeoIssue } from "./types";

export type ReportRow = { message: string; fix?: string };
export type SeoReport = {
  generatedAt: string;
  contentCommit: string | null;
  mustFix: ReportRow[];
  shouldFix: ReportRow[];
  info: ReportRow[];
  hidden: ReportRow[];
  redirects: { from: string; to: string }[];
  aiCrawlers: "allow" | "block";
  verification: { google: boolean; bing: boolean };
};

const ADMIN = "/admin/#/collections";
export function fixLink(t: SeoIssue["target"]): string | undefined {
  if (!t.entry) return `${ADMIN}/${t.collection}`;
  return `${ADMIN}/${t.collection}/entries/${t.entry}`;
}

export function buildSeoReport(input: { seo: SeoData; issues: SeoIssue[]; blog: BlogData; now: string }): SeoReport {
  const { seo, blog } = input;
  const mustFix = input.issues.filter((i) => i.severity === "error").map((i) => ({ message: i.message, fix: fixLink(i.target) }));
  const shouldFix: ReportRow[] = input.issues.filter((i) => i.severity === "warning").map((i) => ({ message: i.message, fix: fixLink(i.target) }));
  const info: ReportRow[] = [];
  const hidden: ReportRow[] = [];
  const titles = new Map<string, string[]>();
  const noteTitle = (t: string, where: string) => titles.set(t.toLowerCase(), [...(titles.get(t.toLowerCase()) ?? []), where]);

  for (const key of PAGE_KEYS) {
    const o = seo.pages[key] ?? {};
    const d = defaultText(key);
    const title = o.title ?? d.title;
    const description = o.description ?? d.description;
    const fix = `${ADMIN}/seo-pages/entries/${key}`;
    const label = PAGE_LABELS[key];
    if (title) {
      const shown = displayedTitle(title, key === "home");
      const n = charCount(shown);
      if (n > SEO_RULES.title.max || n < SEO_RULES.title.min) shouldFix.push({ message: `${label}: the Google title is ${n} characters as Google shows it (aim for ${SEO_RULES.title.min}–${SEO_RULES.title.max}).`, fix });
      noteTitle(shown, label);
    } else if (key !== "download") shouldFix.push({ message: `${label} has no Google title.`, fix });
    if (description) {
      const n = charCount(description);
      if (n > SEO_RULES.description.max || n < SEO_RULES.description.min) shouldFix.push({ message: `${label}: the Google description is ${n} characters (aim for ${SEO_RULES.description.min}–${SEO_RULES.description.max}).`, fix });
    } else if (key !== "download") shouldFix.push({ message: `${label} has no Google description.`, fix });
    if (o.noindex) hidden.push({ message: `${label} (${PAGE_PATHS[key]}) is hidden from Google.`, fix });
    if (!o.shareImage && !seo.site.defaultShareImage) info.push({ message: `${label} has no share image, and there's no site default.`, fix });
  }
  for (const p of blog.posts) {
    const fix = `${ADMIN}/blog/entries/${p.slug}`;
    noteTitle(displayedTitle(p.title, false), `/blog/${p.slug}/`);
    if (!p.author && p.date >= SEO_RULES.authorExpectedFrom) shouldFix.push({ message: `/blog/${p.slug}/ has no author.`, fix });
    if (p.noindex) hidden.push({ message: `/blog/${p.slug}/ is hidden from Google.`, fix });
  }
  for (const t of blog.tags) {
    const fix = `${ADMIN}/settings/entries/tags`;
    if (t.noindex) hidden.push({ message: `Topic "${t.name}" (/blog/tag/${t.slug}/) is hidden from Google.`, fix });
    else if (t.count === 1) info.push({ message: `Topic "${t.name}" has only one post. Consider hiding its page from Google until it has more.`, fix });
  }
  for (const where of titles.values()) if (where.length > 1) shouldFix.push({ message: `These have the same title in Google: ${where.join(", ")}. Give each its own title.` });

  return {
    generatedAt: input.now,
    contentCommit: seo.contentCommit,
    mustFix,
    shouldFix,
    info,
    hidden,
    redirects: seo.redirects,
    aiCrawlers: seo.site.aiCrawlers ?? "allow",
    verification: { google: !!seo.site.verification?.google, bing: !!seo.site.verification?.bing },
  };
}
```

- [ ] **Step 4: Write the report in prepare.ts** — inside `if (!check)`:

```ts
    mkdirSync(join(adminDir, "seo"), { recursive: true });
    writeFileSync(join(adminDir, "seo", "report.json"), JSON.stringify(buildSeoReport({ seo: seoResult.seo, issues: seoIssues, blog: data, now: new Date().toISOString() })));
```

(import `buildSeoReport` from `../../lib/seo/report`). Add `/public/admin/seo/report.json` to `.gitignore`.

- [ ] **Step 5: Run, expect PASS**; commit:

```bash
git add lib/seo/report.ts lib/seo/report.test.ts scripts/blog/prepare.ts .gitignore
git commit -m "feat(seo): build-time SEO report data"
```

---

## Task 22 (Phase B): Report page with live status

**Files:**
- Create: `public/admin/seo/index.html`, `public/admin/seo/report.js`, `public/admin/seo/report.css`, `tests/seo-report.spec.ts`
- Modify: `package.json` (`test:a11y` includes `tests/seo-report.spec.ts`)

- [ ] **Step 1: Page**

```html
<!-- public/admin/seo/index.html -->
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>Lidr.io SEO report</title>
    <link rel="icon" href="/favicon-32x32.png" />
    <link rel="stylesheet" href="/admin/seo/report.css" />
  </head>
  <body>
    <main>
      <h1>SEO report</h1>
      <p><a href="/admin/">Open the admin portal</a></p>
      <section aria-labelledby="status-h"><h2 id="status-h">Is my change live?</h2><p id="status">Checking…</p></section>
      <section aria-labelledby="must-h"><h2 id="must-h">Must fix</h2><ul id="must"></ul></section>
      <section aria-labelledby="should-h"><h2 id="should-h">Should fix</h2><ul id="should"></ul></section>
      <section aria-labelledby="hidden-h"><h2 id="hidden-h">Hidden from Google</h2><ul id="hidden"></ul></section>
      <section aria-labelledby="info-h"><h2 id="info-h">Good to know</h2><ul id="info"></ul></section>
      <section aria-labelledby="redir-h"><h2 id="redir-h">Redirects</h2><ul id="redirects"></ul></section>
      <section aria-labelledby="site-h"><h2 id="site-h">Site settings</h2><ul id="site"></ul></section>
    </main>
    <script src="/admin/seo/report.js"></script>
  </body>
</html>
```

- [ ] **Step 2: Script** (plain JS, same-origin and api.github.com only, matching the `/admin/*` CSP):

```js
// public/admin/seo/report.js
(function () {
  var REPO = "lidradmin/lidr-blog";
  var BUILDING_MS = 10 * 60 * 1000;
  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text) e.textContent = text;
    return e;
  }
  function rows(id, list, empty) {
    var ul = document.getElementById(id);
    if (!list.length) { ul.appendChild(el("li", { class: "empty" }, empty)); return; }
    list.forEach(function (r) {
      var li = el("li", null, r.message + " ");
      if (r.fix) li.appendChild(el("a", { href: r.fix }, "Fix"));
      ul.appendChild(li);
    });
  }
  function getJson(url) { return fetch(url, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error(url); return r.json(); }); }

  getJson("/admin/seo/report.json").then(function (rep) {
    rows("must", rep.mustFix, "Nothing to fix.");
    rows("should", rep.shouldFix, "Nothing to improve.");
    rows("hidden", rep.hidden, "Nothing is hidden from Google.");
    rows("info", rep.info, "Nothing to add.");
    var ul = document.getElementById("redirects");
    if (!rep.redirects.length) ul.appendChild(el("li", { class: "empty" }, "No redirects."));
    rep.redirects.forEach(function (r) {
      var li = el("li", null, r.from + " → " + r.to + " ");
      li.appendChild(el("a", { href: r.from, target: "_blank", rel: "noopener" }, "Test"));
      ul.appendChild(li);
    });
    var site = document.getElementById("site");
    site.appendChild(el("li", null, "AI assistants: " + (rep.aiCrawlers === "block" ? "blocked" : "allowed")));
    site.appendChild(el("li", null, "Google Search Console code: " + (rep.verification.google ? "set" : "not set")));
    site.appendChild(el("li", null, "Bing code: " + (rep.verification.bing ? "set" : "not set")));
  }).catch(function () { document.getElementById("must").appendChild(el("li", null, "The report couldn't be loaded. Try again in a minute.")); });

  Promise.all([getJson("/build.json"), getJson("https://api.github.com/repos/" + REPO + "/commits/main")]).then(function (res) {
    var built = res[0];
    var latest = res[1];
    var status = document.getElementById("status");
    var when = new Date(latest.commit.committer.date).getTime();
    var msg = latest.commit.message.split("\n")[0];
    if (built.contentCommit === latest.sha) {
      status.textContent = "Live: the latest change (\u201c" + msg + "\u201d) is on lidr.io.";
      status.className = "live";
    } else if (Date.now() - when < BUILDING_MS) {
      status.textContent = "Building: \u201c" + msg + "\u201d is being published. Check again in a few minutes.";
      status.className = "building";
    } else {
      status.textContent = "Not live yet: \u201c" + msg + "\u201d was saved over 10 minutes ago but isn't on lidr.io. Tell a developer.";
      status.className = "stuck";
    }
  }).catch(function () { document.getElementById("status").textContent = "Live status couldn't be checked right now."; });
})();
```

- [ ] **Step 3: Styles** — `public/admin/seo/report.css`: system font, `max-width: 60rem; margin: 2rem auto; padding: 0 1rem`, `.live { color: #1e7d32 } .building { color: #8a5a00 } .stuck { color: #b3261e }`, `li { margin: 0.4rem 0 }`, `.empty { color: #5b6470 }`, visible focus outlines on links.

- [ ] **Step 4: Playwright test**

```ts
// tests/seo-report.spec.ts
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test("SEO report lists fixture problems with Fix links and live status", async ({ page }) => {
  const build = JSON.parse(readFileSync("out/build.json", "utf8"));
  await page.route("https://api.github.com/**", (route) =>
    route.fulfill({ json: { sha: build.contentCommit ?? "x", commit: { message: "Update page", committer: { date: new Date().toISOString() } } } })
  );
  await page.goto("/admin/seo/");
  await expect(page.locator("#must li").first()).toContainText("/older-features/");
  await expect(page.locator("#must a").first()).toHaveAttribute("href", /\/admin\/#\/collections\/seo-redirects\/entries\/broken-chain/);
  await expect(page.locator("#hidden")).toContainText("Terms of service");
  await expect(page.locator("#status")).toContainText(build.contentCommit ? "Live" : "Building");
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
```

Add it to `test:a11y` in `package.json`. Run `npm run test:a11y` → pass.

- [ ] **Step 5: Screenshot for the owner**, then commit:

```bash
git add public/admin/seo tests/seo-report.spec.ts package.json
git commit -m "feat(seo): SEO report page with live status"
```

- [ ] **Step 6: Release Phase B (owner's OK required).** After deploy, open `https://lidr.io/admin/seo/` and confirm it loads, shows "Live", and that `curl -sI https://lidr.io/admin/seo/` returns the `/admin/*` CSP and `X-Robots-Tag: noindex, nofollow`.

---

## Self-review notes (done while writing)

- **Spec coverage:** pages (Tasks 6, 8), redirects (4, 12), site settings (9), authors (4, 10, 14), topics (11), post fields (10), editor (14, 15), problem policy (7), strict connector writes (17–19), verification admin-only (18), move_post (19), report + live status (12, 21, 22), safety net (1, 8–12, 16), check.yml (13). Deferred items are not implemented.
- **Known deviations from the spec** are listed at the top.
- **Types used across tasks:** `SeoData`, `SeoIssue`, `PageOverride`, `Author` (Task 2); `validateSeo`/`validateAuthors`/`pageFieldIssues`/`redirectRowIssues`/`normaliseTarget` (Task 4); `applyPageSeo` (Task 6); `buildSeoData`/`seoProblems` (Task 7); `BuiltPost.author/share/noindex` (Task 10); `TagDef.seoTitle/seoDescription/noindex` (Task 11); `FileChange` `delete` variant (Task 17) used in Task 18.
