import { describe, expect, test } from "vitest";
import { RULES } from "../../lib/blog/rules";
import { REDIRECT_PATTERN } from "../../lib/blog/validate";
import { HIDEABLE_PAGES, PAGE_KEYS, type PageKey, PROFILE_HOSTS, SEO_RULES, TITLE_SUFFIX } from "../../lib/seo/rules";
import { redirectRowIssues } from "../../lib/seo/validate";
import { buildCmsConfig } from "./cms-config";

type Field = { name: string; widget: string; pattern?: [string, string]; min?: number; max?: number; required?: boolean; [k: string]: unknown };
const cfg = buildCmsConfig();
const blog = cfg.collections.find((c) => c.name === "blog")! as { fields: Field[]; [k: string]: unknown };
const field = (n: string) => blog.fields.find((f) => f.name === n)!;
const matches = (f: Field, s: string) => new RegExp(f.pattern![0]).test(s);

describe("CMS config mirrors RULES (single source of truth)", () => {
  test("title length", () => {
    const t = field("title");
    expect(matches(t, "x".repeat(RULES.title.min))).toBe(true);
    expect(matches(t, "x".repeat(RULES.title.max))).toBe(true);
    expect(matches(t, "x".repeat(RULES.title.min - 1))).toBe(false);
    expect(matches(t, "x".repeat(RULES.title.max + 1))).toBe(false);
    expect(matches(t, "A title_with underscore")).toBe(false);
    expect(matches(t, "A title~with tilde")).toBe(false);
    expect(matches(t, "A perfectly normal title")).toBe(true);
  });
  test("description length (multi-line allowed)", () => {
    const d = field("description");
    expect(matches(d, "a\n".repeat(RULES.description.min / 2))).toBe(true);
    expect(matches(d, "x".repeat(RULES.description.max + 1))).toBe(false);
  });
  test("tags min/max", () => {
    expect(field("tags")).toMatchObject({ min: RULES.tags.min, max: RULES.tags.max, multiple: true });
  });
  test("image size limit", () => {
    expect(cfg).not.toHaveProperty("media_library");
    const media = (f: Field) => (f.media_library as { config: { max_file_size: number } }).config.max_file_size;
    expect(media(field("cover"))).toBe(RULES.maxImageBytes);
    expect(media(field("body"))).toBe(RULES.maxImageBytes);
  });
  test("redirect pattern is the validator's", () => {
    expect(field("redirectTo").pattern![0]).toBe(REDIRECT_PATTERN.source);
  });
  test("tag slug pattern is RULES.slugPattern", () => {
    const settings = cfg.collections.find((c) => c.name === "settings") as unknown as { files: { fields: { fields: Field[] }[] }[] };
    const slug = settings.files[0].fields[0].fields.find((f) => f.name === "slug")!;
    expect(slug.pattern![0]).toBe(RULES.slugPattern.source);
  });
  test("no canonical field is exposed to authors (spec §2)", () => {
    expect(blog.fields.some((f) => f.name === "canonical")).toBe(false);
  });
  test("backend + media layout", () => {
    expect(cfg.backend).toMatchObject({ name: "github", repo: "lidradmin/lidr-blog", branch: "main", base_url: "https://cms-auth.lidr.io" });
    expect(cfg).not.toHaveProperty("publish_mode");
    expect(blog).toMatchObject({ folder: "posts", media_folder: "/images/{{slug}}", public_folder: "/images/blog/{{slug}}", delete: false });
    expect(field("body")).toMatchObject({ widget: "markdown", sanitize_preview: true });
  });
  test("no trailing full stops in pattern messages; no picker_utc/date_format", () => {
    for (const f of blog.fields) {
      if (f.pattern) expect(f.pattern[1].endsWith(".")).toBe(false);
      expect(f).not.toHaveProperty("picker_utc");
      expect(f).not.toHaveProperty("date_format");
    }
    expect(cfg).toMatchObject({ logo: { src: "/favicon-270x270.png" } });
    expect(cfg).not.toHaveProperty("logo_url");
    expect(cfg.backend.commit_messages.update).toBe('Update {{collection}} "{{slug}}"');
  });
  test("options override repo and auth URL", () => {
    const c = buildCmsConfig({ repo: "me/test", branch: "main", authBaseUrl: "https://auth.example", siteUrl: "https://example.com" });
    expect(c.backend).toMatchObject({ repo: "me/test", base_url: "https://auth.example" });
  });
});

type SeoField = Field & { hint?: string; fields?: SeoField[]; options?: { label: string; value: string }[] };
type SeoFile = { name: string; file: string; fields: SeoField[]; [k: string]: unknown };
const coll = (n: string) => cfg.collections.find((x) => x.name === n) as unknown as { files: SeoFile[]; fields: SeoField[]; [k: string]: unknown };
const ok = (f: SeoField, s: string) => new RegExp(f.pattern![0]).test(s);

