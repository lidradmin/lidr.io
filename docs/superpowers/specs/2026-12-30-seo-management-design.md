# SEO management for non-technical editors — design

**Date:** 2026-12-30 · **Revision:** 2 (after senior review) · **Status:** awaiting written-spec review

## 1. Goal

Let anyone on the team manage lidr.io's SEO without touching code, using three
tools that share one set of files and one validator:

| | Tool | Role |
|---|---|---|
| **A** | Admin portal (Decap CMS at `/admin/`) | **Edit**: forms, Google preview, one-click Publish |
| **B** | SEO report (`/admin/seo/`) | **Check**: is my change live, and what needs fixing |
| **C** | Lidr Blog Claude connector (`mcp.lidr.io`) | **Ask**: make or review SEO changes by chatting with Claude |

Today blog posts already have a Google title, description, automatic share
image, BlogPosting JSON-LD, canonical, sitemap entry and retire-with-redirect
(`redirectTo`, `getRetiredSlugs()`). Everything else (main-page titles and
descriptions, share text, redirects, robots, verification, the Organization /
WebSite / SoftwareApplication JSON-LD in `app/layout.tsx`) is hard-coded.

## 2. Decisions

| Question | Decision |
|---|---|
| Scope (v1) | Main pages' Google text and share image; redirects; site settings (default share image, company profiles, verification codes, AI crawler switch); topic and blog-home SEO; per-post hide, share image, author, Google preview; moving a post safely (connector only); build-time SEO report with live status. |
| Deferred | Focus keyword checklist; separate social title/description; editable pricing data; Search Console data; in-report editing. |
| Not exposed | `meta keywords`; sitemap priority/frequency; raw robots.txt; per-post canonical; FAQ markup. |
| Problem policy | **Same as the blog** (blog design §4, §8): an invalid entry never breaks the build. It is ignored (the page keeps its default, the redirect is skipped), the rest publishes, and the author is told. `BLOG_STRICT=1` (CI, tests) turns problems into errors. |
| Where checks are strict | In the editor (field rules) and in the connector (a write with errors commits nothing). The build degrades; it never blocks other people's publishing. |
| Source of truth for defaults | Code (`lib/seo/defaults.ts`). Content files hold **only overrides**. No seeding. |
| Pricing structured data | Stays generated from code, next to the prices the Pricing page shows. Not editable. No `aggregateRating`. |
| Sensitive settings | Verification codes and authors are editable in A only, never through the connector. |

## 3. Editor experience (A)

A new **SEO** item in the admin sidebar.

### 3.1 SEO → Pages
One entry per page key: `home`, `about`, `features`, `pricing`, `contact`,
`download`, `blog` (`/blog/`), `privacy`, `gdpr`, `terms`, `fair-use`,
`complaints`, `delete-account`.

| Field | Rules |
|---|---|
| Google title | The counter counts the **full displayed title** including the " - Lidr.io" suffix (no suffix on Home); 15–60 displayed chars. |
| Google description | 50–160 chars. |
| Share image + alt text | Optional; falls back to the site default share image. Alt required with an image. |
| Hide from Google | Offered only on legal pages, `download` and `delete-account`. `home`, `about`, `features`, `pricing`, `contact`, `blog` cannot be hidden (the generated form omits the switch; the validator rejects it anyway). |

- Each field's hint shows the live default, generated from
  `lib/seo/defaults.ts` when `prepare.ts` writes the Decap config:
  "Currently: Pricing - Lidr.io". Empty field = default.
- Preview pane: a Google result (title, address, description) and a share card.

### 3.2 SEO → Redirects
One entry per redirect: **Old address**, **New address**, optional **Note**.
- Field rules: lidr.io paths only (`/old-page/`), lowercase; the new address may
  also be `https://lidr.io/...`. No external destinations.
- The preview pane runs the shared validator over all redirects and warns about
  chains (suggesting the direct target), loops, duplicates and live-page clashes
  before Publish.
- Never allowed (validator): `/`, `/admin*`, `/blog/`, `/sitemap.xml`,
  `/robots.txt`, `/build.json`, `/.well-known/*` as old addresses; an old
  address that is a live page, live post or topic page.

### 3.3 SEO → Site settings
- Default share image + alt text.
- Company profiles: LinkedIn, X, Facebook, Instagram URLs (feed `sameAs` in the
  existing Organization JSON-LD; https URLs on those domains only).
- Verification codes: Google Search Console, Bing. Code only (a pasted full
  `<meta>` tag is reduced to the code), format-checked. Hint: "Only add codes
  from your own company Google/Bing account. Anyone whose code is on the site
  can control its search settings."
