// lib/seo/rules.test.ts
import { describe, expect, test } from "vitest";
import { HIDEABLE_PAGES, PAGE_KEYS, PAGE_PATHS, PROFILE_HOSTS, PROFILE_LABELS, charCount, displayedTitle } from "./rules";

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
  test("charCount counts what people see", () => {
    expect(charCount("abc")).toBe(3);
    expect(charCount("👍🏽")).toBe(1);
    expect(charCount("é")).toBe(1);
  });
  test("every profile has a label", () => {
    expect(Object.keys(PROFILE_LABELS).sort()).toEqual(Object.keys(PROFILE_HOSTS).sort());
    expect(PROFILE_LABELS.x).toBe("X");
  });
});
