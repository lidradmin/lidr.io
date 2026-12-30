import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { parse, stringify } from "yaml";

// Editor (Decap) previews for SEO. Requires `npm run build:fixtures` (serves out/).
// Decap itself loads from cdn.jsdelivr.net, so this needs the network.
// The real config uses the GitHub backend; here it is swapped for Decap's in-memory
// "test-repo" backend (no login) and the content repo is seeded through window.repoFiles.
// SEO_SHOTS=1 also writes screenshots for the owner to SEO_SHOTS_DIR.

const SHOTS = process.env.SEO_SHOTS === "1";
const SHOTS_DIR = process.env.SEO_SHOTS_DIR ?? "test-results/seo-shots";

const file = (path: string, content: string) => ({ path, content });
const REPO = {
  posts: {
    "photo-reports-that-hold-up.md": file(
      "posts/photo-reports-that-hold-up.md",
      [
        "---",
        "title: Photo reports that hold up in a dispute",
        "description: How to take and file site photos so that they still prove what happened months later, when it matters.",
        "date: 2026-11-01",
        "tags:",
        "  - reporting",
        "author: eoin-smith",
        "noindex: true",
        "---",
        "",
        "Good photo records start on day one.",
        "",
        "## Timestamp everything",
        "",
        "Every photo should carry the date, time and place.",
        "",
      ].join("\n")
    ),
  },
  "tags.yml": file("tags.yml", "tags:\n  - slug: reporting\n    name: Reporting\n    description: Turning site photos into reports clients and inspectors trust.\n"),
  "authors.yml": file(
    "authors.yml",
    "authors:\n  - name: Eoin Smith\n    slug: eoin-smith\n    role: Site manager\n    bio: Runs sites across Dublin and writes about keeping good photo records.\n    linkedin: https://www.linkedin.com/in/eoin-smith/\n"
  ),
  seo: {
    "site.yml": file(
      "seo/site.yml",
      "profiles:\n  linkedin: https://www.linkedin.com/company/lidr/\n  x: https://x.com/lidr\nverification:\n  google: abcdefghijklmnopqrstuvwxyz0123\naiCrawlers: allow\n"
    ),
    pages: {
      "pricing.yml": file("seo/pages/pricing.yml", "title: Pricing plans for site teams\ndescription: Simple monthly plans for site photo records. Start free, then pick the plan that fits your team.\n"),
      "blog.yml": file("seo/pages/blog.yml", "title: Guides for site teams\n"),
    },
    redirects: {
      "old.yml": file("seo/redirects/old.yml", "from: /Old\nto: /features/\nnote: Old landing page\n"),
    },
  },
};

async function openEditor(page: Page, hash: string) {
  await page.route("**/admin/config.yml", async (route) => {
    const res = await route.fetch();
    const config = parse(await res.text());
    config.backend = { name: "test-repo", login: false };
    await route.fulfill({ response: res, body: stringify(config), contentType: "text/yaml" });
  });
  await page.addInitScript((repo) => {
    (window as unknown as { repoFiles: unknown }).repoFiles = repo;
  }, REPO);
  await page.goto(`/admin/#${hash}`);
}

const preview = (page: Page) => page.frameLocator("#preview-pane");

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS_DIR, { recursive: true });
  await page.waitForTimeout(500); // let fonts and the preview iframe settle
  await page.screenshot({ path: join(SHOTS_DIR, `${name}.png`) });
}

test.use({ viewport: { width: 1440, height: 900 } });

test("sidebar lists the SEO collections", async ({ page }) => {
  await openEditor(page, "/collections/blog");
  for (const name of ["Blog posts", "Settings", "SEO: Pages", "SEO: Redirects", "SEO: Site settings"]) {
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByText("Photo reports that hold up in a dispute")).toBeVisible();
  await shot(page, "01-collections");
});

test("help panel links to the user guide and the SEO report, and hides while editing", async ({ page }) => {
  await openEditor(page, "/collections/blog");
  const help = page.getByRole("navigation", { name: "Help" });
  await expect(page.getByText("Photo reports that hold up in a dispute")).toBeVisible();
  await expect(help.getByRole("link", { name: /^User guide/ })).toHaveAttribute("href", "/admin/guide/");
  await expect(help.getByRole("link", { name: /^SEO report/ })).toHaveAttribute("href", "/admin/seo/");
  await expect(help).toBeVisible();
  await shot(page, "14-admin-sidebar-links");
  // It never covers the form.
  await page.goto("/admin/#/collections/blog/entries/photo-reports-that-hold-up");
  await expect(page.getByLabel("Title", { exact: true })).toBeVisible();
  await expect(help).toBeHidden();
  await page.goto("/admin/#/collections/seo-pages");
  await expect(help).toBeVisible();
});

