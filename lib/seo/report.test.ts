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

  test("post and topic problems from the blog build: author, share image and hide switch, and topic Google text", () => {
    const blogProblems = {
      a: [
        { level: "soft" as const, field: "author", message: "Pick an author so readers and Google can see who wrote this post." },
        { level: "soft" as const, field: "cover", message: "Cover photo not found: x.jpg." },
      ],
      c: [
        { level: "soft" as const, field: "author", message: 'The author "nobody" isn\'t in the author list, so no byline is shown.' },
        { level: "soft" as const, field: "shareImage", message: "Share image not found: s.jpg. Upload it again in the editor." },
        { level: "soft" as const, field: "shareImageAlt", message: "The share image has no description (alt text)." },
        { level: "soft" as const, field: "noindex", message: "Hide switch problem." },
      ],
      draft: [{ level: "soft" as const, field: "author", message: "Pick an author so readers and Google can see who wrote this post." }],
      _tags: [
        { level: "soft" as const, field: "tags.yml", message: 'The Google title for the topic "T" is 90 characters as Google shows it.' },
        { level: "soft" as const, field: "tags.yml", message: 'The Google description for the topic "T" is 20 characters.' },
        { level: "soft" as const, field: "tags.yml", message: 'The tag "t" appears twice. The first one is used.' },
      ],
      _seo: [{ level: "soft" as const, field: "seo", message: "Already in issues" }],
    };
    const r = buildSeoReport({ seo: EMPTY_SEO, issues: [], blogProblems, blog: { ...EMPTY_BLOG, posts: [post("a", "A title"), post("c", "C title")] }, now });
    const blogFix = (slug: string) => `/admin/#/collections/blog/entries/${slug}`;
    expect(r.shouldFix).toContainEqual({ message: "/blog/a/: Pick an author so readers and Google can see who wrote this post.", fix: blogFix("a") });
    expect(r.shouldFix).toContainEqual({ message: '/blog/c/: The author "nobody" isn\'t in the author list, so no byline is shown.', fix: blogFix("c") });
    expect(r.shouldFix).toContainEqual({ message: "/blog/c/: Share image not found: s.jpg. Upload it again in the editor.", fix: blogFix("c") });
    expect(r.shouldFix).toContainEqual({ message: "/blog/c/: The share image has no description (alt text).", fix: blogFix("c") });
    expect(r.shouldFix).toContainEqual({ message: "/blog/c/: Hide switch problem.", fix: blogFix("c") });
    expect(r.shouldFix.some((x) => x.message.includes("Cover photo"))).toBe(false); // not an SEO field
    expect(r.shouldFix.some((x) => x.message.includes("/blog/draft/"))).toBe(false); // not a live post
    expect(r.shouldFix.some((x) => x.message.includes("Already in issues"))).toBe(false); // _seo comes in as issues
    const tagsFix = "/admin/#/collections/settings/entries/tags";
    expect(r.shouldFix).toContainEqual({ message: 'The Google title for the topic "T" is 90 characters as Google shows it.', fix: tagsFix });
    expect(r.shouldFix).toContainEqual({ message: 'The Google description for the topic "T" is 20 characters.', fix: tagsFix });
    expect(r.shouldFix.some((x) => x.message.includes("appears twice"))).toBe(false);
    expect(r.mustFix).toEqual([]);
  });

  test("duplicate descriptions compare visible pages and posts", () => {
    const desc = "A shared description that is long enough to count as a normal Google description.";
    const pages = { pricing: { description: desc }, terms: { description: desc, noindex: true } };
    const r = buildSeoReport({
      seo: { ...EMPTY_SEO, pages },
      issues: [],
      blog: { ...EMPTY_BLOG, posts: [post("p", "P title", { description: desc }), post("h", "H title", { description: desc, noindex: true }), post("q", "Q title")] },
      now,
    });
    const dup = r.shouldFix.filter((x) => x.message.includes("same description") && x.message.includes("Pricing"));
    expect(dup).toHaveLength(1);
    expect(dup[0].message).toBe("These have the same description in Google: Pricing, /blog/p/. Give each its own description.");
    expect(r.shouldFix.some((x) => x.message.includes("same description") && x.message.includes("/blog/q/"))).toBe(false);
  });

  test("site settings and redirects are summarised", () => {
    const r = buildSeoReport({ seo: { ...EMPTY_SEO, redirects: [{ from: "/a/", to: "/b/" }], site: { aiCrawlers: "block", verification: { google: "x" } }, contentCommit: "abc" }, issues: [], blog: EMPTY_BLOG, now });
    expect(r).toMatchObject({ redirects: [{ from: "/a/", to: "/b/" }], aiCrawlers: "block", verification: { google: true, bing: false }, contentCommit: "abc" });
  });

  test("failed report has one must-fix row", () => {
    expect(failedSeoReport(now, null).mustFix).toEqual([{ message: expect.stringContaining("couldn't be built") }]);
  });
});
