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

async function mockGitHub(page: Page, opts: { sha?: string; minutesAgo?: number; status?: number; headers?: Record<string, string> } = {}) {
  let calls = 0;
  await page.route("https://api.github.com/**", (route) => {
    calls++;
    if (opts.status) return route.fulfill({ status: opts.status, headers: { ...CORS, ...opts.headers }, json: { message: "API rate limit exceeded" } });
    const date = new Date(Date.now() - (opts.minutesAgo ?? 3) * 60_000).toISOString();
    return route.fulfill({ headers: CORS, json: { sha: opts.sha ?? SHA, commit: { message: "Update Pricing page\n\nlonger body", committer: { date } } } });
  });
  return () => calls;
}
const mockBuild = (page: Page, contentCommit: string | null) =>
  page.route("**/build.json", (route) => route.fulfill({ json: { contentCommit, siteCommit: "x", builtAt: new Date().toISOString() } }));

test("SEO report lists fixture problems with Fix links; no content commit → live status unknown", async ({ page }) => {
  const githubCalls = await mockGitHub(page);
  await page.goto("/admin/seo/");
  await expect(page.locator("#must li").first()).toContainText("/loop-a/");
  await expect(page.locator("#must a").first()).toHaveAttribute("href", "/admin/#/collections/seo-redirects/entries/loop-a");
  const chain = page.locator("#should li", { hasText: "/older-features/" });
  await expect(chain).toBeVisible();
  await expect(chain.locator("a")).toHaveAttribute("href", "/admin/#/collections/seo-redirects/entries/broken-chain");
  await expect(page.locator("#hidden")).toContainText("Terms of service");
  await expect(page.locator("#redirects")).toContainText("/older-features/");
  await expect(page.locator("#site")).toContainText("Blocked");
  await expect(page.locator("#status")).toContainText("Live status unknown");
  expect(githubCalls()).toBe(0);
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

test("publishing: a newer change saved under 10 minutes ago", async ({ page }) => {
  await mockBuild(page, "a".repeat(40));
  await mockGitHub(page, { minutesAgo: 2 });
  await page.goto("/admin/seo/");
  await expect(page.locator("#status")).toContainText("Publishing");
});

test("not live yet: a newer change saved over 10 minutes ago", async ({ page }) => {
  await mockBuild(page, "a".repeat(40));
  await mockGitHub(page, { minutesAgo: 30 });
  await page.goto("/admin/seo/");
  await expect(page.locator("#status")).toContainText("Not live yet");
  await expect(page.locator("#status")).toContainText("Tell a developer");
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