- **AI assistants** switch (default: allow, as today). Block adds
  `Disallow: /` for GPTBot, ChatGPT-User, OAI-SearchBot, ClaudeBot, Claude-User,
  anthropic-ai, PerplexityBot, CCBot, Google-Extended. Hint states the limits:
  "Doesn't affect Google or Bing search, or Google's AI Overviews. Only stops
  bots that respect robots.txt."

### 3.4 Settings → Authors (new), Settings → Topics (extended)
- **Authors** (`authors.yml`): slug, name, role, bio (≤ 300 chars), optional
  photo + alt, optional LinkedIn URL.
- **Topics** (`tags.yml`): each topic gains Google title, Google description,
  Hide from Google.

### 3.5 Blog posts (existing editor, new fields)
| Field | Behaviour |
|---|---|
| Author | Pick from Authors. Expected for posts dated on/after the release date (problem if missing: post publishes without a byline and the author is told). |
| Share image + alt | Optional; replaces the generated share image. |
| Hide from Google | Post stays reachable and listed on the blog for people; gets `noindex` (keeps its canonical), leaves the sitemap and RSS. |
| Web address | Shown **read-only** with the hint "To change a live post's address, ask Claude ('move this post to …') or a developer — it keeps old links working." |
| Google preview | In the preview pane. |

## 4. How it works

### 4.1 Content files (`lidradmin/lidr-blog`)
| Path | Decap type | Contents |
|---|---|---|
| `seo/pages/<key>.yml` | folder collection, create off, fixed keys | Overrides for one page |
| `seo/redirects/<id>.yml` | folder collection | `from`, `to`, `note?` |
| `seo/site.yml` | file | Default share image, profiles, verification, `aiCrawlers` |
| `authors.yml` | file (Settings) | Authors |
| `tags.yml` | file (existing) | + `seoTitle?`, `seoDescription?`, `noindex?` per topic |
| `posts/*.md` | existing | + `author?`, `shareImage?`, `shareImageAlt?`, `noindex?` |

One file per page and per redirect keeps concurrent edits from conflicting and
makes the history readable. Every file and field is optional.

### 4.2 Shared code (`lib/seo/`)
| Module | Purpose |
|---|---|
| `rules.ts` | Every limit, pattern, protected path, hideable page, verification format, AI bot list |
| `defaults.ts` | Today's per-page title, description and share image, moved out of `app/*/page.tsx` |
| `routes.generated.ts` | Checked-in list of live page paths, written by a script from `app/`; a unit test fails if it drifts |
| `validate.ts` | `validateSeo(content, { routes, posts, topics }) → issue[]`; pure, no Node APIs. Issue = `severity`, plain-English `message` naming the field, `target` (collection, entry, field) |
| `page-seo.ts` | `getPageSeo(key): Metadata` merging defaults with valid overrides |

How each consumer gets it:
- **Build:** imported directly.
- **Decap preview** (`public/admin/preview.js` is plain JS today): `prepare.ts`
  bundles `lib/seo/validate.ts` + `rules.ts` with esbuild into
  `public/admin/seo-lib.js` (self-hosted, allowed by the `/admin/*` CSP).
- **Connector:** imported into `workers/blog-mcp` (covered by
  `typecheck:blog-mcp`); routes come from `routes.generated.ts`.

### 4.3 Build
- `scripts/blog/prepare.ts` reads the SEO files into `.blog/data.json`, runs
  `validateSeo`, **drops invalid entries** (fallback to defaults), and records
  issues in `.blog/report.json`. `BLOG_STRICT=1` fails instead.
- Each `app/*/page.tsx` uses `export const metadata = getPageSeo("<key>")`.
  Canonical URLs are unchanged.
- `app/layout.tsx`: verification codes via `metadata.verification`; default
  share image; the **existing** JSON-LD graph is kept and extended (profiles
  into Organization `sameAs`), never duplicated. SoftwareApplication stays as
  code.
- `app/robots.ts`: AI-bot rules when blocked; `disallow: /admin/` kept.
- `app/sitemap.ts`: drops hidden pages, posts and topics.
- Blog: author byline + Person JSON-LD (`author` in BlogPosting), share-image
  override, `noindex`; topic SEO fields; blog home from `seo/pages/blog.yml`.
- `scripts/blog/finalize.ts`: appends `seo/redirects` after the existing lines
  (hand-written `public/_redirects`, retired posts), each written with and
  without the trailing slash as today. Over 1,900 total redirects → extra ones
  are dropped and reported (Cloudflare Pages limit: 2,000 static).
- New `out/build.json`: `{ contentCommit, siteCommit, builtAt }`.

### 4.4 Telling the author
- The existing `lidr-blog/.github/workflows/check.yml` (runs on every content
  push) gains the SEO checks, so problems reach the author the same way post
  problems do today.
