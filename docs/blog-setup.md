# Blog setup runbook (owner only)

Do these steps once, in order. Each needs the `lidradmin` GitHub account or Cloudflare dashboard access.
Where a GitHub or Cloudflare screen may be worded differently from this runbook, look for the setting named in quotes.

## 0. Before you start

- [ ] Merge the site branch first (the owner or Claude does this), so `lidradmin/lidr.io` `main` has the blog code, the Worker and the Claude Code skill.
- [ ] `lidradmin/lidr.io` must stay **public**: the content repo's CI checks it out without a token, the Claude Code skill clones it, and the skill's install URL is a raw GitHub link.
- [ ] You can sign in to GitHub as `lidradmin`.
- [ ] You have Cloudflare access to the `lidr.io` zone and to the Pages project `lidr-io`.
- [ ] The content repo scaffold is already prepared locally at `/Users/conor.mullan/Documents/lidr-blog` (posts, images, `tags.yml`, workflows, authoring guide). You only need to create the GitHub repo and push it.

## 1. Create the content repo

- [ ] As `lidradmin`: GitHub, New repository, name `lidr-blog`, **Public**, no README, no .gitignore, no license.
- [ ] Push the prepared scaffold from `/Users/conor.mullan/Documents/lidr-blog`:
  ```sh
  cd /Users/conor.mullan/Documents/lidr-blog && git remote add origin https://github.com/lidradmin/lidr-blog.git && git push -u origin main
  ```
- [ ] If the `lidradmin` account or org restricts which Actions may run, allow `actions/checkout`, `actions/setup-node`, `actions/upload-artifact` and `actions/download-artifact`.
- [ ] Settings, Actions, General:
  - "Fork pull request workflows from outside collaborators": choose "Require approval for all outside collaborators".
  - "Workflow permissions": choose "Read repository contents".
- [ ] Settings, Secrets and variables, Actions, Variables tab: add a repository variable `BLOG_OWNER` set to the GitHub username that should be mentioned on problems.
- [ ] Settings, Environments, New environment: name it `production`, then under "Deployment branches and tags" choose "Selected branches" and add `main`. The `CF_DEPLOY_HOOK` secret goes in this environment (step 4), not in the repository secrets: only workflow runs on `main` can read it, so a workflow pushed on another branch can't.
- [ ] Extra (recommended): protect the workflows with a free ruleset, so a Write collaborator can't edit `.github/**` on `main` either.
  - Settings, Rules, Rulesets, New ruleset, New branch ruleset. Name it e.g. `protect workflows`, set Enforcement status to Active.
  - Bypass list: add the Repository admin role.
  - Target branches: Add target, Include default branch (`main`).
  - Branch rules: tick "Restrict file paths" and add the pattern `.github/**`.
  - Save with "Create".
  - If you can't find "Restrict file paths" (it can depend on the plan or on whether the repo is public), look for "Restrict file path" or similar under the branch rules. If it isn't offered at all, accept the risk: the deploy hook only triggers a site rebuild, and you can regenerate it any time in Cloudflare (step 4).

## 2. Create the GitHub App (editor login)

- [ ] As `lidradmin`: Settings, Developer settings, GitHub Apps, New GitHub App.
  - GitHub App name: `Lidr Blog Editor`.
  - Homepage URL: `https://lidr.io/admin/`.
  - Callback URL: `https://cms-auth.lidr.io/callback`.
  - "Expire user authorization tokens": leave it ticked (more secure). Untick only if 8-hour logins annoy authors.
  - Webhook: untick "Active".
  - Repository permissions: Contents **Read and write**, Metadata **Read-only**. Nothing else.
  - "Where can this GitHub App be installed?": Only on this account.
- [ ] Click "Create GitHub App" and note the **Client ID**.
- [ ] Under "Client secrets", click "Generate a new client secret" and copy it now (it is shown once).
- [ ] Install App (left sidebar), Install on `lidradmin`, choose "Only select repositories", and pick **only** `lidradmin/lidr-blog`.

## 3. Deploy the login Worker

- [ ] From the site repo (`lidradmin/lidr.io`):
  ```sh
  cd workers/cms-auth && npx wrangler@4 login && npx wrangler@4 deploy
  ```
  Deploy first: it creates the Worker and its custom domain `cms-auth.lidr.io` from `wrangler.toml`. There's no dashboard step.
