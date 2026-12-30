// lib/seo/validate.ts
import { HIDEABLE_PAGES, PAGE_LABELS, PROFILE_HOSTS, PROFILE_LABELS, SEO_RULES, TITLE_SUFFIX, charCount, displayedTitle, type PageKey, type ProfileKey } from "./rules";
import type { Author, PageOverride, Redirect, SeoContent, SeoIssue, SiteSettings } from "./types";

/** Facts about the built site the validator checks against. */
export type SeoContext = {
  routes: readonly string[];
  postSlugs: readonly string[];
  topicSlugs: readonly string[];
  /** Redirects created by retired blog posts (`redirectTo`). */
  retired: readonly { from: string; to: string }[];
  /** Old addresses the site's own public/_redirects already handles (normalised, trailing slash). Those rules win, so an SEO redirect from them would never be used. An entry ending in `*` reserves every address starting with the text before it (from a splat rule like `/old/*`). */
  reserved?: readonly string[];
};

type FieldIssue<F> = { field: F; message: string };

/** Single-page checks; also used by the editor preview. */
export function pageFieldIssues(key: PageKey, o: PageOverride): FieldIssue<keyof PageOverride>[] {
  const out: FieldIssue<keyof PageOverride>[] = [];
  const label = PAGE_LABELS[key];
  const { title: t, description: d } = SEO_RULES;
  if (o.title !== undefined) {
    const n = charCount(displayedTitle(o.title, key === "home"));
    if (n < t.min || n > t.max) {
      const how = key === "home" ? "" : ` including "${TITLE_SUFFIX.trim()}"`;
      out.push({ field: "title", message: `The Google title for ${label} is ${n} characters as Google shows it${how}. It must be ${t.min}–${t.max}, so the current title is used instead.` });
    }
  }
  if (o.description !== undefined) {
    const n = charCount(o.description);
    if (n < d.min || n > d.max) out.push({ field: "description", message: `The Google description for ${label} is ${n} characters. It must be ${d.min}–${d.max}, so the current description is used instead.` });
  }
  if (o.shareImage !== undefined) {
    if (!o.shareImage.startsWith(SEO_RULES.seoImagePrefix) || !SEO_RULES.imagePath.test(o.shareImage)) out.push({ field: "shareImage", message: `The share image for ${label} isn't an uploaded photo, so the default is used.` });
    else if (!o.shareImageAlt) out.push({ field: "shareImageAlt", message: `The share image for ${label} has no description (alt text), so the default image is used. Describe what the photo shows.` });
    else if (charCount(o.shareImageAlt) > SEO_RULES.altMax) out.push({ field: "shareImageAlt", message: `The share image description (alt text) for ${label} is over ${SEO_RULES.altMax} characters, so the default image is used.` });
  }
  if (o.noindex && !HIDEABLE_PAGES.includes(key)) out.push({ field: "noindex", message: `${label} can't be hidden from Google. The setting was ignored.` });
  return out;
}

export function parseVerification(kind: "google" | "bing", raw: string): string | null {
  const m = /content\s*=\s*["']([^"']+)["']/i.exec(raw);
  const code = (m ? m[1] : raw).trim().replace(/^google-site-verification\s*=\s*/i, "");
  return SEO_RULES.verification[kind].test(code) ? code : null;
}

export function profileOk(kind: ProfileKey, url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && (PROFILE_HOSTS[kind] as readonly string[]).includes(u.hostname);
  } catch {
    return false;
  }
}

/** A full lidr.io URL or a path → a path with a trailing slash (not checked). */
function lidrPath(raw: string): string {
  let p = raw.trim();
  const abs = /^https:\/\/(?:www\.)?lidr\.io(\/.*)?$/.exec(p);
  if (abs) p = abs[1] ?? "/";
  if (p.startsWith("/") && !p.endsWith("/")) p = `${p}/`;
  return p;
}

/** A redirect target as a lidr.io path with a trailing slash, or null. */
export function normaliseTarget(to: string): string | null {
  const p = lidrPath(to);
  return SEO_RULES.redirectToPath.test(p) ? p : null;
}

