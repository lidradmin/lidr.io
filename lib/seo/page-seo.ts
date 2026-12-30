import type { Metadata } from "next";
import { SITE_OPEN_GRAPH } from "./defaults";
import { SHARE_TITLE_SUFFIX, type PageKey } from "./rules";
import type { SeoData } from "./types";

type OpenGraph = NonNullable<Metadata["openGraph"]>;

/** Base metadata + valid overrides. With nothing to apply, returns `base` itself so output is byte-identical. */
export function applyPageSeo(key: PageKey, base: Metadata, seo: SeoData): Metadata {
  const o = seo.pages[key] ?? {};
  const imgPath = o.shareImage ?? seo.site.defaultShareImage;
  const imgAlt = o.shareImage ? o.shareImageAlt : seo.site.defaultShareImageAlt;
  const resolved = imgPath ? seo.images[imgPath] : undefined;
  const image = resolved ? { ...resolved, alt: imgAlt ?? "" } : undefined;
  if (!o.title && !o.description && !image && !o.noindex) return base;

  const m: Metadata = { ...base };
  const og = { ...(base.openGraph ?? structuredClone(SITE_OPEN_GRAPH)) } as OpenGraph & Record<string, unknown>;
  if (o.title) {
    m.title = o.title;
    og.title = key === "home" ? o.title : `${o.title}${SHARE_TITLE_SUFFIX}`;
  }
  if (o.description) {
    m.description = o.description;
    og.description = o.description;
  }
  if (image) {
    og.images = [image];
    m.twitter = { card: "summary_large_image", images: [image.url] };
  }
  if (base.openGraph || o.title || o.description || image) m.openGraph = og;
  if (o.noindex) m.robots = { index: false, follow: true };
  return m;
}
