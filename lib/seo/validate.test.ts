// lib/seo/validate.test.ts
import { describe, expect, test } from "vitest";
import { normaliseTarget, parseVerification, profileOk, validateAuthors, validateSeo, type SeoContext } from "./validate";
import { EMPTY_SEO_CONTENT, type SeoContent } from "./types";

const ctx: SeoContext = {
  routes: ["/", "/about/", "/features/", "/pricing/", "/blog/"],
  postSlugs: ["snagging-photos"],
  topicSlugs: ["site-photos"],
  retired: [{ from: "/blog/old-post/", to: "/blog/snagging-photos/" }],
};
const run = (c: Partial<SeoContent>) => validateSeo({ ...EMPTY_SEO_CONTENT, ...c }, ctx);
const r = (id: string, from: string, to: string) => ({ id, from, to });

describe("pages", () => {
  test("keeps valid overrides", () => {
    const { valid, issues } = run({ pages: { pricing: { title: "Pricing for site teams", description: "Simple plans for construction teams of every size, with a free trial." } } });
    expect(issues).toEqual([]);
    expect(valid.pages.pricing?.title).toBe("Pricing for site teams");
  });
  test("counts the displayed title including the suffix", () => {
    const title = "x".repeat(51); // 51 + " | Lidr.io" (10) = 61
    const { valid, issues } = run({ pages: { pricing: { title } } });
    expect(valid.pages.pricing?.title).toBeUndefined();
    expect(issues[0]).toMatchObject({ severity: "error", target: { collection: "seo-pages", entry: "pricing", field: "title" } });
    expect(issues[0].message).toContain("61 characters");
  });
  test("Home has no suffix", () => {
    expect(run({ pages: { home: { title: "x".repeat(60) } } }).issues).toEqual([]);
  });
  test("key pages can't be hidden; legal pages can", () => {
    const { valid, issues } = run({ pages: { pricing: { noindex: true }, terms: { noindex: true } } });
    expect(valid.pages.pricing?.noindex).toBeUndefined();
    expect(valid.pages.terms?.noindex).toBe(true);
    expect(issues).toHaveLength(1);
  });
  test("share image needs alt text", () => {
    const { valid, issues } = run({ pages: { about: { shareImage: "/images/blog/seo/team.jpg" } } });
    expect(valid.pages.about?.shareImage).toBeUndefined();
    expect(issues[0].target.field).toBe("shareImageAlt");
  });
});

describe("redirects", () => {
  test("keeps a valid redirect and normalises full lidr.io URLs", () => {
    const { valid, issues } = run({ redirects: [r("a", "/old-features/", "https://lidr.io/features")] });
    expect(issues).toEqual([]);
    expect(valid.redirects).toEqual([{ id: "a", from: "/old-features/", to: "/features/" }]);
  });
  test.each([
    ["/", "/features/", "from"],
    ["/admin/x/", "/features/", "from"],
    ["/blog/tag/x/", "/features/", "from"],
    ["/Old/", "/features/", "from"],
    ["/old/", "https://example.com/", "to"],
    ["/old/", "/old/", "to"],
  ])("rejects %s → %s", (from, to, field) => {
    const { valid, issues } = run({ redirects: [r("a", from, to)] });
    expect(valid.redirects).toEqual([]);
    expect(issues[0]).toMatchObject({ severity: "error", target: { field } });
  });
  test("rejects a live page, a live post, a topic page and a retired post as the old address", () => {
    const { valid, issues } = run({ redirects: [r("a", "/pricing/", "/features/"), r("b", "/blog/snagging-photos/", "/features/"), r("c", "/blog/old-post/", "/features/")] });
    expect(valid.redirects).toEqual([]);
    expect(issues).toHaveLength(3);
  });
  test("duplicates keep the first by id", () => {
    const { valid, issues } = run({ redirects: [r("b", "/x/", "/about/"), r("a", "/x/", "/features/")] });
    expect(valid.redirects.map((x) => x.id)).toEqual(["a"]);
    expect(issues[0].target.entry).toBe("b");
  });
  test("chains are rejected with the direct target suggested", () => {
    const { valid, issues } = run({ redirects: [r("a", "/one/", "/two/"), r("b", "/two/", "/features/")] });
    expect(valid.redirects.map((x) => x.id)).toEqual(["b"]);
    expect(issues[0].message).toContain("Point this redirect straight to /features/");
  });
  test("chains through a retired post are rejected too", () => {
    const { issues } = run({ redirects: [r("a", "/one/", "/blog/old-post/")] });
    expect(issues[0].message).toContain("/blog/snagging-photos/");
  });
  test("loops are rejected", () => {
    const { valid, issues } = run({ redirects: [r("a", "/one/", "/two/"), r("b", "/two/", "/one/")] });
    expect(valid.redirects).toEqual([]);
    expect(issues.every((i) => i.message.includes("loop"))).toBe(true);
  });
  test("a target that isn't a page is a warning and the redirect is kept", () => {
    const { valid, issues } = run({ redirects: [r("a", "/one/", "/nowhere/")] });
    expect(valid.redirects).toHaveLength(1);
    expect(issues[0].severity).toBe("warning");
  });
});

describe("site", () => {
  test("verification accepts a code or a full meta tag", () => {
    expect(parseVerification("google", '<meta name="google-site-verification" content="abcdefghijklmnopqrstuvwxyz12" />')).toBe("abcdefghijklmnopqrstuvwxyz12");
    expect(parseVerification("bing", "0123456789ABCDEF0123456789ABCDEF")).toBe("0123456789ABCDEF0123456789ABCDEF");
    expect(parseVerification("bing", "nope")).toBeNull();
  });
  test("profiles must be https on the right site", () => {
    expect(profileOk("linkedin", "https://www.linkedin.com/company/lidr-io")).toBe(true);
    expect(profileOk("linkedin", "https://evil.com/linkedin.com")).toBe(false);
    expect(profileOk("x", "http://x.com/lidr")).toBe(false);
  });
  test("invalid site fields are dropped", () => {
    const { valid, issues } = run({ site: { aiCrawlers: "maybe" as "allow", verification: { google: "bad" }, profiles: { facebook: "https://facebook.com/lidr.io" } } });
    expect(valid.site).toEqual({ profiles: { facebook: "https://facebook.com/lidr.io" } });
    expect(issues).toHaveLength(2);
  });
  test("normaliseTarget", () => {
    expect(normaliseTarget("/features")).toBe("/features/");
    expect(normaliseTarget("https://www.lidr.io/")).toBe("/");
    expect(normaliseTarget("/a?b")).toBeNull();
  });
});

describe("authors", () => {
  test("drops invalid and duplicate authors; photo needs alt", () => {
    const { valid, issues } = validateAuthors([
      { slug: "eoin", name: "Eoin", photo: "/images/blog/authors/eoin.jpg" },
      { slug: "eoin", name: "Eoin again" },
      { slug: "Bad Slug", name: "X" },
      { slug: "ann", name: "" },
    ]);
    expect(valid).toEqual([{ slug: "eoin", name: "Eoin" }]);
    expect(issues).toHaveLength(4);
  });
});
