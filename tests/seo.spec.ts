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

test("redirects: valid written, chain rewritten to the final page, loop dropped", () => {
  const text = readFileSync("out/_redirects", "utf8");
  expect(text).toContain("/old-features/  /features/  301");
  expect(text).toContain("/older-features/  /features/  301");
  expect(text).not.toContain("/loop-a/");
  expect(text).not.toContain("/loop-b/");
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