- [ ] Then set both secrets (still in `workers/cms-auth`):
  ```sh
  npx wrangler@4 secret put GITHUB_CLIENT_ID && npx wrangler@4 secret put GITHUB_CLIENT_SECRET
  ```
  Paste the Client ID and client secret from step 2 when prompted. Until both are set, every request returns 500 `cms-auth is misconfigured`.
- [ ] Check:
  ```sh
  curl -sI "https://cms-auth.lidr.io/auth?provider=github" | grep -i location
  ```
  It should show a `github.com/login/oauth/authorize` URL.

## 4. Connect the site to the content

- [ ] Cloudflare, Pages, `lidr-io`, Settings, Variables and secrets: add `BLOG_CONTENT_REPO` = `https://github.com/lidradmin/lidr-blog.git`, for Production **and** Preview.
- [ ] Settings, Builds (look for "Deploy hooks"): add a hook named `blog-content` on branch `main` and copy its URL.
- [ ] In `lidradmin/lidr-blog`: Settings, Environments, `production` (created in step 1), "Environment secrets", Add environment secret: `CF_DEPLOY_HOOK` = that URL. Don't add it as a repository secret: environment secrets are only readable by runs on `main`, so workflows on other branches can't read it.
- [ ] In `lidradmin/lidr-blog`, check `.github/workflows/publish.yml`: its `paths` list decides which commits rebuild lidr.io. It must be:
  ```yaml
  paths: ["posts/**", "images/**", "tags.yml", "authors.yml", "seo/**"]
  ```
  Without `authors.yml` and `seo/**`, author and SEO changes are saved but never go live (until a post change triggers a build). Commits that touch only other files (README, docs, `.github`) never rebuild the site.
- [ ] Trigger a deploy (Deployments, Retry latest). The build log must show `blog: N post(s)...`, not `disabled`.
- [ ] Check the editor's security header:
  ```sh
  curl -sI https://lidr.io/admin/ | grep -i content-security-policy
  ```
  It should print the `Content-Security-Policy` header.

## 5. Invite authors

- [ ] `lidr-blog`: Settings, Collaborators, Add people: add each author's GitHub username with the **Write** role. Authors are never added to `lidr.io`.

## 6. Google Search Console

- [ ] Add the property `https://lidr.io` (DNS verification via Cloudflare), then Sitemaps: submit `https://lidr.io/sitemap.xml`.

## 7. Upgrading Decap later

- [ ] Change the version in `public/admin/index.html`.
- [ ] Recompute the SRI hash:
  ```sh
  curl -fsSL https://cdn.jsdelivr.net/npm/decap-cms@X.Y.Z/dist/decap-cms.js | openssl dgst -sha384 -binary | openssl base64 -A
  ```
- [ ] Update the versioned path in the `/admin/*` CSP in `public/_headers`.
- [ ] Build, then open the built `/admin/` once locally **without** the CSP (e.g. `npx serve out`) and check the browser console for "Config Errors". Decap skips config validation under our CSP, so this is the only place config mistakes show up.

## 8. If something goes wrong

- **A failed site build** leaves the previous version live. Check the Cloudflare build log; `blog:` lines name the problem.
- **"Could not fetch blog content"** means the content repo URL or GitHub was unreachable. Retry the deploy.
- **Authors can't log in:** allow pop-ups for `lidr.io` in the browser. Then check the Worker's custom domain, the GitHub App callback URL, and that the App is installed on `lidr-blog`.
- **The editor suddenly asks to log in again or saves fail:** GitHub App sign-ins expire after 8 hours. Sign in again.

## 9. Claude connector (mcp.lidr.io)

Teammates can publish from Claude.ai with the Lidr Blog connector (setup for them:
`lidr-blog/docs/claude-connector.md`). The worker lives in `workers/blog-mcp`; its
README covers deploying, secrets (`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`,
`UPLOAD_SIGNING_KEY`), removing someone's access and revoking sessions. The
"Lidr Blog Editor" GitHub App must keep `https://mcp.lidr.io/callback` as a
redirect URI.

## 10. SEO in the admin portal (for editors)

Everything below is at `https://lidr.io/admin/` (sign in with GitHub, as for posts).

