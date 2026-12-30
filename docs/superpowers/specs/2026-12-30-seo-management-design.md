# SEO management for non-technical editors — design

**Date:** 2026-12-30 · **Status:** approved in conversation, awaiting written-spec review

## 1. Goal

Let anyone on the team manage lidr.io's SEO without touching code, using three
tools that share one set of files and one set of rules:

| | Tool | Role |
|---|---|---|
| **A** | Admin portal (Decap CMS at `/admin/`) | **Edit**: forms, live previews, one-click Publish |
| **B** | SEO health report (`/admin/seo/`) | **Check**: read-only site-wide report with "Fix" links into A |
| **C** | Lidr Blog Claude connector (`mcp.lidr.io`) | **Ask**: make or review SEO changes by chatting with Claude |

Today blog posts already have a Google title, description, automatic share
image, BlogPosting JSON-LD, canonical, sitemap entry and a retire-with-redirect
field. Everything else (main-page titles and descriptions, share text, redirects,
robots, verification codes) is hard-coded in `app/*/page.tsx`, `app/layout.tsx`,
`app/robots.ts` and `public/_redirects`.

## 2. Decisions made

| Question | Decision |
|---|---|
| Scope | Main pages' Google text; redirects; per-post SEO extras; site-wide settings; topic + blog home SEO; social text + safe URL change; authors + company details (incl. pricing data); AI crawler switch |
| How changes go live | Same as posts: Publish, live in ~3 minutes. Strict checks in the editor and at build time; a failed build keeps the last good site live. No review workflow. |
| Architecture | Extend the existing Decap + build pipeline (A), then connector tools (C), then health report (B). One rules module and one validator used by all three and by the build. |
| Dashboard scope | Read-only health report. No in-dashboard editing, no Google Search Console data (possible later). |
| Not exposed | `meta keywords` (ignored by Google), sitemap priority/frequency (ignored), raw robots.txt (too risky), per-post canonical (stays developer-only, as in the blog design), FAQ markup (Google limits FAQ results to gov/health sites since 2023). |

## 3. Editor experience (A)

A new **SEO** item in the admin sidebar, next to Blog posts and Settings.

### 3.1 SEO → Pages
One entry per main page: Home, About, Features, Pricing, Contact, Download, Blog
home (`/blog/`), and the legal pages (Privacy, GDPR, Terms, Fair use,
Complaints, Delete account).

