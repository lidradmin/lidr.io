/** A problem found in a post. "hard" = the post can't be published as-is. */
export type Problem = {
  level: "hard" | "soft";
  field: string;
  message: string;
  /** Raw technical detail (e.g. parser message), not shown to authors by default. */
  detail?: string;
  /** SEO problems only (report key "_seo"): "error" = the setting was ignored, "warning" = it still works but could be better. */
  seo?: "error" | "warning";
};

export type TagDef = { slug: string; name: string; description: string; seoTitle?: string; seoDescription?: string; noindex?: boolean };

/** Validated front-matter. */
export type PostMeta = {
  slug: string;
  title: string;
  description: string;
  date: string; // YYYY-MM-DD
  updated?: string; // YYYY-MM-DD
  tags: string[]; // tag slugs, all known
  cover?: string; // e.g. /images/blog/<slug>/cover.jpg
  coverAlt?: string;
  draft: boolean;
  redirectTo?: string;
  canonical?: string;
  author?: string; // author slug from authors.yml
  shareImage?: string; // e.g. /images/blog/<slug>/share.jpg (only kept with shareImageAlt)
  shareImageAlt?: string;
  noindex: boolean; // hide from Google (stays on the blog)
};

export type ImageRef = {
  src: string; // JPEG fallback, 1600w max
  srcset: string; // WebP srcset
  width: number;
  height: number;
  alt: string;
};

export type BuiltPost = {
  slug: string;
  title: string;
  description: string;
  date: string;
  updated?: string;
  tags: string[];
  cover?: ImageRef;
  html: string;
  readingMinutes: number;
  related: string[]; // slugs
  canonical?: string;
  ogImage: string; // site-relative path
  source: "current" | "last-good";
  author?: { slug: string; name: string; role?: string; bio?: string; linkedin?: string; photo?: { url: string; alt: string } };
  share?: ImageRef;
  /** Hidden from Google: robots noindex, not in the sitemap or RSS; still listed on the blog. */
  noindex?: boolean;
};

export type RetiredPost = { slug: string; redirectTo?: string };

export type TagPage = TagDef & { count: number };

export type BlogData = {
  enabled: boolean;
  posts: BuiltPost[]; // newest first
  tags: TagPage[]; // only tags with count > 0
  redirects: { from: string; to: string }[];
  /**
   * Slugs that were once live but no longer are (hidden, deleted or redirected).
   * They keep a small "no longer available" page so the old page can't linger in
   * the CDN cache. Never includes a live post's slug.
   */
  retired: RetiredPost[];
};

/** Problems per post slug ("_tags" / "_content" for non-post issues). */
export type BlogReport = { problems: Record<string, Problem[]> };

export const EMPTY_BLOG: BlogData = {
  enabled: false,
  posts: [],
  tags: [],
  redirects: [],
  retired: [],
};
