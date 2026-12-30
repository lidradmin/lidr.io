// lib/seo/report.ts
import type { BlogData, Problem } from "../blog/types";
import { defaultText } from "./defaults";
import { PAGE_KEYS, PAGE_LABELS, PAGE_PATHS, SEO_RULES, charCount, displayedTitle } from "./rules";
import type { SeoData, SeoIssue } from "./types";

export type ReportRow = { message: string; fix?: string };
export type SeoReport = {
  generatedAt: string;
  contentCommit: string | null;
  mustFix: ReportRow[];
  shouldFix: ReportRow[];
  info: ReportRow[];
  hidden: ReportRow[];
  redirects: { from: string; to: string }[];
  aiCrawlers: "allow" | "block";
  verification: { google: boolean; bing: boolean };
};
/** A build problem that isn't about one entry (a crash, an unreadable file, a stale page list). */
export type ReportNote = { severity: "error" | "warning"; message: string };

const ADMIN = "/admin/#/collections";
/**
 * Decap 3.x editor link (hash router, `/collections/:name/entries/*`). The entry is the
 * file's `name` in a files collection (seo-pages: page key; settings: tags/authors;
 * seo-settings: site) and the entry slug (file name without extension) in a folder
 * collection (blog: post slug; seo-redirects: the redirect's id, recorded in the issue).
 */
export function fixLink(t: SeoIssue["target"]): string {
  if (!t.entry) return `${ADMIN}/${t.collection}`;
  return `${ADMIN}/${t.collection}/entries/${encodeURIComponent(t.entry)}`;
}

/** Post fields whose blog-build problems are SEO problems (shown in the report as well as the GitHub issue). */
const POST_SEO_FIELDS = new Set(["author", "shareImage", "shareImageAlt", "noindex"]);
/** tags.yml problems about a topic page's Google text. */
const TOPIC_SEO_MESSAGE = /Google (title|description)/;