/** An old address in the same form as a target. Case is kept: Cloudflare redirects are case-sensitive, so uppercase is an error, not a fix. */
export function normaliseFrom(from: string): string {
  return lidrPath(from);
}

/** Format-only checks of one redirect; also used by the editor preview. */
export function redirectRowIssues(rawFrom: string, to: string): FieldIssue<"from" | "to">[] {
  const from = normaliseFrom(rawFrom);
  if (!SEO_RULES.redirectFrom.test(from)) {
    const lower = from.toLowerCase();
    if (SEO_RULES.redirectFrom.test(lower)) return [{ field: "from", message: `The old address must be lowercase, like ${lower}.` }];
    return [{ field: "from", message: "The old address must be a lidr.io address like /old-page/." }];
  }
  if (SEO_RULES.protectedPrefixes.some((p) => from.startsWith(p))) return [{ field: "from", message: `${from} is a system address and can't be redirected.` }];
  const target = normaliseTarget(to);
  if (!target) return [{ field: "to", message: "The new address must be a lidr.io path like /features/ or https://lidr.io/features/." }];
  if (target === from) return [{ field: "to", message: "A redirect can't point to itself." }];
  return [];
}

export function validateAuthors(authors: Author[]): { valid: Author[]; issues: SeoIssue[] } {
  const issues: SeoIssue[] = [];
  const valid: Author[] = [];
  const seen = new Set<string>();
  const target = (field?: string): SeoIssue["target"] => ({ collection: "settings", entry: "authors", ...(field ? { field } : {}) });
  for (const a of authors) {
    const who = a.name || a.slug || "An author";
    if (!SEO_RULES.slugPattern.test(a.slug)) {
      issues.push({ severity: "error", message: `${who}: the web-address part must be lowercase words joined by hyphens. This author was ignored.`, target: target("slug") });
      continue;
    }
    if (!a.name || charCount(a.name) > SEO_RULES.nameMax) {
      issues.push({ severity: "error", message: `Author "${a.slug}" needs a name of up to ${SEO_RULES.nameMax} characters. This author was ignored.`, target: target(`${a.slug}.name`) });
      continue;
    }
    if (seen.has(a.slug)) {
      issues.push({ severity: "error", message: `Author "${a.slug}" appears twice. The first one is used.`, target: target(`${a.slug}.slug`) });
      continue;
    }
    seen.add(a.slug);
    const out: Author = { slug: a.slug, name: a.name };
    if (a.role) {
      if (charCount(a.role) <= SEO_RULES.roleMax) out.role = a.role;
      else issues.push({ severity: "warning", message: `${a.name}'s role is over ${SEO_RULES.roleMax} characters, so it isn't shown.`, target: target(`${a.slug}.role`) });
    }
    if (a.bio) {
      if (charCount(a.bio) <= SEO_RULES.bioMax) out.bio = a.bio;
      else issues.push({ severity: "warning", message: `${a.name}'s bio is over ${SEO_RULES.bioMax} characters, so it isn't shown.`, target: target(`${a.slug}.bio`) });
    }
    if (a.photo) {
      if (!a.photo.startsWith(SEO_RULES.authorImagePrefix) || !SEO_RULES.imagePath.test(a.photo)) issues.push({ severity: "warning", message: `${a.name}'s photo isn't an uploaded photo, so it isn't shown.`, target: target(`${a.slug}.photo`) });
      else if (!a.photoAlt) issues.push({ severity: "warning", message: `${a.name}'s photo has no description (alt text), so it isn't shown.`, target: target(`${a.slug}.photoAlt`) });
      else if (charCount(a.photoAlt) > SEO_RULES.altMax) issues.push({ severity: "warning", message: `${a.name}'s photo description (alt text) is over ${SEO_RULES.altMax} characters, so the photo isn't shown.`, target: target(`${a.slug}.photoAlt`) });
      else {
        out.photo = a.photo;
        out.photoAlt = a.photoAlt;
      }
    }
    if (a.linkedin) {
      if (profileOk("linkedin", a.linkedin)) out.linkedin = new URL(a.linkedin).href;
      else issues.push({ severity: "warning", message: `${a.name}'s LinkedIn link must be an https://www.linkedin.com/ address, so it isn't shown.`, target: target(`${a.slug}.linkedin`) });
    }
    valid.push(out);
  }
  return { valid, issues };
}

