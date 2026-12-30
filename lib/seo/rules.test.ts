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
