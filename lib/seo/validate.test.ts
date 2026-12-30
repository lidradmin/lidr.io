// lib/seo/validate.test.ts
import { describe, expect, test } from "vitest";
import { normaliseFrom, normaliseTarget, parseVerification, profileOk, redirectRowIssues, validateAuthors, validateSeo, type SeoContext } from "./validate";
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
  test("share image must be uploaded to the SEO images folder", () => {
    const { valid, issues } = run({ pages: { about: { shareImage: "/images/blog/posts/team.jpg", shareImageAlt: "The team on site" } } });
    expect(valid.pages.about).toBeUndefined();
    expect(issues[0]).toMatchObject({ severity: "error", target: { field: "shareImage" } });
    expect(issues[0].message).toContain("isn't an uploaded photo");
  });
  test("share image alt text over the limit drops the image", () => {
    const { valid, issues } = run({ pages: { about: { shareImage: "/images/blog/seo/team.jpg", shareImageAlt: "x".repeat(201) } } });
    expect(valid.pages.about).toBeUndefined();
    expect(issues[0]).toMatchObject({ severity: "error", target: { field: "shareImageAlt" } });
    expect(issues[0].message).toContain("200 characters");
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
  test("rejects an old address the site's own _redirects already handles", () => {
    const { valid, issues } = validateSeo({ ...EMPTY_SEO_CONTENT, redirects: [r("a", "/sign-up", "/features/"), r("b", "/other/", "/features/")] }, { ...ctx, reserved: ["/sign-up/"] });
    expect(valid.redirects.map((x) => x.id)).toEqual(["b"]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: "error", target: { entry: "a", field: "from" } });
    expect(issues[0].message).toContain("/sign-up/ is already redirected by the site itself, so this redirect would never be used. It was ignored.");
  });
  test("a reserved entry ending in * reserves every address starting with it", () => {
    const { valid, issues } = validateSeo(
      { ...EMPTY_SEO_CONTENT, redirects: [r("a", "/old/", "/features/"), r("b", "/old/deep/page", "/features/"), r("c", "/older/", "/features/")] },
      { ...ctx, reserved: ["/old/*"] },
    );
    expect(valid.redirects.map((x) => x.id)).toEqual(["c"]);
    expect(issues.map((i) => i.target.entry)).toEqual(["a", "b"]);
    expect(issues[1].message).toContain("/old/deep/page/ is already redirected by the site itself, so this redirect would never be used. It was ignored.");
  });
  test("duplicates keep the first by id", () => {
    const { valid, issues } = run({ redirects: [r("b", "/x/", "/about/"), r("a", "/x/", "/features/")] });
    expect(valid.redirects.map((x) => x.id)).toEqual(["a"]);
    expect(issues[0].target.entry).toBe("b");
  });
  test("chains are kept, sent straight to the final address, with a warning", () => {
    const { valid, issues } = run({ redirects: [r("a", "/one/", "/two/"), r("b", "/two/", "/three/"), r("c", "/three/", "/features/")] });
    expect(valid.redirects).toEqual([r("a", "/one/", "/features/"), r("b", "/two/", "/features/"), r("c", "/three/", "/features/")]);
    expect(issues.map((i) => [i.severity, i.target.entry, i.target.field])).toEqual([
      ["warning", "a", "to"],
      ["warning", "b", "to"],
    ]);
    expect(issues[0].message).toContain("/two/ itself redirects to /features/, so this now goes straight to /features/. Change the new address to /features/ to tidy this up.");
  });
  test("chains through a retired post are kept, sent to the retired post's target", () => {
    const { valid, issues } = run({ redirects: [r("a", "/one/", "/blog/old-post/")] });
    expect(valid.redirects).toEqual([r("a", "/one/", "/blog/snagging-photos/")]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: "warning", target: { entry: "a", field: "to" } });
    expect(issues[0].message).toContain("/blog/old-post/ itself redirects to /blog/snagging-photos/");
  });
  test("loops, and redirects leading into them, are rejected", () => {
    const { valid, issues } = run({ redirects: [r("a", "/one/", "/two/"), r("b", "/two/", "/one/"), r("c", "/zero/", "/one/")] });
    expect(valid.redirects).toEqual([]);
    expect(issues.map((i) => [i.severity, i.target.entry])).toEqual([
      ["error", "a"],
      ["error", "b"],
      ["error", "c"],
    ]);
    expect(issues[0].message).toContain("is part of a redirect loop");
    expect(issues[1].message).toContain("is part of a redirect loop");
    expect(issues[2].message).toContain("leads into a redirect loop");
  });
  test("numbered blog list pages count as pages for the new address", () => {
    expect(run({ redirects: [r("a", "/one/", "/blog/page/2/")] }).issues).toEqual([]);
  });
  test("old addresses are normalised like new ones", () => {
    const { valid, issues } = run({ redirects: [r("a", "https://lidr.io/old-a", "/features/"), r("b", "https://www.lidr.io/old-b/", "/features/"), r("c", "/old-c", "/features/")] });
    expect(issues).toEqual([]);
    expect(valid.redirects.map((x) => x.from)).toEqual(["/old-a/", "/old-b/", "/old-c/"]);
  });
  test("a normalised old address still counts for duplicates", () => {
    const { valid, issues } = run({ redirects: [r("a", "/x/", "/about/"), r("b", "https://lidr.io/x", "/features/")] });
    expect(valid.redirects.map((x) => x.id)).toEqual(["a"]);
    expect(issues[0].target.entry).toBe("b");
  });
  test("old address messages say what's wrong", () => {
    expect(redirectRowIssues("/Old-Page/", "/features/")[0]).toMatchObject({ field: "from", message: expect.stringContaining("must be lowercase") });
    expect(redirectRowIssues("https://lidr.io/Old", "/features/")[0].message).toContain("must be lowercase");
    expect(redirectRowIssues("https://example.com/old/", "/features/")[0].message).toContain("must be a lidr.io address like /old-page/");
    expect(redirectRowIssues("/old page/", "/features/")[0].message).toContain("must be a lidr.io address like /old-page/");
    expect(redirectRowIssues("https://www.lidr.io/old", "/old/")).toEqual([{ field: "to", message: "A redirect can't point to itself." }]);
    expect(normaliseFrom(" https://lidr.io/Old ")).toBe("/Old/");
  });
  test("a note over the limit is dropped with a warning; the redirect stays", () => {
    const { valid, issues } = run({ redirects: [{ ...r("a", "/one/", "/features/"), note: "n".repeat(201) }] });
    expect(valid.redirects).toEqual([r("a", "/one/", "/features/")]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: "warning", target: { entry: "a", field: "note" } });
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
    expect(parseVerification("google", "google-site-verification=abcdefghijklmnopqrstuvwxyz12")).toBe("abcdefghijklmnopqrstuvwxyz12");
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
  test("profile links are stored percent-encoded; messages name the site", () => {
    const { valid, issues } = run({ site: { profiles: { linkedin: "https://www.linkedin.com/company/x</script><script>alert(1)</script>", facebook: "https://evil.com/" } } });
    expect(valid.site.profiles?.linkedin).toBe("https://www.linkedin.com/company/x%3C/script%3E%3Cscript%3Ealert(1)%3C/script%3E");
    expect(valid.site.profiles?.linkedin).not.toContain("<");
    expect(issues[0].message).toContain("The Facebook profile");
  });
  test("default share image alt text over the limit drops the image", () => {
    const { valid, issues } = run({ site: { defaultShareImage: "/images/blog/seo/x.jpg", defaultShareImageAlt: "x".repeat(201) } });
    expect(valid.site).toEqual({});
    expect(issues[0].target.field).toBe("defaultShareImageAlt");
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
  test("LinkedIn links are stored percent-encoded; long photo alt text hides the photo", () => {
    const { valid, issues } = validateAuthors([
      { slug: "eoin", name: "Eoin", linkedin: "https://www.linkedin.com/in/x</script><script>alert(1)</script>", photo: "/images/blog/authors/eoin.jpg", photoAlt: "x".repeat(201) },
    ]);
    expect(valid[0].linkedin).not.toContain("<");
    expect(valid[0].linkedin).toBe(new URL("https://www.linkedin.com/in/x</script><script>alert(1)</script>").href);
    expect(valid[0].photo).toBeUndefined();
    expect(issues.map((i) => i.target.field)).toEqual(["eoin.photoAlt"]);
  });
});
