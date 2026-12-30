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
/** In-memory repo that records how it was read (sha = "sha:" + path). */
const repo = (files: Map<string, string>) => ({
  treeCalls: 0,
  blobReads: [] as string[][],
  async listTree() {
    this.treeCalls++;
    return [...files.keys()].map((path) => ({ path, sha: `sha:${path}` }));
  },
  async readBlobs(_r: string, list: { path: string; sha: string }[]) {
    this.blobReads.push(list.map((f) => f.path));
    return Object.fromEntries(list.map((f) => [f.path, files.get(f.sha.slice(4))!]));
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

  test("lists the repo once and reads only the files it needs, in one batch", async () => {
    const files = base();
    files.set("images/a-post/cover.jpg", "binary");
    files.set("posts/notes.txt", "not a post");
    files.set("posts/sub/nested.md", "---\ntitle: Nested\n---\n");
    files.set("seo/pages/readme.txt", "not yaml");
    files.set("README.md", "readme");
    const gh = repo(files);
    await loadSeo(gh, "r");
    expect(gh.treeCalls).toBe(1);
    expect(gh.blobReads).toHaveLength(1);
    expect(gh.blobReads[0].sort()).toEqual(
      ["posts/a-post.md", "posts/broken.md", "posts/hidden.md", "posts/retired.md", "seo/pages/pricing.yml", "seo/redirects/old.yml", "seo/site.yml", "tags.yml"].sort(),
    );
  });

  test("a read that runs out of budget fails the whole load", async () => {
    const gh = repo(base());
    gh.readBlobs = async () => {
      throw new Error("The blog has more files than the connector can read in one go. Nothing was changed.");
    };
    await expect(loadSeo(gh, "r")).rejects.toThrow(/Nothing was changed/);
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
