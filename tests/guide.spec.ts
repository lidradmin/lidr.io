import AxeBuilder from "@axe-core/playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

// User guide for editors (/admin/guide/). Requires `npm run build:fixtures` (serves out/); test:a11y does this.
// SEO_SHOTS=1 also writes full-page screenshots for the owner to SEO_SHOTS_DIR.

const SHOTS = process.env.SEO_SHOTS === "1";
const SHOTS_DIR = process.env.SEO_SHOTS_DIR ?? "test-results/seo-shots";
const GUIDE = "/admin/guide/";

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS_DIR, { recursive: true });
  await page.waitForTimeout(300); // let fonts settle
  await page.screenshot({ path: join(SHOTS_DIR, `${name}.png`), fullPage: true });
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations, results.violations.map((v) => `${v.id}: ${v.description} (${v.nodes.length})`).join("\n")).toHaveLength(0);
}

test.describe("user guide", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("loads, is noindex and has no accessibility problems", async ({ page }) => {
    const res = await page.goto(GUIDE);
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle("Lidr.io user guide");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("User guide");
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Contents" })).toBeVisible();
    // No script on the page: the /admin/* CSP forbids inline script and the guide needs none.
    await expect(page.locator("script")).toHaveCount(0);
    await axe(page);
    await shot(page, "12-guide-desktop");
  });

  test("headings go down one level at a time", async ({ page }) => {
    await page.goto(GUIDE);
    const levels = await page.locator("h1, h2, h3, h4, h5, h6").evaluateAll((hs) => hs.map((h) => Number(h.tagName[1])));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1], `heading ${i}`).toBeLessThanOrEqual(1);
  });

  test("every contents link goes to a section on the page", async ({ page }) => {
    await page.goto(GUIDE);
    const hrefs = await page.getByRole("navigation", { name: "Contents" }).locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
    expect(hrefs.length).toBeGreaterThan(10);
    for (const href of hrefs) {
      expect(href).toMatch(/^#[a-z0-9-]+$/);
      await expect(page.locator(href), href).toHaveCount(1);
    }
  });

  test("no broken links to lidr.io pages or sections", async ({ page }) => {
    await page.goto(GUIDE);
    const hrefs = [...new Set(await page.locator("a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? "")))];
    const local = hrefs.filter((h) => h.startsWith("#"));
    const site = hrefs.filter((h) => h.startsWith("/"));
    expect(site).toEqual(expect.arrayContaining(["/admin/", "/admin/seo/"]));
    for (const href of local) await expect(page.locator(href), href).toHaveCount(1);
    for (const href of site) {
      const r = await page.request.get(href);
      expect(r.status(), href).toBe(200);
    }
  });

  test("the SEO report links to the guide", async ({ page }) => {
    await page.route("https://api.github.com/**", (route) => route.fulfill({ status: 503, json: {} }));
    await page.goto("/admin/seo/");
    const link = page.getByRole("link", { name: "User guide" });
    await expect(link).toHaveAttribute("href", GUIDE);
    await expect(page.getByRole("link", { name: "Open the admin portal" })).toBeVisible();
  });
});

test.describe("user guide on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("fits the screen with no sideways scrolling and stays accessible", async ({ page }) => {
    await page.goto(GUIDE);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await axe(page);
    await shot(page, "13-guide-mobile");
  });
});
