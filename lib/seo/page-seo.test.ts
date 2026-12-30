// lib/seo/page-seo.test.ts
import type { Metadata } from "next";
import { describe, expect, test } from "vitest";
import { SITE_OPEN_GRAPH } from "./defaults";
import { applyPageSeo } from "./page-seo";
import { EMPTY_SEO, type SeoData } from "./types";

const base: Metadata = {
  title: "Pricing",
  description: "Old description",
  alternates: { canonical: "https://lidr.io/pricing/" },
  openGraph: { title: "Pricing - Lidr.io", description: "Old description", url: "https://lidr.io/pricing/", type: "article" },
};
const seo = (s: Partial<SeoData>): SeoData => ({ ...EMPTY_SEO, ...s });
const IMG = { url: "https://lidr.io/images/blog/seo/team-1600.jpg", width: 1600, height: 900 };

describe("applyPageSeo", () => {
  test("no overrides returns the base object unchanged (same reference)", () => {
    expect(applyPageSeo("pricing", base, EMPTY_SEO)).toBe(base);
  });
  test("title and description update metadata and share tags", () => {
    const m = applyPageSeo("pricing", base, seo({ pages: { pricing: { title: "Plans", description: "New description" } } }));
    expect(m.title).toBe("Plans");
    expect(m.description).toBe("New description");
    expect(m.openGraph).toMatchObject({ title: "Plans - Lidr.io", description: "New description", url: "https://lidr.io/pricing/", type: "article" });
    expect(m.alternates).toEqual(base.alternates);
  });
  test("Home's share title has no suffix", () => {
    const m = applyPageSeo("home", { title: "Old", openGraph: { title: "Old" } }, seo({ pages: { home: { title: "Lidr.io photo reports" } } }));
    expect(m.openGraph?.title).toBe("Lidr.io photo reports");
  });
  test("page share image, else site default image", () => {
    const withPage = applyPageSeo("pricing", base, seo({ pages: { pricing: { shareImage: "/p.jpg", shareImageAlt: "Team" } }, images: { "/p.jpg": IMG } }));
    expect(withPage.openGraph?.images).toEqual([{ ...IMG, alt: "Team" }]);
    expect(withPage.twitter).toEqual({ card: "summary_large_image", images: [IMG.url] });
    const withDefault = applyPageSeo("pricing", base, seo({ site: { defaultShareImage: "/d.jpg", defaultShareImageAlt: "App" }, images: { "/d.jpg": IMG } }));
    expect(withDefault.openGraph?.images).toEqual([{ ...IMG, alt: "App" }]);
  });
  test("noindex", () => {
    expect(applyPageSeo("terms", base, seo({ pages: { terms: { noindex: true } } })).robots).toEqual({ index: false, follow: true });
  });
  test("a page with no openGraph keeps the layout's share defaults (images, siteName, locale) and adds only its title", () => {
    const m = applyPageSeo("download", {}, seo({ pages: { download: { title: "Download Lidr.io" } } }));
    expect(m.openGraph).toEqual({ ...SITE_OPEN_GRAPH, title: "Download Lidr.io - Lidr.io" });
    expect(m.openGraph).toHaveProperty("images");
    expect(m.openGraph).not.toHaveProperty("type");
  });
  test("the fallback is a copy: overriding the image doesn't change the shared constant", () => {
    const before = structuredClone(SITE_OPEN_GRAPH);
    const m = applyPageSeo("download", {}, seo({ pages: { download: { shareImage: "/p.jpg", shareImageAlt: "X" } }, images: { "/p.jpg": IMG } }));
    expect(m.openGraph?.images).toEqual([{ ...IMG, alt: "X" }]);
    expect(SITE_OPEN_GRAPH).toEqual(before);
  });
});
