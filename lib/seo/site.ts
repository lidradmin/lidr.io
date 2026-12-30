import type { Metadata, MetadataRoute } from "next";
import { AI_BOTS } from "./rules";
import type { SeoData } from "./types";

export function robotsRules(seo: SeoData): MetadataRoute.Robots["rules"] {
  const base = { userAgent: "*", allow: "/", disallow: "/admin/" };
  if (seo.site.aiCrawlers !== "block") return base;
  return [base, { userAgent: [...AI_BOTS], disallow: "/" }];
}

export function sameAsLinks(base: string[], seo: SeoData): string[] {
  const out = [...base];
  for (const url of Object.values(seo.site.profiles ?? {})) if (url && !out.includes(url)) out.push(url);
  return out;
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