test("help panel lines up with the Collections sidebar at any window width", async ({ page }) => {
  const help = page.getByRole("navigation", { name: "Help" });
  const side = page.locator("aside").filter({ has: page.getByRole("heading", { name: "Collections" }) });
  for (const width of [1100, 1512, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await openEditor(page, "/collections/blog");
    await expect(page.getByText("Photo reports that hold up in a dispute")).toBeVisible();
    await expect(async () => {
      const [h, s] = [await help.boundingBox(), await side.boundingBox()];
      expect(h && s).toBeTruthy();
      expect(Math.abs(h!.x - s!.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(h!.width - s!.width)).toBeLessThanOrEqual(1);
    }).toPass();
    if (width === 1512) await shot(page, "14b-admin-help-aligned");
  }
});

test("SEO: Pages → Pricing shows the Google card, the count and title problems", async ({ page }) => {
  await openEditor(page, "/collections/seo-pages/entries/pricing");
  const p = preview(page);
  await expect(p.locator(".seo-preview h2")).toHaveText("How Pricing looks in Google");
  await expect(p.locator(".serp-url")).toHaveText("lidr.io › pricing");
  await expect(p.locator(".serp-title")).toHaveText("Pricing plans for site teams | Lidr.io");
  await expect(p.locator(".serp-desc")).toContainText("Simple monthly plans");
  await expect(p.locator(".count")).toHaveText("38 of 60 characters as Google shows it");
  await expect(p.locator(".count")).not.toHaveClass(/over/);
  await expect(p.locator(".ok")).toHaveText("No problems found.");
  await shot(page, "02-seo-page-pricing");

  await page.getByLabel("Google title").fill("x".repeat(80));
  await expect(p.locator(".count")).toHaveClass(/over/);
  await expect(p.locator(".problems li")).toContainText("The Google title for Pricing is 90 characters as Google shows it");
  await shot(page, "03-seo-page-pricing-too-long");
});

test("SEO: Pages → About (no file yet) shows the current text and saves a new title", async ({ page }) => {
  await openEditor(page, "/collections/seo-pages/entries/about");
  const p = preview(page);
  await expect(p.locator(".seo-preview h2")).toHaveText("How About looks in Google");
  // Empty fields keep the live text, so the card shows it as Google does.
  await expect(p.locator(".serp-title")).toHaveText("About | Lidr.io");
  await expect(p.locator(".serp-desc")).toContainText("Built by builders");
  await shot(page, "02b-seo-page-about-current-text");
  await page.getByLabel("Google title").fill("About the Lidr team");
  await expect(p.locator(".serp-title")).toHaveText("About the Lidr team | Lidr.io");
  await expect(p.locator(".ok")).toHaveText("No problems found.");
  await page.getByRole("button", { name: "Publish" }).click();
  await page.getByText("Publish now").click();
  await expect(page.getByText("Entry saved")).toBeVisible();
  // The test backend keeps the repo in window.repoFiles: the new file is there.
  const saved = await page.evaluate(() => (window as unknown as { repoFiles: { seo: { pages: Record<string, { content: string }> } } }).repoFiles.seo.pages["about.yml"]?.content);
  expect(saved).toContain("title: About the Lidr team");
  await expect(page.getByLabel("Google title")).toHaveValue("About the Lidr team");
  await expect(p.locator(".serp-title")).toHaveText("About the Lidr team | Lidr.io");
});

test("SEO: Pages → Blog home uses the page preview, not the post preview", async ({ page }) => {
  await openEditor(page, "/collections/seo-pages/entries/blog");
  const p = preview(page);
  await expect(p.locator(".seo-preview h2")).toHaveText("How Blog home looks in Google");
  await expect(p.locator(".serp-title")).toHaveText("Guides for site teams | Lidr.io");
  await expect(p.locator("article.post")).toHaveCount(0);
});

test("SEO: Redirects shows the normalised row and a lowercase problem", async ({ page }) => {
  await openEditor(page, "/collections/seo-redirects/entries/old");
  const p = preview(page);
  await expect(p.locator(".redirect-row")).toHaveText("/Old/  →  /features/");
  await expect(p.locator(".problems li")).toHaveText("The old address must be lowercase, like /old/.");
  await shot(page, "04-seo-redirect");
});

test("SEO: Site settings opens with its values", async ({ page }) => {
  await openEditor(page, "/collections/seo-settings/entries/site");
  await expect(page.getByLabel("Google Search Console code")).toHaveValue("abcdefghijklmnopqrstuvwxyz0123");
  await shot(page, "05-seo-site-settings");
});

test("Settings → Authors lists the author", async ({ page }) => {
  await openEditor(page, "/collections/settings/entries/authors");
  // Open the first author so its fields show (the list's own Expand button comes first).
  await page.getByRole("button", { name: "Expand" }).last().click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Eoin Smith");
  await expect(page.getByLabel("Role")).toHaveValue("Site manager");
  await shot(page, "06-settings-authors");
});

test("blog post preview still renders, with its Google card (name clash regression)", async ({ page }) => {
  await openEditor(page, "/collections/blog/entries/photo-reports-that-hold-up");
  const p = preview(page);
  await expect(p.locator("article.post h1.title")).toHaveText("Photo reports that hold up in a dispute");
  await expect(p.locator(".prose h2")).toHaveText("Timestamp everything");
  await expect(p.locator(".address")).toContainText("lidr.io/blog/photo-reports-that-hold-up/");
  await expect(p.locator(".serp-title")).toHaveText("Photo reports that hold up in a dispute | Lidr.io");
  await expect(p.locator(".serp-url")).toHaveText("lidr.io › blog › photo-reports-that-hold-up");
  await expect(p.getByText("Hidden from Google: the post stays on the blog")).toBeVisible();
  // Byline as on the live page, from Settings → Authors.
  await expect(p.locator(".byline")).toHaveText("By Eoin Smith, Site manager");
  const hide = page.getByRole("switch", { name: "Hide from Google (optional)" });
  await hide.scrollIntoViewIfNeeded();
  await expect(hide).toBeChecked();
  await expect(page.getByText("Share image (optional)", { exact: true })).toBeInViewport();
  await expect(page.getByText("Author (optional)", { exact: true })).toBeInViewport();
  await shot(page, "07-post-seo-fields");
});