function validateSite(site: SiteSettings, issues: SeoIssue[]): SiteSettings {
  const out: SiteSettings = {};
  const err = (field: string, message: string) => issues.push({ severity: "error", message, target: { collection: "seo-settings", entry: "site", field } });
  if (site.defaultShareImage) {
    if (!site.defaultShareImage.startsWith(SEO_RULES.seoImagePrefix) || !SEO_RULES.imagePath.test(site.defaultShareImage)) err("defaultShareImage", "The default share image isn't an uploaded photo, so it isn't used.");
    else if (!site.defaultShareImageAlt) err("defaultShareImageAlt", "The default share image has no description (alt text), so it isn't used.");
    else if (charCount(site.defaultShareImageAlt) > SEO_RULES.altMax) err("defaultShareImageAlt", `The default share image description (alt text) is over ${SEO_RULES.altMax} characters, so the image isn't used.`);
    else {
      out.defaultShareImage = site.defaultShareImage;
      out.defaultShareImageAlt = site.defaultShareImageAlt;
    }
  }
  const profiles: NonNullable<SiteSettings["profiles"]> = {};
  for (const [k, url] of Object.entries(site.profiles ?? {}) as [ProfileKey, string][]) {
    // Stored as href so characters like < > " are percent-encoded before they reach any page.
    if (profileOk(k, url)) profiles[k] = new URL(url).href;
    else err(`profiles.${k}`, `The ${PROFILE_LABELS[k]} profile must be an https:// link on ${PROFILE_HOSTS[k][0]}, so it isn't used.`);
  }
  if (Object.keys(profiles).length) out.profiles = profiles;
  const verification: NonNullable<SiteSettings["verification"]> = {};
  for (const k of ["google", "bing"] as const) {
    const raw = site.verification?.[k];
    if (!raw) continue;
    const code = parseVerification(k, raw);
    if (code) verification[k] = code;
    else err(`verification.${k}`, `The ${k === "google" ? "Google Search Console" : "Bing"} code isn't in the right format, so it isn't used. Paste the code from your ${k === "google" ? "Google" : "Bing"} account.`);
  }
  if (Object.keys(verification).length) out.verification = verification;
  if (site.aiCrawlers !== undefined) {
    if (site.aiCrawlers === "allow" || site.aiCrawlers === "block") out.aiCrawlers = site.aiCrawlers;
    else err("aiCrawlers", "The AI assistants setting must be allow or block, so it was ignored.");
  }
  return out;
}

