// lib/seo/rules.ts
import { RULES } from "../blog/rules";

/** Single source of truth for SEO limits. Used by the build, the editor config, the editor preview, the connector and the report. */
export const PAGE_KEYS = ["home", "about", "features", "pricing", "contact", "download", "blog", "privacy", "gdpr", "terms", "fair-use", "complaints", "delete-account"] as const;
export type PageKey = (typeof PAGE_KEYS)[number];

export const PAGE_PATHS: Record<PageKey, string> = {
  home: "/",
  about: "/about/",
  features: "/features/",
  pricing: "/pricing/",
  contact: "/contact-us/",
  download: "/download/",
  blog: "/blog/",
  privacy: "/privacy-policy/",
  gdpr: "/gdpr-policy/",
  terms: "/terms-of-service/",
  "fair-use": "/fair-use-policy/",
  complaints: "/complaints-policy/",
  "delete-account": "/delete-account/",
};

export const PAGE_LABELS: Record<PageKey, string> = {
  home: "Home",
  about: "About",
  features: "Features",
  pricing: "Pricing",
  contact: "Contact us",
  download: "Download",
  blog: "Blog home",
  privacy: "Privacy policy",
  gdpr: "GDPR policy",
  terms: "Terms of service",
  "fair-use": "Fair use policy",
  complaints: "Complaints policy",
  "delete-account": "Delete account",
};

/** Post slugs that can't be used: their image folders belong to the SEO and Authors screens. */
export const RESERVED_POST_SLUGS: readonly string[] = ["seo", "authors"];

export const HIDEABLE_PAGES: readonly PageKey[] = ["download", "privacy", "gdpr", "terms", "fair-use", "complaints", "delete-account"];

/** Matches `title.template` in app/layout.tsx. Not applied to Home (same segment as the layout). */
export const TITLE_SUFFIX = " | Lidr.io";
/** Suffix used in og:title on the static pages today. */
export const SHARE_TITLE_SUFFIX = " - Lidr.io";

export const AI_BOTS = ["GPTBot", "ChatGPT-User", "OAI-SearchBot", "ClaudeBot", "Claude-User", "anthropic-ai", "PerplexityBot", "CCBot", "Google-Extended"] as const;

export const PROFILE_HOSTS = {
  linkedin: ["linkedin.com", "www.linkedin.com"],
  x: ["x.com", "www.x.com", "twitter.com", "www.twitter.com"],
  facebook: ["facebook.com", "www.facebook.com"],
  instagram: ["instagram.com", "www.instagram.com"],
} as const;
export type ProfileKey = keyof typeof PROFILE_HOSTS;
export const PROFILE_LABELS: Record<ProfileKey, string> = { linkedin: "LinkedIn", x: "X", facebook: "Facebook", instagram: "Instagram" };

export const SEO_RULES = {
  title: { min: 15, max: 60 },
  description: { min: 50, max: 160 },
  altMax: 200,
  nameMax: 80,
  roleMax: 80,
  bioMax: 300,
  noteMax: 200,
  maxRedirects: 500,
  seoImagePrefix: "/images/blog/seo/",
  authorImagePrefix: "/images/blog/authors/",
  imagePath: /^\/images\/blog\/[a-z0-9-]+\/[^/\s]+\.(?:jpe?g|png|webp)$/i,
  redirectFrom: /^\/(?:[a-z0-9-]+\/)+$/,
  redirectToPath: /^\/(?:[a-z0-9-]+\/)*$/,
  protectedPrefixes: ["/admin/", "/images/", "/blog/tag/", "/blog/page/"],
  verification: { google: /^[A-Za-z0-9_-]{20,100}$/, bing: /^[A-Fa-f0-9]{32}$/ },
  /** Posts dated on or after this should name an author (soft problem otherwise). */
  authorExpectedFrom: "2027-01-01",
  slugPattern: RULES.slugPattern,
} as const;

export const displayedTitle = (title: string, isHome: boolean) => (isHome ? title : `${title}${TITLE_SUFFIX}`);
const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
/** Characters as people see them (grapheme clusters); code points where Intl.Segmenter is missing. */
export const charCount = (s: string) => (segmenter ? Array.from(segmenter.segment(s)).length : [...s].length);