| Field | Rules |
|---|---|
| Google title | 10–60 chars, counter. Site appends " - Lidr.io" except on Home (matches today's `title.template`). |
| Google description | 50–160 chars. |
| Social title / social description | Optional; fall back to the Google text. Same limits. |
| Share image | Optional upload; falls back to the site default share image. |
| Hide from Google | Offered only on legal pages, Download and Delete account. Home, About, Features, Pricing, Contact and Blog home cannot be hidden (build-enforced). |

- Every empty field shows the text live today (as the field hint and the
  preview), so nothing changes until someone edits it.
- Live preview pane: a Google result (blue title, green address, grey
  description) and a share card.

### 3.2 SEO → Redirects
A list of rows: **Old address** → **New address**, optional **Note**.
- Both must be lidr.io paths (`/old-page/`); new address may also be a full
  `https://lidr.io/...` URL. External destinations are not allowed.
- Blocked: redirecting `/`, `/admin*`, `/blog/`, `/sitemap.xml`, `/robots.txt`;
  a redirect to itself; duplicates; chains (A→B where B→C exists; the error
  suggests pointing A straight to C); loops; an old address that is a live page
  or live post.

### 3.3 SEO → Site settings
- Default share image (with alt text).
- Company details: name, logo, contact email, LinkedIn / X / Facebook /
  Instagram profile URLs, App Store and Google Play links. Feed Organization
  JSON-LD (`sameAs`, `logo`, `contactPoint`).
- Verification codes: Google Search Console, Bing. Paste the code only (the
  form also accepts the full `<meta>` tag and extracts the code). Format-checked.
- **AI crawlers**: one switch, "Let AI assistants read the site" (default: on,
  matching today). Off adds `Disallow: /` rules for GPTBot, ChatGPT-User,
  ClaudeBot, Claude-Web, anthropic-ai, Google-Extended, PerplexityBot, CCBot.
  Regular search crawlers are never affected.

### 3.4 SEO → Pricing details
Plan name, price, currency, billing period for each plan; optional app rating
value and count with the hint "must match the real store rating". Feeds
SoftwareApplication JSON-LD (`offers`, optional `aggregateRating`) on
`/pricing/`. If empty, no pricing structured data is emitted (today's
behaviour).

### 3.5 Settings → Authors (new) and Settings → Topics (extended)
- **Authors**: name, role (e.g. "Site manager"), short bio (≤ 300 chars),
  optional photo, optional LinkedIn URL.
- **Topics** (existing `tags.yml`): gains Google title, Google description and
  "Hide from Google" per topic. Hidden topic pages get `noindex` and leave the
  sitemap; the topic still works as a label on posts.

### 3.6 Blog posts (existing editor, new fields)
| Field | Behaviour |
|---|---|
| Web address | The URL part (`/blog/<address>/`). Defaults to the current slug. Changing it on a live post automatically redirects the old address (see §4.4). |
| Focus keyword | Optional. Shows a plain-English checklist in the preview: in the title, in the description, in the address, in the first paragraph, in at least one heading, used 2+ times in the post. Advice only; never blocks Publish. |
| Social title / social description | Optional overrides for share cards. |
| Share image | Optional; replaces the automatic generated share image. |
| Hide from Google | Post stays reachable by link; gets `noindex`, leaves the sitemap, RSS and the blog listing's JSON-LD (still listed on the blog page for people). |
| Author | Pick from Authors. Required for new posts (build-enforced for posts dated on/after the release date; older posts may stay authorless). |

Plus a live Google preview of the post.

## 4. How it works

### 4.1 Content files (in `lidradmin/lidr-blog`)
| File | Contents |
|---|---|
| `seo/pages.yml` | One entry per page key (`home`, `about`, `features`, `pricing`, `contact`, `download`, `blog`, `privacy`, `gdpr`, `terms`, `fair-use`, `complaints`, `delete-account`) |
| `seo/redirects.yml` | `redirects: [{from, to, note?}]` |
| `seo/site.yml` | Default share image, company details, verification codes, `aiCrawlers: allow|block` |
| `seo/pricing.yml` | Plans and optional rating |
| `authors.yml` | `authors: [{slug, name, role, bio, photo?, linkedin?}]` |
| `tags.yml` (existing) | Each topic gains `seoTitle?`, `seoDescription?`, `noindex?` |
| `posts/*.md` (existing) | New optional front matter: `address`, `oldAddresses` (auto), `focusKeyword`, `socialTitle`, `socialDescription`, `shareImage`, `shareImageAlt`, `noindex`, `author` |

Every file and field is optional. Missing file or empty field = today's output.

### 4.2 Rules module
`lib/seo/rules.ts` holds every limit and pattern (lengths, path regex,
protected paths, hideable pages, verification code formats, AI bot list).
It is the single source for:
- the generated Decap config (`scripts/blog/prepare.ts` already generates
  `public/admin/config.yml` from `lib/blog/rules.ts`; it extends to the SEO
  collections);
- `lib/seo/validate.ts`, a pure function `validateSeo(content) → issues[]`
  where each issue has `severity` (`error` | `warning`), a plain-English
  `message` naming the field, and a `fix` locator (collection, entry, field) used
  by the health report's Fix links;
- the connector (C) and the health report (B), which import the same module.

### 4.3 Build pipeline
- `scripts/blog/prepare.ts` reads the SEO files into `.blog/data.json`
  alongside posts and runs `validateSeo`. Errors fail the build (`BLOG_STRICT`
  behaviour already exists); warnings are written to `.blog/report.json`.
- `lib/seo/page-seo.ts`: `getPageSeo(key, defaults): Metadata`. Each
  `app/*/page.tsx` replaces its literal `metadata` with
  `export const metadata = getPageSeo("pricing", { ...today's values })`, so
  today's text is the default. Builds title, description, canonical (unchanged),
  OpenGraph and Twitter tags, and `robots: { index: false }` when hidden.
- `app/layout.tsx`: verification codes (`metadata.verification`), default share
  image, Organization JSON-LD from company details.
- `app/robots.ts`: adds AI-bot disallow rules when `aiCrawlers: block`; keeps
  `disallow: /admin/`.
- `app/sitemap.ts`: drops hidden pages, posts and topics; uses `address` for
  post URLs.
- Blog pages: post `address` routing, author block and Person JSON-LD, social
  overrides, share-image override, `noindex`; topic SEO fields; blog home from
  `pages.yml#blog`.
- `/pricing/`: SoftwareApplication JSON-LD from `seo/pricing.yml`.
- `scripts/blog/finalize.ts` already writes retired-post redirects to
  `out/_redirects`; it also writes `redirects.yml` entries and every post's
  `oldAddresses`, after the hand-written lines from `public/_redirects`
  (which stay as-is).

### 4.4 Safe address change
`public/admin/preview.js` registers a Decap `preSave` listener. When a post's
`address` differs from the address it was loaded with, and the post is live
(not draft), the old address is appended to `oldAddresses` (deduplicated).
`oldAddresses` is a hidden field: editors never see it. The build validates that
no old address collides with a live page or another post's address, and
`finalize.ts` emits a 301 for each.

### 4.5 Strict checks
**In the editor (as you type):** Decap `pattern` rules generated from
`lib/seo/rules.ts` (lengths, path formats, code formats), plus redirect-list
warnings in the preview pane (chains, duplicates).

**At build time (fail = last good site stays live):**
- redirect loops, chains, duplicates, protected or live-page old addresses,
  external destinations;
- hiding a protected page;
- two posts with the same address, or an old address that is a live page;
- a post dated on/after release with no author, or an author slug that does not
  exist;
- an image (cover, share image, default share image) without alt text;
- malformed verification codes, prices or URLs.

Messages name the field in plain English, e.g.
`Redirect "/pricing/" → "/plans/": /pricing/ is a live page, so it can't be redirected.`

### 4.6 Claude connector tools (C)
Added to `workers/blog-mcp` (existing tools: `get_blog_context`, `get_post`,
`check_post`, `publish_post`, `hide_post`, `start_photo_upload`). Same GitHub
App sign-in; each save is one commit, as today.

| Tool | Does |
|---|---|
| `get_seo` | Returns pages, site settings, redirects, pricing, authors, topic SEO |
| `update_page_seo` | Updates one page's fields |
| `update_site_seo` | Updates site settings (incl. AI crawler switch, verification codes) |
| `manage_redirects` | Adds or removes redirects |
| `update_post_seo` | Updates a post's SEO fields (incl. address; records the old address like §4.4) |
| `seo_health_check` | Runs `validateSeo` + the health-report checks and returns the issues |

Every write runs `validateSeo` on the would-be content first. Any error →
nothing is committed and the plain-English errors are returned to Claude.
Pricing and authors stay editable in A only (factual/identity data).

### 4.7 SEO health report (B)
Static page at `/admin/seo/`, `noindex`, covered by the existing
`robots.ts` `disallow: /admin/`, same CSP rules as `/admin/`.
- Signs in with the same GitHub flow as Decap (`cms-auth.lidr.io`); reads the
  content repo through the GitHub API, so it reflects unpublished-to-site but
  saved changes too.
- Runs `validateSeo` (bundled from `lib/seo/`) plus report-only checks:
  titles/descriptions missing, too short or too long; duplicate titles or
  descriptions across pages/posts; posts without focus keyword, author, cover
  alt or share image; hidden pages/posts/topics (listed so nothing is hidden by
  accident); topics with only one post (suggest hiding); redirect list with a
  "test" link per row; AI crawler state; verification codes present.
- Grouped by severity (Must fix / Should fix / Info). Each row has a **Fix**
  link that opens the exact Decap entry (`/admin/#/collections/...`).
- Read-only: no writes.

## 5. Testing
- **Baseline first.** Before code changes, capture every built page's `<head>`
  (title, meta, link, JSON-LD) plus `robots.txt`, `sitemap.xml`,
  `_redirects`. With the new code and no SEO files, output must match exactly.
- **Unit (Vitest):** every rule in §4.5 with failing and passing cases;
  `getPageSeo` fallbacks; robots AI switch; sitemap exclusions; finalize
  redirect output; the `preSave` address hook (records once, ignores drafts,
  dedupes).
- **Fixture build (Playwright):** `tests/fixtures/blog` gains SEO files; tests
  that edited fields appear in metadata, share tags and JSON-LD; hidden items
  get `noindex` and leave the sitemap.
- **Connector:** each new tool rejects invalid input with no commit and saves
  valid input as one commit (existing fake-GitHub test pattern).
- **Health report:** Playwright test against fixtures lists the seeded issues;
  Fix links resolve to the right Decap entries; axe accessibility check.
- **Visual approval:** screenshots of the new admin screens and the report for
  the owner to approve before go-live.
- Existing gates still pass: `test:unit`, `test:a11y`, `test:visual`,
  `test:lighthouse`, `typecheck:blog-mcp`, `blog:check`.

## 6. Rollout
1. **Phase A** — rules, validator, build pipeline, page helper, Decap
   collections, preview pane, save hook. Seed `lidr-blog` with today's text so
   editors start from what's live. Confirm zero baseline diff, deploy, check the
   live site's head tags.
2. **Phase C** — connector tools; deploy `mcp.lidr.io`; add a section to the
   owner runbook (`docs/blog-setup.md`).
3. **Phase B** — health report at `/admin/seo/`.

Each phase is independently useful, ships in its own commits, and is verified
live after deploy. No changes to the Lidr app or backend.

## 7. Out of scope (possible later)
Google Search Console data in the report; in-report editing; per-post
canonical in the editor; multilingual (hreflang); editing main-page body copy.
