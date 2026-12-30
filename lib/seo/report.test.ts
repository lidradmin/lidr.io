// lib/seo/report.test.ts
import { describe, expect, test } from "vitest";
import { EMPTY_BLOG, type BuiltPost } from "../blog/types";
import { buildSeoReport, failedSeoReport, fixLink } from "./report";
import { EMPTY_SEO } from "./types";

const post = (slug: string, title: string, extra: Partial<BuiltPost> = {}): BuiltPost => ({ slug, title, description: "d".repeat(80), date: "2027-02-01", tags: [], html: "", readingMinutes: 1, related: [], ogImage: "/x.png", source: "current", ...extra });
const now = "2026-12-30T12:00:00Z";

describe("buildSeoReport", () => {
  test("groups issues with Fix links", () => {
    const r = buildSeoReport({
      seo: EMPTY_SEO,
      issues: [
        { severity: "error", message: "Bad title", target: { collection: "seo-pages", entry: "pricing", field: "title" } },
        { severity: "warning", message: "Chain", target: { collection: "seo-redirects", entry: "broken-chain", field: "to" } },
      ],
      blog: EMPTY_BLOG,
      now,
    });
    expect(r.mustFix).toEqual([{ message: "Bad title", fix: "/admin/#/collections/seo-pages/entries/pricing" }]);
    expect(r.shouldFix).toContainEqual({ message: "Chain", fix: "/admin/#/collections/seo-redirects/entries/broken-chain" });
    expect(r.generatedAt).toBe(now);
  });

  test("Fix links follow Decap's entry routes", () => {
    expect(fixLink({ collection: "settings", entry: "authors", field: "eoin.photo" })).toBe("/admin/#/collections/settings/entries/authors");
    expect(fixLink({ collection: "seo-settings", entry: "site" })).toBe("/admin/#/collections/seo-settings/entries/site");
    expect(fixLink({ collection: "blog", entry: "my-post" })).toBe("/admin/#/collections/blog/entries/my-post");
    expect(fixLink({ collection: "seo-redirects" })).toBe("/admin/#/collections/seo-redirects");
  });

  test("flags default text that is too long, duplicate titles, missing authors and hidden items", () => {
    const r = buildSeoReport({
      seo: { ...EMPTY_SEO, pages: { terms: { noindex: true } } },
      issues: [],
      blog: { ...EMPTY_BLOG, posts: [post("a", "Same"), post("c", "Same"), post("b", "Same", { noindex: true })], tags: [{ slug: "t", name: "T", description: "", count: 1 }] },
      now,
    });
    expect(r.shouldFix.some((x) => x.message.includes("Home"))).toBe(true); // Home's default title is over 60 characters
    expect(r.shouldFix.some((x) => x.message.includes("Terms of service"))).toBe(false); // hidden: length doesn't matter
    const dup = r.shouldFix.find((x) => x.message.includes("same title"));
    expect(dup?.message).toContain("/blog/a/, /blog/c/");
    expect(dup?.message).not.toContain("/blog/b/"); // hidden posts are ignored
    expect(r.shouldFix.some((x) => x.message.includes("no author"))).toBe(true);
    expect(r.hidden.map((x) => x.message)).toEqual(expect.arrayContaining([expect.stringContaining("Terms of service"), expect.stringContaining("/blog/b/")]));
    expect(r.info.some((x) => x.message.includes("only one post"))).toBe(true);
  });

  test("duplicate titles compare pages and posts; a hidden page is ignored", () => {
    const pages = { pricing: { title: "Shared title here" }, about: { title: "Shared title here" }, terms: { title: "Shared title here", noindex: true } };
    const r = buildSeoReport({ seo: { ...EMPTY_SEO, pages }, issues: [], blog: { ...EMPTY_BLOG, posts: [post("p", "shared title here")] }, now });
    const dup = r.shouldFix.filter((x) => x.message.includes("same title"));
    expect(dup).toHaveLength(1);
    expect(dup[0].message).toContain("About, Pricing, /blog/p/");
    expect(dup[0].message).not.toContain("Terms");
  });

  test("one share-image row, not one per page", () => {
    const r = buildSeoReport({ seo: EMPTY_SEO, issues: [], blog: EMPTY_BLOG, now });
    expect(r.info.filter((x) => x.message.includes("share image"))).toEqual([{ message: expect.stringContaining("No page has a share image"), fix: "/admin/#/collections/seo-settings/entries/site" }]);
    const withDefault = buildSeoReport({ seo: { ...EMPTY_SEO, site: { defaultShareImage: "/images/blog/seo/x.jpg" } }, issues: [], blog: EMPTY_BLOG, now });
    expect(withDefault.info.filter((x) => x.message.includes("share image"))).toEqual([]);
  });

  test("build problems that aren't about one entry: errors under must fix, warnings under should fix", () => {
    const r = buildSeoReport({
      seo: EMPTY_SEO,
      issues: [],
      notes: [
        { severity: "error", message: "seo/pages/pricing.yml couldn't be read" },
        { severity: "warning", message: "For developers: the page list is out of date" },
      ],
      blog: EMPTY_BLOG,
      now,
    });
    expect(r.mustFix).toEqual([{ message: "seo/pages/pricing.yml couldn't be read" }]);
    expect(r.shouldFix[0]).toEqual({ message: "For developers: the page list is out of date" });
  });

  test("site settings and redirects are summarised", () => {
    const r = buildSeoReport({ seo: { ...EMPTY_SEO, redirects: [{ from: "/a/", to: "/b/" }], site: { aiCrawlers: "block", verification: { google: "x" } }, contentCommit: "abc" }, issues: [], blog: EMPTY_BLOG, now });
    expect(r).toMatchObject({ redirects: [{ from: "/a/", to: "/b/" }], aiCrawlers: "block", verification: { google: true, bing: false }, contentCommit: "abc" });
  });

  test("failed report has one must-fix row", () => {
    expect(failedSeoReport(now, null).mustFix).toEqual([{ message: expect.stringContaining("couldn't be built") }]);
  });
});