function validateRedirects(rows: Redirect[], ctx: SeoContext, issues: SeoIssue[]): Redirect[] {
  const live = new Set([...ctx.routes, ...ctx.postSlugs.map((s) => `/blog/${s}/`), ...ctx.topicSlugs.map((t) => `/blog/tag/${t}/`)]);
  const liveTarget = (to: string) => live.has(to) || /^\/blog\/page\/\d+\/$/.test(to);
  const retired = new Map(ctx.retired.map((r) => [r.from, r.to] as const));
  const reservedExact = new Set((ctx.reserved ?? []).filter((x) => !x.endsWith("*")));
  const reservedPrefixes = (ctx.reserved ?? []).filter((x) => x.endsWith("*")).map((x) => x.slice(0, -1));
  const isReserved = (from: string) => reservedExact.has(from) || reservedPrefixes.some((p) => from.startsWith(p));
  const kept: Redirect[] = [];
  const seen = new Set<string>();
  const say = (r: Redirect, severity: SeoIssue["severity"], field: string, message: string) =>
    issues.push({ severity, message: `Redirect "${r.from}" → "${r.to}": ${message}`, target: { collection: "seo-redirects", entry: r.id, field } });
  for (const raw of [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const fmt = redirectRowIssues(raw.from, raw.to);
    if (fmt.length) {
      say(raw, "error", fmt[0].field, `${fmt[0].message} It was ignored.`);
      continue;
    }
    const r: Redirect = { ...raw, from: normaliseFrom(raw.from), to: normaliseTarget(raw.to)! };
    if (live.has(r.from)) {
      say(r, "error", "from", `${r.from} is a live page, so it can't be redirected. It was ignored.`);
      continue;
    }
    if (retired.has(r.from)) {
      say(r, "error", "from", `${r.from} is already redirected by a retired blog post. It was ignored.`);
      continue;
    }
    if (isReserved(r.from)) {
      say(r, "error", "from", `${r.from} is already redirected by the site itself, so this redirect would never be used. It was ignored.`);
      continue;
    }
    if (seen.has(r.from)) {
      say(r, "error", "from", `another redirect already starts at ${r.from}. It was ignored.`);
      continue;
    }
    seen.add(r.from);
    if (r.note !== undefined && charCount(r.note) > SEO_RULES.noteMax) {
      say(r, "warning", "note", `the note is over ${SEO_RULES.noteMax} characters, so it wasn't kept. The redirect still works.`);
      delete r.note;
    }
    kept.push(r);
  }
  // Follow chains (through other redirects and retired posts) to their final address.
  const next = new Map<string, string>([...retired, ...kept.map((r) => [r.from, r.to] as const)]);
  const final: Redirect[] = [];
  for (const r of kept) {
    const visited = new Set([r.from]);
    let t = r.to;
    while (next.has(t) && !visited.has(t)) {
      visited.add(t);
      t = next.get(t)!;
    }
    if (visited.has(t)) {
      // The walk started at r.from, so r is in the loop only if the loop comes back to it.
      say(r, "error", "to", t === r.from ? "this is part of a redirect loop. It was ignored." : "this leads into a redirect loop. It was ignored.");
      continue;
    }
    if (t !== r.to) say(r, "warning", "to", `${r.to} itself redirects to ${t}, so this now goes straight to ${t}. Change the new address to ${t} to tidy this up.`);
    final.push({ ...r, to: t });
  }
  for (const r of final) {
    if (!liveTarget(r.to)) say(r, "warning", "to", `${r.to} isn't a page on lidr.io, so visitors will see "page not found".`);
  }
  if (final.length > SEO_RULES.maxRedirects) {
    for (const r of final.slice(SEO_RULES.maxRedirects)) say(r, "error", "from", `the site allows ${SEO_RULES.maxRedirects} redirects. Remove old ones you no longer need. It was ignored.`);
    return final.slice(0, SEO_RULES.maxRedirects);
  }
  return final;
}

/** Full validation. Invalid entries/fields are dropped from `valid`; every drop has an issue. */
export function validateSeo(content: SeoContent, ctx: SeoContext): { valid: SeoContent; issues: SeoIssue[] } {
  const issues: SeoIssue[] = [];
  const pages: SeoContent["pages"] = {};
  for (const [key, o] of Object.entries(content.pages) as [PageKey, PageOverride][]) {
    const bad = pageFieldIssues(key, o);
    const keep: PageOverride = { ...o };
    for (const b of bad) {
      issues.push({ severity: "error", message: b.message, target: { collection: "seo-pages", entry: key, field: b.field } });
      delete keep[b.field];
      if (b.field === "shareImage" || b.field === "shareImageAlt") {
        delete keep.shareImage;
        delete keep.shareImageAlt;
      }
    }
    if (Object.keys(keep).length) pages[key] = keep;
  }
  const site = validateSite(content.site, issues);
  const authors = validateAuthors(content.authors);
  issues.push(...authors.issues);
  const redirects = validateRedirects(content.redirects, ctx, issues);
  return { valid: { pages, site, authors: authors.valid, redirects }, issues };
}
