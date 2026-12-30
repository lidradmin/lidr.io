// lib/seo/types.ts
import type { PageKey, ProfileKey } from "./rules";

export type PageOverride = { title?: string; description?: string; shareImage?: string; shareImageAlt?: string; noindex?: boolean };
export type Redirect = { id: string; from: string; to: string; note?: string };
export type SiteSettings = {
  defaultShareImage?: string;
  defaultShareImageAlt?: string;
  profiles?: Partial<Record<ProfileKey, string>>;
  verification?: { google?: string; bing?: string };
  aiCrawlers?: "allow" | "block";
};
export type Author = { slug: string; name: string; role?: string; bio?: string; photo?: string; photoAlt?: string; linkedin?: string };
export type SeoContent = { pages: Partial<Record<PageKey, PageOverride>>; redirects: Redirect[]; site: SiteSettings; authors: Author[] };

export type SeoCollection = "seo-pages" | "seo-redirects" | "seo-settings" | "settings" | "blog";
export type SeoIssue = { severity: "error" | "warning"; message: string; target: { collection: SeoCollection; entry?: string; field?: string } };

export type ResolvedImage = { url: string; width: number; height: number };
/** What the build writes to .blog/seo.json (valid entries only). */
export type SeoData = {
  pages: Partial<Record<PageKey, PageOverride>>;
  redirects: { from: string; to: string }[];
  site: SiteSettings;
  authors: Author[];
  images: Record<string, ResolvedImage>;
  contentCommit: string | null;
};

export const EMPTY_SEO_CONTENT: SeoContent = { pages: {}, redirects: [], site: {}, authors: [] };
export const EMPTY_SEO: SeoData = { pages: {}, redirects: [], site: {}, authors: [], images: {}, contentCommit: null };
