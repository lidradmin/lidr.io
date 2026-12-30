// lib/seo/parse.ts
import { parse as parseYaml } from "yaml";
import { PAGE_KEYS, PROFILE_HOSTS, type PageKey, type ProfileKey } from "./rules";
import type { Author, PageOverride, SeoContent, SeoIssue, SiteSettings } from "./types";

const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
const opt = (v: unknown) => text(v) || undefined;
const map = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Drops undefined values so stored data and test expectations stay clean. */
export function compact<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && !(typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length === 0))) as T;
}

function readYaml(path: string, raw: string, target: SeoIssue["target"], issues: SeoIssue[]): Record<string, unknown> | null {
  try {
    const d: unknown = parseYaml(raw, { uniqueKeys: true });
    if (d === null || d === undefined) return {};
    if (typeof d !== "object" || Array.isArray(d)) throw new Error("not a map");
    return d as Record<string, unknown>;
  } catch {
    issues.push({ severity: "error", message: `${path} can't be read, so it was ignored. Open it in the admin portal and save it again.`, target });
    return null;
  }
}

/** Content files (repo-relative path → text) → SEO content. Unknown paths are ignored. */
export function parseSeoFiles(files: Record<string, string>): { content: SeoContent; issues: SeoIssue[] } {
  const issues: SeoIssue[] = [];
  const content: SeoContent = { pages: {}, redirects: [], site: {}, authors: [] };
  for (const path of Object.keys(files).sort()) {
    const raw = files[path];
    let m: RegExpExecArray | null;
    if ((m = /^seo\/pages\/([^/]+)\.ya?ml$/.exec(path))) {
      const key = m[1];
      if (!(PAGE_KEYS as readonly string[]).includes(key)) {
        issues.push({ severity: "warning", message: `${path} isn't for a page the site knows, so it was ignored.`, target: { collection: "seo-pages", entry: key } });
        continue;
      }
      const d = readYaml(path, raw, { collection: "seo-pages", entry: key }, issues);
      if (!d) continue;
      const o: PageOverride = compact({
        title: opt(d.title),
        description: opt(d.description),
        shareImage: opt(d.shareImage),
        shareImageAlt: opt(d.shareImageAlt),
        noindex: d.noindex === true ? true : undefined,
      });
      if (Object.keys(o).length) content.pages[key as PageKey] = o;
    } else if ((m = /^seo\/redirects\/([^/]+)\.ya?ml$/.exec(path))) {
      const d = readYaml(path, raw, { collection: "seo-redirects", entry: m[1] }, issues);
      if (!d) continue;
      content.redirects.push(compact({ id: m[1], from: text(d.from), to: text(d.to), note: opt(d.note) }));
    } else if (path === "seo/site.yml") {
      const d = readYaml(path, raw, { collection: "seo-settings", entry: "site" }, issues);
      if (!d) continue;
      const profiles = map(d.profiles);
      const verification = map(d.verification);
      const ai = text(d.aiCrawlers);
      const site: SiteSettings = compact({
        defaultShareImage: opt(d.defaultShareImage),
        defaultShareImageAlt: opt(d.defaultShareImageAlt),
        profiles: compact(Object.fromEntries((Object.keys(PROFILE_HOSTS) as ProfileKey[]).map((k) => [k, opt(profiles[k])]))),
        verification: compact({ google: opt(verification.google), bing: opt(verification.bing) }),
        aiCrawlers: (ai || undefined) as SiteSettings["aiCrawlers"],
      });
      content.site = site;
    } else if (path === "authors.yml") {
      const d = readYaml(path, raw, { collection: "settings", entry: "authors" }, issues);
      if (!d) continue;
      const list = d.authors;
      if (list !== undefined && !Array.isArray(list)) {
        issues.push({ severity: "error", message: "The author list is in the wrong format, so no authors are available. Open Settings → Authors and save it again.", target: { collection: "settings", entry: "authors" } });
        continue;
      }
      for (const a of (list ?? []) as unknown[]) {
        const e = map(a);
        content.authors.push(compact<Author>({ slug: text(e.slug), name: text(e.name), role: opt(e.role), bio: opt(e.bio), photo: opt(e.photo), photoAlt: opt(e.photoAlt), linkedin: opt(e.linkedin) }));
      }
    }
  }
  return { content, issues };
}