- The SEO report (§4.6) shows live status.

### 4.5 Claude connector (C)
Added to `workers/blog-mcp` (existing: `get_blog_context`, `get_post`,
`check_post`, `publish_post`, `hide_post`, `start_photo_upload`). Same GitHub App
sign-in; each save is one commit.

| Tool | Does |
|---|---|
| `get_seo` | Pages, redirects, site settings (verification codes redacted to "set"/"not set"), topic SEO, authors list |
| `update_page_seo` | One page's overrides |
| `manage_redirects` | Add or remove redirects |
| `update_site_seo` | Default share image, profiles, AI switch. **Not** verification codes. |
| `update_topic_seo` | One topic's SEO fields |
| `update_post_seo` | A post's author (existing author only), share image, hide flag |
| `move_post` | In **one commit**: writes `posts/<new>.md` with the post's content and turns `posts/<old>.md` into the existing retire record (`redirectTo: /blog/<new>/`), so the old URL keeps working through the blog's own retire mechanism. Images stay where they are (their URLs don't change). Refuses if `<new>` exists, `<old>` is not live, or `<new>` breaks the slug rules |
| `seo_check` | Runs `validateSeo` on the current content and returns issues |

- Every write validates the would-be content first; any error → no commit, the
  errors go back to Claude.
- Existing tools updated: `publish_post` and `check_post` accept `author` and
  apply the new checks; `get_blog_context` lists authors.
- Everything read from content is returned as data, as today (prompt-injection
  stance unchanged).

### 4.6 SEO report (B)
A static page at `/admin/seo/`, built from `.blog/report.json` at build time
(no login, no GitHub token in the browser). `noindex`, under the existing
`/admin/*` CSP and robots disallow; only self-hosted scripts.
- **Live status:** reads `/build.json` and the latest `lidr-blog` commit
  (public GitHub API, already allowed by the CSP), plus that commit's
  `check.yml` result:
  - **Live** — latest content commit is built;
  - **Building** — newer commit, built less than 10 minutes ago;
  - **Not live yet** — older than 10 minutes, with "tell a developer" guidance.
- **Problems** (from the build): ignored entries and why, grouped Must fix /
  Should fix / Info, each with a **Fix** link to the exact Decap entry.
- **Checks:** missing, short or long titles and descriptions; duplicate titles or
  descriptions; posts without author or share-image alt; everything hidden from
  Google (so nothing is hidden by accident); topics with one post (suggest
  hiding); redirect list with a test link per row; AI switch state; verification
  set or not.
- Shows what was **built**. Saved-but-not-built changes appear as "Building".

## 5. Testing
- **Safety net first:** before code changes, capture every page's `<head>`
  (title, meta, link, JSON-LD graph), `robots.txt`, `sitemap.xml`,
  `_redirects`, RSS. With the new code and no SEO files, output must be
  identical (plus the new `build.json`).
- **Unit (Vitest):** every validator rule, passing and failing; invalid entries
  dropped with defaults kept; `getPageSeo` merging; displayed-title counting;
  JSON-LD merge (one Organization, one SoftwareApplication); robots AI rules;
  sitemap and RSS exclusions; redirect output incl. cap; `routes.generated.ts`
  matches `app/`; verification code parsing.
- **Fixture build (Playwright):** SEO fixture files; edited fields appear in
  metadata, share tags and JSON-LD; hidden items get `noindex` and leave the
  sitemap; report page lists seeded problems and Fix links resolve; axe check.
- **Connector:** each tool rejects invalid input with no commit and saves valid
  input as one commit; `move_post` writes the new post and a working retire record
  in one commit, leaving image URLs intact; `update_site_seo` cannot set verification codes; `get_seo` redacts
  them.
- **Existing gates:** `test:unit`, `test:a11y`, `test:visual`,
  `test:lighthouse`, `typecheck:blog-mcp`, `blog:check`, and the
  `Blog code vs live content` workflow.
- **Owner approval:** screenshots of the new admin screens and the report.

## 6. Rollout
1. **Phase A** — `lib/seo`, defaults moved out of pages, build changes,
   `build.json`, Decap collections and preview, `check.yml` update. Deploy only
   after the safety net shows no difference.
2. **Phase C** — connector tools and `publish_post`/`check_post` changes; deploy
   `mcp.lidr.io`; runbook section in `docs/blog-setup.md`.
3. **Phase B** — SEO report page.

Each phase ships in its own commits and is checked on the live site after
deploy. No changes to the Lidr app or backend.

## 7. Deferred (possible later)
Focus keyword checklist; social title/description overrides; moving posts from
the admin portal; Google Search Console data in the report; in-report editing;
multilingual.
