import type { Metadata, MetadataRoute } from "next";
import { AI_BOTS } from "./rules";
import type { SeoData } from "./types";

export function robotsRules(seo: SeoData): MetadataRoute.Robots["rules"] {
  const base = { userAgent: "*", allow: "/", disallow: "/admin/" };
  if (seo.site.aiCrawlers !== "block") return base;
  return [base, { userAgent: [...AI_BOTS], disallow: "/" }];
}

/** Editor profiles replace the hard-coded link for the same network (by key); other networks are appended. */
export function sameAsLinks(base: Record<string, string>, seo: SeoData): string[] {
  const merged = { ...base };
  for (const [net, url] of Object.entries(seo.site.profiles ?? {})) if (url) merged[net] = url;
  const seen = new Set<string>();
  return Object.values(merged).filter((url) => {
    const k = url.replace(/\/+$/, "").toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function siteMetadataPatch(seo: SeoData): { verification?: Metadata["verification"]; openGraphImages?: { url: string; width: number; height: number; alt: string }[] } {
  const out: ReturnType<typeof siteMetadataPatch> = {};
  const v = seo.site.verification;
  if (v?.google || v?.bing) out.verification = { ...(v.google ? { google: v.google } : {}), ...(v.bing ? { other: { "msvalidate.01": v.bing } } : {}) };
  const img = seo.site.defaultShareImage ? seo.images[seo.site.defaultShareImage] : undefined;
  if (img) out.openGraphImages = [{ ...img, alt: seo.site.defaultShareImageAlt ?? "" }];
  return out;
}

/** Serialise JSON-LD for an inline <script>: editor-controlled text can't close the tag. */
export function jsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
