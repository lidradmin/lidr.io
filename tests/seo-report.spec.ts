import AxeBuilder from "@axe-core/playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

// SEO report page (/admin/seo/). Requires `npm run build:fixtures` (serves out/); test:a11y does this.
// The fixture build has no content commit (tests/fixtures/blog isn't its own git repo), so the
// "Live" cases replace /build.json. api.github.com is always mocked.
// SEO_SHOTS=1 also writes screenshots for the owner to SEO_SHOTS_DIR.

const SHOTS = process.env.SEO_SHOTS === "1";
const SHOTS_DIR = process.env.SEO_SHOTS_DIR ?? "test-results/seo-shots";
const SHA = "0123456789abcdef0123456789abcdef01234567";
const CORS = { "access-control-allow-origin": "*", "access-control-expose-headers": "x-ratelimit-remaining, x-ratelimit-reset" };

type GitHubOpts = {
  sha?: string;
  minutesAgo?: number;
  status?: number;
  headers?: Record<string, string>;
  // Files changed between the built content commit and main (the compare call).
  files?: string[];
  compareStatus?: number;
};
async function mockGitHub(page: Page, opts: GitHubOpts = {}) {
  const urls: string[] = [];
  await page.route("https://api.github.com/**", (route) => {
    const url = route.request().url();
    urls.push(url);
    if (opts.status) return route.fulfill({ status: opts.status, headers: { ...CORS, ...opts.headers }, json: { message: "API rate limit exceeded" } });
    if (url.includes("/compare/")) {
      if (opts.compareStatus) return route.fulfill({ status: opts.compareStatus, headers: CORS, json: { message: "Not Found" } });
      return route.fulfill({ headers: CORS, json: { status: "ahead", files: (opts.files ?? ["posts/new-post.md"]).map((filename) => ({ filename })) } });
    }
    const date = new Date(Date.now() - (opts.minutesAgo ?? 3) * 60_000).toISOString();
    return route.fulfill({ headers: CORS, json: { sha: opts.sha ?? SHA, commit: { message: "Update Pricing page\n\nlonger body", committer: { date } } } });
  });
  return { calls: () => urls.length, urls: () => urls };
}
const mockBuild = (page: Page, contentCommit: string | null) =>
  page.route("**/build.json", (route) => route.fulfill({ json: { contentCommit, siteCommit: "x", builtAt: new Date().toISOString() } }));

test("SEO report lists fixture problems with Fix links; no content commit → live status unknown", async ({ page }) => {
  const github = await mockGitHub(page);
  await page.goto("/admin/seo/");
  await expect(page.locator("#must li").first()).toContainText("/loop-a/");
  await expect(page.locator("#must a").first()).toHaveAttribute("href", "/admin/#/collections/seo-redirects/entries/loop-a");
  const chain = page.locator("#should li", { hasText: "/older-features/" });
  await expect(chain).toBeVisible();
  await expect(chain.locator("a")).toHaveAttribute("href", "/admin/#/collections/seo-redirects/entries/broken-chain");
  await expect(page.locator("#hidden")).toContainText("Terms of service");
  // Post SEO problems from the blog build (here an unknown author) are listed too, not only in the GitHub issue.
  const author = page.locator("#should li", { hasText: "/blog/soft-problems-example/" });
  await expect(author).toContainText("isn't in the author list");
  await expect(author.locator("a")).toHaveAttribute("href", "/admin/#/collections/blog/entries/soft-problems-example");
  await expect(page.locator("#redirects")).toContainText("/older-features/");
  await expect(page.locator("#site")).toContainText("Blocked");
  await expect(page.locator("#status")).toContainText("Live status unknown");
  expect(github.calls()).toBe(0);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test("live: the build has the latest change (message and relative time, no commit id)", async ({ page }) => {
  await mockBuild(page, SHA);
  await mockGitHub(page, { sha: SHA, minutesAgo: 3 });
  await page.goto("/admin/seo/");
  const status = page.locator("#status");
  await expect(status).toContainText("Live");
  await expect(status).toContainText("“Update Pricing page”");
  await expect(status).toContainText("3 minutes ago");
  await expect(status).not.toContainText("longer body");
  await expect(page.locator("body")).not.toContainText(SHA.slice(0, 7));
  await expect(page.locator("#must li").first()).toContainText("/loop-a/");
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
  if (SHOTS) {
    mkdirSync(SHOTS_DIR, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: join(SHOTS_DIR, "10-seo-report-desktop.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: join(SHOTS_DIR, "11-seo-report-mobile.png"), fullPage: true });
  }
});

test("publishing: a newer change to the site's content saved under 10 minutes ago", async ({ page }) => {
  await mockBuild(page, "a".repeat(40));
  const github = await mockGitHub(page, { minutesAgo: 2, files: ["README.md", "posts/new-post.md"] });
  await page.goto("/admin/seo/");
  await expect(page.locator("#status")).toContainText("Publishing");
  expect(github.urls()).toContain(`https://api.github.com/repos/lidradmin/lidr-blog/compare/${"a".repeat(40)}...main`);
  expect(github.calls()).toBe(2);
});

test("not live yet: a newer change to the site's content saved over 10 minutes ago", async ({ page }) => {
  await mockBuild(page, "a".repeat(40));
  await mockGitHub(page, { minutesAgo: 30, files: ["seo/pages/pricing.yml"] });
  await page.goto("/admin/seo/");
  await expect(page.locator("#status")).toContainText("Not live yet");
  await expect(page.locator("#status")).toContainText("Tell a developer");
});

test("live: newer commits only touched files the site doesn't use (README, docs, workflows)", async ({ page }) => {
  await mockBuild(page, "a".repeat(40));
  const github = await mockGitHub(page, { minutesAgo: 30, files: ["README.md", "docs/claude-connector.md", ".github/workflows/check.yml"] });
  await page.goto("/admin/seo/");
  const status = page.locator("#status");
  await expect(status).toContainText("Live");
  await expect(status).toContainText("The site is up to date. Recent changes didn't affect the site.");
  await expect(status).not.toContainText("Tell a developer");
  await expect(page.locator("#status-card")).toHaveClass(/\blive\b/);
  expect(github.calls()).toBe(2);
});

test("compare fails (e.g. history rewritten) → falls back to the saved time", async ({ page }) => {
  await mockBuild(page, "a".repeat(40));
  await mockGitHub(page, { minutesAgo: 30, compareStatus: 404 });
  await page.goto("/admin/seo/");
  await expect(page.locator("#status")).toContainText("Not live yet");
});

test("rate-limited by GitHub → couldn't be checked, with a Check again button", async ({ page }) => {
  await mockBuild(page, SHA);
  const reset = String(Math.floor(Date.now() / 1000) + 20 * 60);
  await mockGitHub(page, { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset } });
  await page.goto("/admin/seo/");
  await expect(page.locator("#status")).toContainText("Live status couldn't be checked right now");
  await expect(page.locator("#status")).toContainText("try again in 20 minutes");
  await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
  // The rest of the report still loads.
  await expect(page.locator("#hidden")).toContainText("Terms of service");
});