- **SEO: Pages** (left menu): the Google title, Google description, Share image (the picture shown when that page is shared) and "hide from Google" switch for each main page (home, features, pricing and so on).
- **SEO: Redirects**: send visitors from an old address to a new one.
- **SEO: Site settings**: the default share image (used for any page without its own), company profile links (LinkedIn, X, Facebook, Instagram), the AI assistants switch (allow or block) and search engine verification codes. Verification codes and the default share image can only be changed here, never from Claude.
- **Settings → Authors**: add authors (name, web address part, role, bio, photo, LinkedIn link). **Settings → Topics** has each topic's Google title, Google description and hide switch.
- **Blog posts → a post**: Author, Share image (the picture shown when the post is shared) and "Hide from Google".

How it behaves:

- **An empty field keeps the current text.** Leave a Google title or description empty and the page's normal text is used.
- **Changes are live in about 3 minutes** after you save (publish) in the editor.
- **Problems are listed at `https://lidr.io/admin/seo/`** after each build. The owner (`BLOG_OWNER`) is also mentioned in a GitHub issue in `lidr-blog`: the content check workflow runs on every push and opens or updates that issue.
- **What is refused vs ignored:** when you save, the admin portal checks each field on its own (lengths, link format) and, for redirects, refuses only one from a system address (such as `/admin/`). Problems that depend on other settings are saved anyway: a redirect to a page that doesn't exist, a redirect loop, a redirect from a live page, a clash with one of the site's own redirects. The build then **ignores that one setting** and the rest of the site still publishes. If that redirect existed before, it stops working. Ignored settings are listed under **Must fix** at `https://lidr.io/admin/seo/`. Claude (section 11) refuses these problems up front, before saving.

## 11. SEO from Claude

The Lidr Blog connector (section 9) can read and change the same SEO settings. Ask in plain English; Claude calls `get_seo` first and changes only what you asked.

| Tool | What it does | Example request |
|---|---|---|
| `get_seo` | Shows the current SEO settings and problems. | "Show me lidr.io's current SEO settings." |
| `seo_check` | Lists problems (must fix / should fix). | "Run an SEO check on lidr.io." |
| `update_page_seo` | A main page's Google title, description or hide switch. | "Set the pricing page's Google description to ..." |
| `update_topic_seo` | A topic page's Google title, description or hide switch. | "Hide the 'safety' topic page from Google." |
| `update_post_seo` | A post's author, share image or hide switch, without touching its text. | "Make Eoin the author of snagging-photos." |
| `manage_redirects` | Adds and/or removes redirects in one save. | "Redirect /old-page/ to /features/." |
| `update_site_seo` | Profile links and the AI assistants switch. | "Block AI assistants in robots.txt." |
| `move_post` | Changes a live post's web address. | "Move snagging-photos to snagging-photo-checklist." |

Author support also appears in `get_blog_context` (lists authors), `check_post` and `publish_post` (optional `author`; leave it out to keep a post's current author).

Things to know:

- **Verification codes are admin-portal only.** `get_seo` shows them as set / not set; Claude can't change them.
- **Every save is one commit in `lidr-blog`, and it is checked first.** Redirect loops and redirects from live pages are refused. A chain (A → B → C) is saved straight to the final page (A → C), with a warning. Changes that break the SEO rules are refused with the reason.
- **Moving a post** (`move_post`): the post gets its new address and the old address keeps working, sending readers and Google to the new one. Photos stay where they are. It refuses if the new address is taken (or used to be), is reserved, isn't lowercase words joined by hyphens, or if the post is hidden or already moved.
- **To undo a change:** in GitHub, open `lidradmin/lidr-blog`, find the commit (Commits on `main`) and click "Revert". The site rebuilds in about 3 minutes.

## 12. Developer notes (SEO)

- **Adding a page to the site:** run `npm run seo:routes` so the SEO page list and reserved addresses include it.
- **Head snapshot safety net:** `npm run seo:snapshot write out <file.json>` records the SEO tags of a built site (`out/`); `npm run seo:snapshot compare out <file.json>` fails if anything changed. Use it around refactors that should not change SEO output.
- **`npm run test:admin` needs network** (it loads the editor from the CDN).
- **Known limits:**
  - The connector can't see `public/_redirects`, so the site build re-checks redirects against reserved addresses and ignores the ones that clash (it never fails the build for this). They show under Must fix in the SEO report.
  - The visual tests (`npm run test:visual`) were already failing before this work.
