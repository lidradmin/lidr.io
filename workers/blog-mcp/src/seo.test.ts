import { describe, expect, test } from "vitest";
import type { SeoIssue } from "../../../lib/seo/types";
import { applyChange, checkChange, loadSeo, newErrors } from "./seo";

const base = () =>
  new Map<string, string>([
    ["tags.yml", "tags:\n  - slug: site-photos\n    name: Site photos\n"],
    ["posts/a-post.md", "---\ntitle: A post\n---\nBody"],
    ["posts/hidden.md", "---\ntitle: Hidden\ndraft: true\n---\nBody"],
    ["posts/retired.md", "---\ntitle: Retired\nredirectTo: /blog/a-post/\n---\nBody"],
    ["posts/broken.md", "no settings block"],
    ["seo/pages/pricing.yml", "title: Pricing for construction teams\n"],
    ["seo/redirects/old.yml", "from: /old/\nto: /features/\n"],
    ["seo/site.yml", "verification:\n  google: abcdefghijklmnopqrstuvwxyz12\n"],
  ]);
const repo = (files: Map<string, string>) => ({
  async readFile(_r: string, p: string) {
    return files.get(p) ?? null;
  },
  async listDir(_r: string, p: string) {
    return [...files.keys()].filter((k) => k.startsWith(`${p}/`) && !k.slice(p.length + 1).includes("/")).map((k) => k.slice(p.length + 1));
  },
});

describe("loadSeo", () => {
  test("reads content and validates against posts and topics", async () => {
    const s = await loadSeo(repo(base()), "r");
    expect(s.content.pages.pricing?.title).toBe("Pricing for construction teams");
    expect(s.content.redirects).toHaveLength(1);
    expect(s.content.site.verification?.google).toBe("abcdefghijklmnopqrstuvwxyz12");
    expect(s.ctx.postSlugs).toEqual(["a-post"]);
    expect(s.ctx.topicSlugs).toEqual(["site-photos"]);
    expect(s.ctx.retired).toEqual([{ from: "/blog/retired/", to: "/blog/a-post/" }]);
    expect(s.ctx.routes).toContain("/pricing/");
    expect(Object.keys(s.files).sort()).toEqual(["seo/pages/pricing.yml", "seo/redirects/old.yml", "seo/site.yml"]);
    expect(s.issues).toEqual([]);
  });

  test("an empty repo loads with no content and no issues", async () => {
    const s = await loadSeo(repo(new Map()), "r");
    expect(s.content).toEqual({ pages: {}, redirects: [], site: {}, authors: [] });
    expect(s.issues).toEqual([]);
  });

  test("a page file the site doesn't know is reported, like the build does", async () => {
    const files = base();
    files.set("seo/pages/nope.yml", "title: Whatever page title here\n");
    const s = await loadSeo(repo(files), "r");
    expect(s.issues.map((i) => i.severity)).toEqual(["warning"]);
  });
});

describe("checkChange", () => {
  test("reports an error the change introduces, not ones already there", async () => {
    const files = base();
    files.set("seo/redirects/bad.yml", "from: /Bad/\nto: /features/\n");
    const s = await loadSeo(repo(files), "r");
    expect(s.issues.filter((i) => i.severity === "error")).toHaveLength(1);
    expect(checkChange(s, "seo/redirects/ok.yml", "from: /older/\nto: /pricing/\n")).toEqual([]);
    const errs = checkChange(s, "seo/redirects/live.yml", "from: /pricing/\nto: /features/\n");
    expect(errs).toHaveLength(1);
    expect(errs[0].target).toMatchObject({ collection: "seo-redirects", entry: "live" });
  });

  test("null text deletes the file", async () => {
    const s = await loadSeo(repo(base()), "r");
    const after = applyChange(s, "seo/redirects/old.yml", null);
    expect(after.content.redirects).toEqual([]);
    expect(after.files["seo/redirects/old.yml"]).toBeUndefined();
    expect(s.files["seo/redirects/old.yml"]).toBeDefined();
    expect(checkChange(s, "seo/redirects/old.yml", null)).toEqual([]);
  });
});

describe("newErrors", () => {
  const err = (message: string, entry?: string): SeoIssue => ({ severity: "error", message, target: { collection: "seo-pages", entry } });
  test("only reports errors the change introduced", () => {
    const before = [err("old")];
    const after = [...before, err("new"), { ...err("warn"), severity: "warning" as const }];
    expect(newErrors(before, after).map((i) => i.message)).toEqual(["new"]);
  });
  test("the same message on another entry counts as new", () => {
    expect(newErrors([err("too long", "about")], [err("too long", "about"), err("too long", "pricing")])).toEqual([err("too long", "pricing")]);
  });
});