describe("SEO editor screens", () => {
  test("SEO collections exist with one file per page and the right fields", () => {
    const pages = coll("seo-pages");
    expect(pages.files.map((f) => f.name)).toEqual([...PAGE_KEYS]);
    const pricing = pages.files.find((f) => f.name === "pricing")!;
    expect(pricing.file).toBe("seo/pages/pricing.yml");
    expect(pricing.fields.map((f) => f.name)).toEqual(["title", "description", "shareImage", "shareImageAlt"]);
    expect(pages.files.find((f) => f.name === "terms")?.fields.map((f) => f.name)).toContain("noindex");
    for (const f of pages.files) expect(f.fields.some((x) => x.name === "noindex")).toBe(HIDEABLE_PAGES.includes(f.name as PageKey));
    expect(pricing.fields[0].hint).toContain("Currently: Pricing | Lidr.io");
    expect(pages.files.find((f) => f.name === "download")!.fields[0].hint).toContain("Currently: the site's default");
  });
  test("page share images upload to images/seo and are served from the SEO image prefix", () => {
    for (const n of ["seo-pages", "seo-settings"]) {
      expect(coll(n)).toMatchObject({ media_folder: "/images/seo", public_folder: SEO_RULES.seoImagePrefix.replace(/\/$/, "") });
    }
    const authors = coll("settings").files.find((f) => f.name === "authors")!;
    expect(authors).toMatchObject({ file: "authors.yml", media_folder: "/images/authors", public_folder: SEO_RULES.authorImagePrefix.replace(/\/$/, "") });
  });
  test("page title limits allow for the ' | Lidr.io' suffix, except Home", () => {
    const title = (k: PageKey) => coll("seo-pages").files.find((f) => f.name === k)!.fields[0];
    const suffix = TITLE_SUFFIX.length;
    expect(ok(title("about"), "x".repeat(SEO_RULES.title.max - suffix))).toBe(true);
    expect(ok(title("about"), "x".repeat(SEO_RULES.title.max - suffix + 1))).toBe(false);
    expect(ok(title("about"), "x".repeat(SEO_RULES.title.min - suffix - 1))).toBe(false);
    expect(ok(title("home"), "x".repeat(SEO_RULES.title.max))).toBe(true);
    expect(ok(title("home"), "x".repeat(SEO_RULES.title.min - 1))).toBe(false);
  });
  test("redirects are a folder collection with readable file names; site settings and authors exist", () => {
    expect(coll("seo-redirects")).toMatchObject({ folder: "seo/redirects", create: true, delete: true, extension: "yml", format: "yml", identifier_field: "from", slug: "{{fields.from}}" });
    expect(coll("seo-settings")).toBeTruthy();
    expect(coll("settings").files.map((f) => f.name)).toEqual(["tags", "authors"]);
  });
  test("redirect addresses accept every form the build understands and reject clearly wrong ones", () => {
    const from = coll("seo-redirects").fields.find((f) => f.name === "from")!;
    const to = coll("seo-redirects").fields.find((f) => f.name === "to")!;
    for (const s of ["/old-page/", "/old-page", "/blog/old-post/", "https://lidr.io/old-page", "https://www.lidr.io/old-page/", " /old-page/ "]) {
      expect(ok(from, s), s).toBe(true);
      expect(redirectRowIssues(s, "/features/"), s).toEqual([]);
    }
    for (const s of ["old-page", "/", "/Old-Page/", "https://example.com/old/", "http://lidr.io/old/", "/old page/", "/admin/", "/images/x/", "/blog/tag/x/", "/blog/page/2/", "https://lidr.io/admin/x/"]) {
      expect(ok(from, s), s).toBe(false);
      expect(redirectRowIssues(s, "/features/").length, s).toBeGreaterThan(0);
    }
    expect(ok(from, "/administration/")).toBe(true); // only the exact system folders are refused
    for (const s of ["/features/", "/features", "/", "https://lidr.io", "https://lidr.io/", "https://www.lidr.io/blog/a-post", "/blog/a-post/", "https://www.lidr.io/features/", " /features/ "]) {
      expect(ok(to, s), s).toBe(true);
      expect(redirectRowIssues("/old/", s), s).toEqual([]);
    }
    for (const s of ["features", "https://example.com/", "/Features/", "/a b/", "http://lidr.io/x/", "", " ", "   \t"]) {
      expect(ok(to, s), s).toBe(false);
      expect(redirectRowIssues("/old/", s).length, s).toBeGreaterThan(0);
    }
    // No catastrophic backtracking on long junk input.
    const t0 = Date.now();
    ok(from, `/${"a".repeat(5000)}!`);
    ok(to, `/${"a/".repeat(5000)}!`);
    expect(Date.now() - t0).toBeLessThan(200);
  });
  test("topic Google title hint names the full default title", () => {
    const tags = coll("settings").files.find((f) => f.name === "tags")!;
    const find = (fields: Field[] | undefined): Field | undefined => {
      for (const f of fields ?? []) {
        if (f.name === "seoTitle") return f;
        const inner = find(f.fields as Field[] | undefined);
        if (inner) return inner;
      }
    };
    expect(find(tags.fields as Field[])?.hint).toBe("Leave empty to use '<Name>: Blog | Lidr.io'.");
  });
  test("profile links are checked against the build's allowed hosts", () => {
    const site = coll("seo-settings").files[0];
    const profiles = site.fields.find((f) => f.name === "profiles")!.fields!;
    expect(profiles.map((f) => f.name)).toEqual(Object.keys(PROFILE_HOSTS));
    for (const p of profiles) {
      for (const h of PROFILE_HOSTS[p.name as keyof typeof PROFILE_HOSTS]) expect(ok(p, `https://${h}/lidr`), h).toBe(true);
      expect(ok(p, "https://evil.example/lidr")).toBe(false);
      expect(ok(p, `http://${PROFILE_HOSTS[p.name as keyof typeof PROFILE_HOSTS][0]}/lidr`)).toBe(false);
    }
  });
  test("AI crawler switch explains that Block also stops assistants reading a link for someone", () => {
    const ai = coll("seo-settings").files[0].fields.find((f) => f.name === "aiCrawlers")!;
    expect(ai).toMatchObject({ widget: "select", default: "allow", required: false });
    expect(ai.options!.map((o) => o.value)).toEqual(["allow", "block"]);
    expect(ai.hint).toMatch(/ChatGPT-User/);
    expect(ai.hint).toMatch(/Claude-User/);
    expect(ai.hint).toMatch(/asks/);
  });
  test("authors: slug follows RULES.slugPattern; length limits follow SEO_RULES", () => {
    const list = coll("settings").files.find((f) => f.name === "authors")!.fields[0];
    expect(list).toMatchObject({ name: "authors", widget: "list" });
    const f = (n: string) => list.fields!.find((x) => x.name === n)!;
    expect(list.fields!.map((x) => x.name)).toEqual(["name", "slug", "role", "bio", "photo", "photoAlt", "linkedin"]);
    expect(f("slug").pattern![0]).toBe(RULES.slugPattern.source);
    expect(ok(f("name"), "x".repeat(SEO_RULES.nameMax))).toBe(true);
    expect(ok(f("name"), "x".repeat(SEO_RULES.nameMax + 1))).toBe(false);
    expect(ok(f("role"), "x".repeat(SEO_RULES.roleMax + 1))).toBe(false);
    expect(ok(f("bio"), "x".repeat(SEO_RULES.bioMax + 1))).toBe(false);
    expect(ok(f("photoAlt"), "x".repeat(SEO_RULES.altMax + 1))).toBe(false);
  });
  test("topics gain Google title, description and hide fields", () => {
    const tags = coll("settings").files[0].fields[0].fields!;
    expect(tags.map((t) => t.name)).toEqual(["name", "slug", "description", "seoTitle", "seoDescription", "noindex"]);
    const st = tags.find((t) => t.name === "seoTitle")!;
    expect(ok(st, "x".repeat(SEO_RULES.title.max - TITLE_SUFFIX.length))).toBe(true);
    expect(ok(st, "x".repeat(SEO_RULES.title.max - TITLE_SUFFIX.length + 1))).toBe(false);
  });
  test("posts gain author, share image and hide-from-Google fields before draft", () => {
    const names = blog.fields.map((f) => f.name);
    expect(names.slice(names.indexOf("coverAlt") + 1, names.indexOf("draft"))).toEqual(["author", "shareImage", "shareImageAlt", "noindex"]);
    expect(field("author")).toMatchObject({ widget: "relation", collection: "settings", file: "authors", value_field: "authors.*.slug", required: false });
    expect(field("author")).not.toHaveProperty("multiple");
  });
  test("every optional SEO field is optional and no pattern message ends with a full stop", () => {
    const walk = (fs: SeoField[]): SeoField[] => fs.flatMap((f) => [f, ...walk(f.fields ?? [])]);
    const all = [
      ...coll("seo-pages").files.flatMap((f) => walk(f.fields)),
      ...coll("seo-settings").files.flatMap((f) => walk(f.fields)),
      ...walk(coll("settings").files.find((f) => f.name === "authors")!.fields[0].fields!),
    ];
    for (const f of all) {
      if (f.pattern) expect(f.pattern[1].endsWith("."), f.name).toBe(false);
      if (f.pattern) expect(() => new RegExp(f.pattern![0])).not.toThrow();
    }
    for (const f of [...coll("seo-pages").files.flatMap((x) => x.fields), ...coll("seo-settings").files[0].fields]) expect(f.required, f.name).toBe(false);
  });
});
