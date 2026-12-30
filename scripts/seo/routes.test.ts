import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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
  test("route groups add no URL segment; dynamic and private folders are skipped", () => {
    const dir = mkdtempSync(join(tmpdir(), "routes-"));
    const page = (...p: string[]) => {
      mkdirSync(join(dir, ...p), { recursive: true });
      writeFileSync(join(dir, ...p, "page.tsx"), "");
    };
    page();
    page("(marketing)", "about");
    page("(marketing)", "(nested)", "pricing");
    page("blog", "[slug]");
    page("_private", "x");
    expect(listRoutes(dir)).toEqual(["/", "/about/", "/pricing/"]);
  });
});
