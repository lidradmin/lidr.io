// lib/seo/page-checks.ts
import { defaultText } from "./defaults";
import { PAGE_KEYS, PAGE_LABELS, SEO_RULES, charCount, displayedTitle, type PageKey } from "./rules";
import type { PageOverride } from "./types";

/** A visible-or-hidden live post, as far as the Google-text checks need it. */
export type PostText = { slug: string; title: string; description: string; noindex?: boolean };
/** One should-fix problem with the text Google is shown. `page` is set when it's about one static page. */
export type PageCheckRow = { message: string; page?: PageKey };

/**
 * Checks the text Google is shown for every static page (its SEO override, or the
 * page's built-in default) and every live post: title and description length,
 * missing text, and titles or descriptions shared by more than one visible page or
 * post. Pages and posts hidden from Google are skipped. Shared by the site's SEO
 * report and the connector's seo_check so both list the same problems.
 */
export function pageTextChecks(input: { pages: Partial<Record<PageKey, PageOverride>>; posts: PostText[] }): PageCheckRow[] {
  const rows: PageCheckRow[] = [];
  const titles = new Map<string, string[]>();
  const noteTitle = (t: string, where: string) => titles.set(t.toLowerCase(), [...(titles.get(t.toLowerCase()) ?? []), where]);
  const descriptions = new Map<string, string[]>();
  const noteDescription = (d: string, where: string) => {
    const k = d.trim().toLowerCase();
    if (k) descriptions.set(k, [...(descriptions.get(k) ?? []), where]);
  };

  for (const key of PAGE_KEYS) {
    const o = input.pages[key] ?? {};
    // A hidden page isn't in Google, so its text length and title clashes don't matter.
    if (o.noindex) continue;
    const d = defaultText(key);
    const title = o.title ?? d.title;
    const description = o.description ?? d.description;
    const label = PAGE_LABELS[key];
    if (title) {
      const shown = displayedTitle(title, key === "home");
      const n = charCount(shown);
      if (n > SEO_RULES.title.max || n < SEO_RULES.title.min) rows.push({ message: `${label}: the Google title is ${n} characters as Google shows it (aim for ${SEO_RULES.title.min}–${SEO_RULES.title.max}).`, page: key });
      noteTitle(shown, label);
    } else if (key !== "download") rows.push({ message: `${label} has no Google title.`, page: key });
    if (description) {
      noteDescription(description, label);
      const n = charCount(description);
      if (n > SEO_RULES.description.max || n < SEO_RULES.description.min) rows.push({ message: `${label}: the Google description is ${n} characters (aim for ${SEO_RULES.description.min}–${SEO_RULES.description.max}).`, page: key });
    } else if (key !== "download") rows.push({ message: `${label} has no Google description.`, page: key });
  }
  for (const p of input.posts) {
    if (p.noindex) continue;
    noteTitle(displayedTitle(p.title, false), `/blog/${p.slug}/`);
    noteDescription(p.description, `/blog/${p.slug}/`);
  }
  for (const where of titles.values()) if (where.length > 1) rows.push({ message: `These have the same title in Google: ${where.join(", ")}. Give each its own title.` });
  for (const where of descriptions.values()) if (where.length > 1) rows.push({ message: `These have the same description in Google: ${where.join(", ")}. Give each its own description.` });
  return rows;
}