export function buildSeoReport(input: {
  seo: SeoData;
  issues: SeoIssue[];
  notes?: ReportNote[];
  /** The blog build's problems (BlogReport.problems): post slug, or "_tags" etc. → problems. */
  blogProblems?: Record<string, Problem[]>;
  blog: BlogData;
  now: string;
}): SeoReport {
  const { seo, blog } = input;
  const notes = input.notes ?? [];
  const mustFix: ReportRow[] = [
    ...notes.filter((n) => n.severity === "error").map((n) => ({ message: n.message })),
    ...input.issues.filter((i) => i.severity === "error").map((i) => ({ message: i.message, fix: fixLink(i.target) })),
  ];
  const shouldFix: ReportRow[] = [
    ...notes.filter((n) => n.severity === "warning").map((n) => ({ message: n.message })),
    ...input.issues.filter((i) => i.severity === "warning").map((i) => ({ message: i.message, fix: fixLink(i.target) })),
  ];
  const blogRow = (p: Problem, row: ReportRow) => (p.level === "hard" ? mustFix : shouldFix).push(row);
  const blogProblems = input.blogProblems ?? {};
  // Live posts only: a draft's problems aren't on the site (they're still in the GitHub issue).
  for (const p of blog.posts) {
    for (const problem of blogProblems[p.slug] ?? []) {
      if (POST_SEO_FIELDS.has(problem.field)) blogRow(problem, { message: `/blog/${p.slug}/: ${problem.message}`, fix: `${ADMIN}/blog/entries/${p.slug}` });
    }
  }
  for (const problem of blogProblems._tags ?? []) {
    if (TOPIC_SEO_MESSAGE.test(problem.message)) blogRow(problem, { message: problem.message, fix: `${ADMIN}/settings/entries/tags` });
  }
  const info: ReportRow[] = [];
  const hidden: ReportRow[] = [];
  const titles = new Map<string, string[]>();
  const noteTitle = (t: string, where: string) => titles.set(t.toLowerCase(), [...(titles.get(t.toLowerCase()) ?? []), where]);
  const descriptions = new Map<string, string[]>();
  const noteDescription = (d: string, where: string) => {
    const k = d.trim().toLowerCase();
    if (k) descriptions.set(k, [...(descriptions.get(k) ?? []), where]);
  };
  const noShareImage: string[] = [];

  for (const key of PAGE_KEYS) {
    const o = seo.pages[key] ?? {};
    const d = defaultText(key);
    const title = o.title ?? d.title;
    const description = o.description ?? d.description;
    const fix = `${ADMIN}/seo-pages/entries/${key}`;
    const label = PAGE_LABELS[key];
    // A hidden page isn't in Google, so its text length and title clashes don't matter.
    if (o.noindex) hidden.push({ message: `${label} (${PAGE_PATHS[key]}) is hidden from Google.`, fix });
    else {
      if (title) {
        const shown = displayedTitle(title, key === "home");
        const n = charCount(shown);
        if (n > SEO_RULES.title.max || n < SEO_RULES.title.min) shouldFix.push({ message: `${label}: the Google title is ${n} characters as Google shows it (aim for ${SEO_RULES.title.min}–${SEO_RULES.title.max}).`, fix });
        noteTitle(shown, label);
      } else if (key !== "download") shouldFix.push({ message: `${label} has no Google title.`, fix });
      if (description) {
        noteDescription(description, label);
        const n = charCount(description);
        if (n > SEO_RULES.description.max || n < SEO_RULES.description.min) shouldFix.push({ message: `${label}: the Google description is ${n} characters (aim for ${SEO_RULES.description.min}–${SEO_RULES.description.max}).`, fix });
      } else if (key !== "download") shouldFix.push({ message: `${label} has no Google description.`, fix });
    }
    if (!o.shareImage && !seo.site.defaultShareImage) noShareImage.push(label);
  }
  if (noShareImage.length) {
    // One row, not one per page: with no site default every page would be listed.
    const which = noShareImage.length === PAGE_KEYS.length ? "No page has a share image of its own" : `These pages have no share image: ${noShareImage.join(", ")}`;
    info.push({ message: `${which}, and there's no site default share image. Links shared on LinkedIn, WhatsApp and so on may show no picture.`, fix: `${ADMIN}/seo-settings/entries/site` });
  }
  for (const p of blog.posts) {
    const fix = `${ADMIN}/blog/entries/${p.slug}`;
    if (!p.noindex) {
      noteTitle(displayedTitle(p.title, false), `/blog/${p.slug}/`);
      noteDescription(p.description, `/blog/${p.slug}/`);
    }
    // A missing or unknown author comes in through blogProblems (the blog build reports both).
    if (p.noindex) hidden.push({ message: `/blog/${p.slug}/ is hidden from Google.`, fix });
  }
  for (const t of blog.tags) {
    const fix = `${ADMIN}/settings/entries/tags`;
    if (t.noindex) hidden.push({ message: `Topic "${t.name}" (/blog/tag/${t.slug}/) is hidden from Google.`, fix });
    else if (t.count === 1) info.push({ message: `Topic "${t.name}" has only one post. Consider hiding its page from Google until it has more.`, fix });
  }
  for (const where of titles.values()) if (where.length > 1) shouldFix.push({ message: `These have the same title in Google: ${where.join(", ")}. Give each its own title.` });
  for (const where of descriptions.values()) if (where.length > 1) shouldFix.push({ message: `These have the same description in Google: ${where.join(", ")}. Give each its own description.` });

  return {
    generatedAt: input.now,
    contentCommit: seo.contentCommit,
    mustFix,
    shouldFix,
    info,
    hidden,
    redirects: seo.redirects,
    aiCrawlers: seo.site.aiCrawlers ?? "allow",
    verification: { google: !!seo.site.verification?.google, bing: !!seo.site.verification?.bing },
  };
}

/** What the report page shows when buildSeoReport itself fails. */
export function failedSeoReport(now: string, contentCommit: string | null): SeoReport {
  return {
    generatedAt: now,
    contentCommit,
    mustFix: [{ message: "The SEO report couldn't be built. The site itself is fine. Tell a developer." }],
    shouldFix: [],
    info: [],
    hidden: [],
    redirects: [],
    aiCrawlers: "allow",
    verification: { google: false, bing: false },
  };
}
