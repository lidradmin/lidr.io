import { describe, expect, test } from "vitest";
import { jsonLd, robotsRules, sameAsLinks, siteMetadataPatch } from "./site";
import { EMPTY_SEO } from "./types";

const BASE_SAME_AS = { facebook: "https://www.facebook.com/lidr.io", linkedin: "https://www.linkedin.com/company/lidr-io", tiktok: "https://www.tiktok.com/@lidr.io" };
const BASE_LIST = Object.values(BASE_SAME_AS);

describe("site-wide SEO", () => {
  test("robots: unchanged object when AI is allowed", () => {
    expect(robotsRules(EMPTY_SEO)).toEqual({ userAgent: "*", allow: "/", disallow: "/admin/" });
  });
  test("robots: blocks AI bots when switched off", () => {
    const rules = robotsRules({ ...EMPTY_SEO, site: { aiCrawlers: "block" } });
    expect(Array.isArray(rules)).toBe(true);
    expect(rules).toContainEqual(expect.objectContaining({ userAgent: expect.arrayContaining(["GPTBot", "ClaudeBot"]), disallow: "/" }));
  });
  test("sameAs: unchanged without profiles", () => {
    expect(sameAsLinks(BASE_SAME_AS, EMPTY_SEO)).toEqual(BASE_LIST);
  });
  test("sameAs: an editor profile replaces the same network in place; new networks are appended", () => {
    const out = sameAsLinks(BASE_SAME_AS, { ...EMPTY_SEO, site: { profiles: { linkedin: "https://www.linkedin.com/company/new", x: "https://x.com/lidr" } } });
    expect(out).toEqual([BASE_LIST[0], "https://www.linkedin.com/company/new", BASE_LIST[2], "https://x.com/lidr"]);
  });
  test("sameAs: dedupes case-insensitively ignoring trailing slash", () => {
    const out = sameAsLinks(BASE_SAME_AS, { ...EMPTY_SEO, site: { profiles: { x: "https://www.facebook.com/Lidr.io/" } } });
    expect(out).toEqual(BASE_LIST);
  });
  test("metadata patch: verification codes and default share image", () => {
    expect(siteMetadataPatch(EMPTY_SEO)).toEqual({});
    const img = { url: "https://lidr.io/i.jpg", width: 1200, height: 630 };
    expect(siteMetadataPatch({ ...EMPTY_SEO, site: { verification: { google: "g".repeat(20), bing: "A".repeat(32) }, defaultShareImage: "/d.jpg", defaultShareImageAlt: "App" }, images: { "/d.jpg": img } })).toEqual({
      verification: { google: "g".repeat(20), other: { "msvalidate.01": "A".repeat(32) } },
      openGraphImages: [{ ...img, alt: "App" }],
    });
  });
  test("jsonLd: text containing </script> cannot break out of the script tag", () => {
    const evil = "https://x.com/a</script><script>alert(1)</script>";
    const out = jsonLd({ sameAs: sameAsLinks(BASE_SAME_AS, { ...EMPTY_SEO, site: { profiles: { x: evil } } }) });
    expect(out).not.toContain("<");
    expect(JSON.parse(out).sameAs).toContain(evil);
  });
  test("jsonLd: output without '<' is plain JSON.stringify", () => {
    const v = { a: "b", n: [1, 2] };
    expect(jsonLd(v)).toBe(JSON.stringify(v));
  });
});
