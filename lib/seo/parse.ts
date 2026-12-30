// lib/seo/parse.ts
import { parse as parseYaml } from "yaml";
import { PAGE_KEYS, PROFILE_HOSTS, type PageKey, type ProfileKey } from "./rules";
import type { Author, PageOverride, SeoContent, SeoIssue, SiteSettings } from "./types";

const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const map = (v: unknown): Record<string, unknown> => (isMap(v) ? v : {});

/**
 * Readers that report a value of the wrong type (a list where text belongs,
 * "yes" where on/off belongs) instead of silently dropping it. Numbers in
 * text fields are kept as text (YAML reads `title: 2027` as a number).
 */
function readers(path: string, target: Omit<SeoIssue["target"], "field">, issues: SeoIssue[]) {
  const warn = (field: string, what: string) =>
    issues.push({ severity: "warning", message: `${path}: ${field} ${what}, so it was ignored. Open it in the admin portal and save it again.`, target: { ...target, field } });
  return {
    /** Optional text. */
    opt(v: unknown, field: string): string | undefined {
      if (v === undefined || v === null) return undefined;
      if (typeof v === "string" || typeof v === "number") return String(v).trim() || undefined;
      warn(field, "isn't plain text");
      return undefined;
    },
    /** Optional on/off; only `true` is kept (off is the default). */
    flag(v: unknown, field: string): true | undefined {
      if (v === undefined || v === null || v === false) return undefined;
      if (v === true) return true;
      warn(field, "must be on or off (true or false)");
      return undefined;
    },
    /** Optional map. */
    map(v: unknown, field: string): Record<string, unknown> {
      if (v === undefined || v === null) return {};
      if (isMap(v)) return v;
      warn(field, "is in the wrong format");
      return {};
    },
  };
}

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
      const read = readers(path, { collection: "seo-pages", entry: key }, issues);
      const o: PageOverride = compact({
        title: read.opt(d.title, "title"),
        description: read.opt(d.description, "description"),
        shareImage: read.opt(d.shareImage, "shareImage"),
        shareImageAlt: read.opt(d.shareImageAlt, "shareImageAlt"),
        noindex: read.flag(d.noindex, "noindex"),
      });
      if (Object.keys(o).length) content.pages[key as PageKey] = o;
    } else if ((m = /^seo\/redirects\/([^/]+)\.ya?ml$/.exec(path))) {
      const d = readYaml(path, raw, { collection: "seo-redirects", entry: m[1] }, issues);
      if (!d) continue;
      // from/to of the wrong type become "" and the validator reports them.
      const read = readers(path, { collection: "seo-redirects", entry: m[1] }, issues);
      content.redirects.push(compact({ id: m[1], from: text(d.from), to: text(d.to), note: read.opt(d.note, "note") }));
    } else if (path === "seo/site.yml") {
      const d = readYaml(path, raw, { collection: "seo-settings", entry: "site" }, issues);
      if (!d) continue;
      const read = readers(path, { collection: "seo-settings", entry: "site" }, issues);
      const profiles = read.map(d.profiles, "profiles");
      const verification = read.map(d.verification, "verification");
      // A yes/no answer (`aiCrawlers: false`) is passed on as text so the validator says it must be allow or block.
      const ai = typeof d.aiCrawlers === "boolean" ? String(d.aiCrawlers) : read.opt(d.aiCrawlers, "aiCrawlers");
      const site: SiteSettings = compact({
        defaultShareImage: read.opt(d.defaultShareImage, "defaultShareImage"),
        defaultShareImageAlt: read.opt(d.defaultShareImageAlt, "defaultShareImageAlt"),
        profiles: compact(Object.fromEntries((Object.keys(PROFILE_HOSTS) as ProfileKey[]).map((k) => [k, read.opt(profiles[k], `profiles.${k}`)]))),
        verification: compact({ google: read.opt(verification.google, "verification.google"), bing: read.opt(verification.bing, "verification.bing") }),
        aiCrawlers: ai as SiteSettings["aiCrawlers"],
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
      const read = readers(path, { collection: "settings", entry: "authors" }, issues);
      for (const a of (list ?? []) as unknown[]) {
        const e = map(a);
        const slug = text(e.slug);
        const f = (k: keyof Author) => read.opt(e[k], `${slug || "author"}.${k}`);
        content.authors.push(compact<Author>({ slug, name: text(e.name), role: f("role"), bio: f("bio"), photo: f("photo"), photoAlt: f("photoAlt"), linkedin: f("linkedin") }));
      }
    }
  }
  return { content, issues };
}
