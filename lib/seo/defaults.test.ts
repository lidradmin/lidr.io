// lib/seo/defaults.test.ts
// Guards PAGE_METADATA against drifting from the page files' own literals until
// the pages are switched over to it (then this file can be deleted).
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { BLOG_DESCRIPTION, BLOG_TITLE, PAGE_METADATA } from "./defaults";

const FILES: Record<keyof typeof PAGE_METADATA, string> = {
  home: "app/page.tsx",
  about: "app/about/page.tsx",
  features: "app/features/page.tsx",
  pricing: "app/pricing/page.tsx",
  contact: "app/contact-us/page.tsx",
  privacy: "app/privacy-policy/page.tsx",
  gdpr: "app/gdpr-policy/page.tsx",
  terms: "app/terms-of-service/page.tsx",
  "fair-use": "app/fair-use-policy/page.tsx",
  complaints: "app/complaints-policy/page.tsx",
  "delete-account": "app/delete-account/page.tsx",
};

describe("PAGE_METADATA", () => {
  for (const [key, file] of Object.entries(FILES)) {
    test(`${key} equals the metadata literal in ${file}`, () => {
      const src = readFileSync(file, "utf8");
      const lit = /export const metadata: Metadata = (\{[\s\S]*?\n\});/.exec(src)?.[1];
      expect(lit, "metadata literal not found").toBeTruthy();
      expect(PAGE_METADATA[key as keyof typeof PAGE_METADATA]).toEqual(new Function(`return ${lit}`)());
    });
  }
  test("blog title and description equal app/blog/page.tsx", () => {
    const src = readFileSync("app/blog/page.tsx", "utf8");
    expect(new Function(`return ${/^const TITLE = (.*);$/m.exec(src)![1]}`)()).toBe(BLOG_TITLE);
    expect(new Function(`return ${/^const DESCRIPTION = (.*);$/m.exec(src)![1]}`)()).toBe(BLOG_DESCRIPTION);
  });
});
