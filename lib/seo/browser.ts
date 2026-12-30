// lib/seo/browser.ts
// Bundled to public/admin/seo-lib.js (window.LidrSeo) for the editor preview by
// scripts/blog/prepare.ts. Keep it to pure, browser-safe modules: no Node imports.
export { PAGE_KEYS, PAGE_PATHS, PAGE_LABELS, SEO_RULES, TITLE_SUFFIX, displayedTitle, charCount } from "./rules";
export { pageFieldIssues, redirectRowIssues, normaliseFrom, normaliseTarget } from "./validate";
export { currentGoogleText } from "./defaults";
