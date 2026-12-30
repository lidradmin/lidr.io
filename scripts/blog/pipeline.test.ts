import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beforeAll, describe, expect, test, vi } from "vitest";
import type { BlogData, BlogReport } from "../../lib/blog/types";
import { buildBlogData, countProblems, formatProblems } from "./pipeline";

vi.mock("../../lib/blog/markdown", async (orig) => {
  const actual = await orig<typeof import("../../lib/blog/markdown")>();
  return {
    ...actual,
    renderMarkdown: (md: string, o: Parameters<typeof actual.renderMarkdown>[1]) => {
      if (md.includes("BOOM")) throw new Error("boom failure");
      return actual.renderMarkdown(md, o);
    },
  };
});
vi.mock("./og", async (orig) => {
  const actual = await orig<typeof import("./og")>();
  return {
    ...actual,
    renderOgImage: (o: { title: string; tagName?: string }) => {
      if (o.title.includes("NOOG")) throw new Error("og failure");
      return actual.renderOgImage(o);
    },
  };
});

const FIXTURES = resolve("tests/fixtures/blog");
let data: BlogData;
let report: BlogReport;
let publicDir: string;

beforeAll(async () => {
  publicDir = mkdtempSync(join(tmpdir(), "pipe-"));
  ({ data, report } = await buildBlogData({ contentDir: FIXTURES, publicDir }));
});

describe("buildBlogData with fixtures", () => {
  test("publishes valid + soft posts, newest first", () => {
    expect(data.enabled).toBe(true);
    expect(data.posts).toHaveLength(13);
    expect(data.posts[0].slug).toBe("welcome-to-the-lidr-blog");
    expect(data.posts.map((p) => p.slug)).toContain("soft-problems-example");
  });
  test("drafts, redirects and broken posts are not published", () => {
    const slugs = data.posts.map((p) => p.slug);
    expect(slugs).not.toContain("draft-post");
    expect(slugs).not.toContain("old-url");
    expect(slugs).not.toContain("broken");
  });
  test("redirects are collected", () => {
    expect(data.redirects).toEqual([{ from: "/blog/old-url/", to: "/blog/welcome-to-the-lidr-blog/" }]);
  });
  test("problems are reported per post", () => {
    expect(report.problems["broken"][0]).toMatchObject({ level: "hard", field: "title" });
    expect(report.problems["soft-problems-example"].map((p) => p.field).sort()).toEqual(["author", "description", "tags"]);
    expect(report.problems["photo-reports-that-hold-up"].some((p) => p.field === "location" && /location/.test(p.message))).toBe(true);
  });
  test("cover and OG images are resolved", () => {
    const welcome = data.posts[0];
    expect(welcome.cover?.src).toBe("/images/blog/welcome-to-the-lidr-blog/cover-1600.jpg");
    expect(welcome.ogImage).toBe(welcome.cover?.src);
    const report = data.posts.find((p) => p.slug === "photo-reports-that-hold-up")!;
    expect(report.ogImage).toBe("/images/blog/_og/photo-reports-that-hold-up.png");
    expect(existsSync(join(publicDir, "images/blog/_og/photo-reports-that-hold-up.png"))).toBe(true);
  });
  test("body is rendered and sanitised", () => {
    const p = data.posts.find((x) => x.slug === "photo-reports-that-hold-up")!;
    expect(p.html).toContain("<picture>");
    expect(p.html).not.toContain("javascript:");
    expect(p.readingMinutes).toBe(1);
  });
  test("tags only include those with posts, with counts", () => {
    expect(data.tags.map((t) => [t.slug, t.count])).toEqual([
      ["reporting", 2],
      ["safety", 10],
      ["site-photos", 2],
    ]);
  });
  test("related posts are computed", () => {
    const p = data.posts.find((x) => x.slug === "photo-reports-that-hold-up")!;
    expect(p.related).toEqual(["welcome-to-the-lidr-blog", "soft-problems-example"]);
  });
});

test("formatProblems lists every problem with detail, countProblems counts them", () => {
  const rep: BlogReport = {
    problems: { a: [{ level: "hard", field: "title", message: "m", detail: "d" }], b: [{ level: "soft", field: "x", message: "n" }] },
  };
  expect(countProblems(rep)).toBe(2);
  expect(formatProblems(rep)).toEqual(["  a [hard] title: m", "    d", "  b [soft] x: n"]);
  expect(countProblems(report)).toBeGreaterThan(0);
});

test("disabled blog returns empty data", async () => {
  const r = await buildBlogData({ contentDir: null, publicDir: mkdtempSync(join(tmpdir(), "pipe-")) });
  expect(r.data).toEqual({ enabled: false, posts: [], tags: [], redirects: [], retired: [] });
  expect(r.manifest).toEqual({});
});

test("the image manifest is returned for the SEO build", async () => {
  const r = await buildBlogData({ contentDir: FIXTURES, publicDir: mkdtempSync(join(tmpdir(), "pipe-")), authors: [] });
  expect(r.manifest["/images/blog/welcome-to-the-lidr-blog/cover.jpg"]).toMatchObject({ src: "/images/blog/welcome-to-the-lidr-blog/cover-1600.jpg" });
});

test("Cyrillic title without a cover gets the share-image soft problem", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pipe-content-"));
  mkdirSync(join(dir, "posts"), { recursive: true });
  copyFileSync(join(FIXTURES, "tags.yml"), join(dir, "tags.yml"));
  const body = Array.from({ length: 40 }, () => "word").join(" ");
  writeFileSync(
    join(dir, "posts", "cyrillic-title.md"),
    `---\ntitle: "Привет мир"\ndescription: "A post whose title has Cyrillic letters in it, long enough to pass checks."\ndate: 2026-11-10\ntags: [safety]\n---\n\n${body}\n`
  );
  const r = await buildBlogData({ contentDir: dir, publicDir: mkdtempSync(join(tmpdir(), "pipe-")) });
  expect(r.data.posts.map((p) => p.slug)).toContain("cyrillic-title");
  expect(r.report.problems["cyrillic-title"].some((p) => p.level === "soft" && /can't show these characters/.test(p.message))).toBe(true);
});

// ---- helpers for temp content dirs ----
const BODY = Array.from({ length: 40 }, () => "word").join(" ");
const DESC = "A description that is long enough to pass the length checks for posts.";
const post = (title: string, extra = "") => `---\ntitle: "${title}"\ndescription: "${DESC}"\ndate: 2026-11-10\ntags: [safety]\n${extra}---\n\n${BODY}\n`;
function mkContent(posts: Record<string, string>, withTags = true) {
  const dir = mkdtempSync(join(tmpdir(), "pipe-content-"));
  mkdirSync(join(dir, "posts"), { recursive: true });
  if (withTags) copyFileSync(join(FIXTURES, "tags.yml"), join(dir, "tags.yml"));
  for (const [n, c] of Object.entries(posts)) writeFileSync(join(dir, "posts", n), c);
  return dir;
}
const build = (dir: string) => buildBlogData({ contentDir: dir, publicDir: mkdtempSync(join(tmpdir(), "pipe-")) });
const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, stdio: "pipe" });
const msgs = (r: BlogReport, k: string) => (r.problems[k] ?? []).map((p) => p.message);

describe("guards", () => {
  test("missing posts/ throws; empty posts/ is fine", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pipe-content-"));
    await expect(build(dir)).rejects.toThrow(/no posts\/ folder/);
    const r = await build(mkContent({}));
    expect(r.data.enabled).toBe(true);
    expect(r.data.posts).toHaveLength(0);
  });
  test("non-.md entries are reported under _content and don't throw", async () => {
    const dir = mkContent({ "a.md": post("A"), "b.markdown": "x", "C.MD": "x" });
    mkdirSync(join(dir, "posts", "dir.md"));
    const r = await build(dir);
    expect(r.data.posts.map((p) => p.slug)).toEqual(["a"]);
    expect(r.report.problems["_content"]).toHaveLength(3);
  });
  test("two runs give identical data", async () => {
    const a = await buildBlogData({ contentDir: FIXTURES, publicDir: mkdtempSync(join(tmpdir(), "pipe-")) });
    const b = await buildBlogData({ contentDir: FIXTURES, publicDir: mkdtempSync(join(tmpdir(), "pipe-")) });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
  test("future-dated post gets a soft problem but stays published", async () => {
    const dir = mkContent({ "f.md": post("A future dated post title").replace("2026-11-10", "2090-01-01") });
    const r = await build(dir);
    expect(r.data.posts[0].date).toBe("2090-01-01");
    expect(msgs(r.report, "f").some((m) => /in the future \(2090-01-01\)/.test(m))).toBe(true);
  });
  test("image folder without a post goes to _images with the folder name", async () => {
    const dir = mkContent({ "a.md": post("A") });
    mkdirSync(join(dir, "images", "ghost"), { recursive: true });
    writeFileSync(join(dir, "images", "ghost", "bad.jpg"), "not an image");
    const r = await build(dir);
    expect(r.report.problems["ghost"]).toBeUndefined();
    expect(msgs(r.report, "_images")[0]).toMatch(/^ghost: /);
  });
});

describe("redirects", () => {
  const redirect = (to: string) => `---\nredirectTo: ${to}\n---\n`;
  test("normalises trailing slash", async () => {
    const r = await build(mkContent({ "a.md": post("A"), "old.md": redirect("/blog/a") }));
    expect(r.data.redirects).toEqual([{ from: "/blog/old/", to: "/blog/a/" }]);
  });
  test("collapses chains to the final target", async () => {
    const r = await build(mkContent({ "a.md": post("A"), "b.md": redirect("/blog/a/"), "c.md": redirect("/blog/b/") }));
    expect(r.data.redirects).toEqual([
      { from: "/blog/b/", to: "/blog/a/" },
      { from: "/blog/c/", to: "/blog/a/" },
    ]);
    expect(r.report.problems["b"]).toBeUndefined();
  });
  test("loops are removed with a soft problem", async () => {
    const r = await build(mkContent({ "a.md": redirect("/blog/b/"), "b.md": redirect("/blog/a/") }));
    expect(r.data.redirects).toEqual([]);
    expect(msgs(r.report, "a")).toContain("This post redirects in a loop (a → b → a). The redirect was removed.");
    expect(msgs(r.report, "b")).toContain("This post redirects in a loop (b → a → b). The redirect was removed.");
  });
  test("dead target keeps the redirect and warns", async () => {
    const r = await build(mkContent({ "old.md": redirect("/blog/gone/"), "d.md": post("D", "draft: true\n"), "old2.md": redirect("/blog/d/") }));
    expect(r.data.redirects).toHaveLength(2);
    expect(msgs(r.report, "old")).toContain("This post redirects to /blog/gone/, which isn't published.");
    expect(msgs(r.report, "old2")).toContain("This post redirects to /blog/d/, which isn't published.");
  });
});

describe("covers", () => {
  test("cover without alt gets empty alt; body images are all lazy when a cover exists", async () => {
    const dir = mkContent({ "a.md": post("A", "cover: /images/blog/a/cover.jpg\n").replace(BODY, `![x](/images/blog/a/cover.jpg)\n\n${BODY}`) });
    mkdirSync(join(dir, "images", "a"), { recursive: true });
    copyFileSync(join(FIXTURES, "images/welcome-to-the-lidr-blog/cover.jpg"), join(dir, "images/a/cover.jpg"));
    const r = await build(dir);
    const p = r.data.posts[0];
    expect(p.cover?.alt).toBe("");
    expect(p.html).toContain("<picture>");
    expect(p.html).not.toContain("fetchpriority");
    expect(p.html).toContain('loading="lazy"');
  });
  test.each(["__proto__", "constructor"])("cover %s is not found", async (cover) => {
    const r = await build(mkContent({ "a.md": post("A", `cover: ${cover}\n`) }));
    expect(r.data.posts[0].cover).toBeUndefined();
    const all = Object.values(r.report.problems).flat().map((p) => p.message);
    expect(all.some((m) => /Cover photo not found|cover/i.test(m))).toBe(true);
  });
  test("manifest-less cover path reports not found", async () => {
    const r = await build(mkContent({ "a.md": post("A", "cover: /images/blog/a/nope.jpg\n") }));
    expect(r.data.posts[0].cover).toBeUndefined();
    expect(msgs(r.report, "a").some((m) => m.startsWith("Cover photo not found"))).toBe(true);
  });
});

describe("authors, share image, noindex", () => {
  const withAuthors = (dir: string) =>
    buildBlogData({
      contentDir: dir,
      publicDir: mkdtempSync(join(tmpdir(), "pipe-")),
      authors: [
        { slug: "jane-doe", name: "Jane Doe", role: "Site manager", linkedin: "https://www.linkedin.com/in/jane", photo: "/images/blog/authors/jane.jpg", photoAlt: "Jane on site" },
        { slug: "no-photo", name: "No Photo", photo: "/images/blog/authors/missing.jpg", photoAlt: "x" },
      ],
    });
  const addImage = (dir: string, folder: string, name: string) => {
    mkdirSync(join(dir, "images", folder), { recursive: true });
    copyFileSync(join(FIXTURES, "images/welcome-to-the-lidr-blog/cover.jpg"), join(dir, "images", folder, name));
  };
  test("unknown author: soft problem and no byline", async () => {
    const r = await withAuthors(mkContent({ "a.md": post("A", "author: someone-else\n") }));
    expect(r.data.posts[0].author).toBeUndefined();
    expect(msgs(r.report, "a")).toContain('The author "someone-else" isn\'t in the author list, so no byline is shown.');
  });
  test("known author is resolved, photo looked up in the image manifest", async () => {
    const dir = mkContent({ "a.md": post("A", "author: jane-doe\n"), "b.md": post("B", "author: no-photo\n") });
    addImage(dir, "authors", "jane.jpg");
    const r = await withAuthors(dir);
    const a = r.data.posts.find((p) => p.slug === "a")!;
    expect(a.author).toMatchObject({ slug: "jane-doe", name: "Jane Doe", role: "Site manager", linkedin: "https://www.linkedin.com/in/jane" });
    expect(a.author?.photo).toEqual({ url: "/images/blog/authors/jane-1600.jpg", alt: "Jane on site" });
    const b = r.data.posts.find((p) => p.slug === "b")!;
    expect(b.author?.name).toBe("No Photo");
    expect(b.author?.photo).toBeUndefined();
    expect((r.report.problems["a"] ?? []).filter((x) => x.field === "author")).toEqual([]);
  });
  test("share image becomes the ogImage and no card is generated", async () => {
    const dir = mkContent({ "a.md": post("A", "shareImage: /images/blog/a/share.jpg\nshareImageAlt: A site\n") });
    addImage(dir, "a", "share.jpg");
    const publicDir = mkdtempSync(join(tmpdir(), "pipe-"));
    const r = await buildBlogData({ contentDir: dir, publicDir });
    const p = r.data.posts[0];
    expect(p.share).toMatchObject({ src: "/images/blog/a/share-1600.jpg", alt: "A site" });
    expect(p.ogImage).toBe("/images/blog/a/share-1600.jpg");
    expect(existsSync(join(publicDir, "images/blog/_og/a.png"))).toBe(false);
  });
  test("share image wins over the cover", async () => {
    const dir = mkContent({ "a.md": post("A", "cover: /images/blog/a/cover.jpg\ncoverAlt: c\nshareImage: /images/blog/a/share.jpg\nshareImageAlt: s\n") });
    addImage(dir, "a", "cover.jpg");
    addImage(dir, "a", "share.jpg");
    const p = (await build(dir)).data.posts[0];
    expect(p.cover?.src).toBe("/images/blog/a/cover-1600.jpg");
    expect(p.ogImage).toBe("/images/blog/a/share-1600.jpg");
  });
  test("missing share image: soft problem, generated card stays", async () => {
    const r = await build(mkContent({ "a.md": post("A", "shareImage: /images/blog/a/nope.jpg\nshareImageAlt: s\n") }));
    expect(r.data.posts[0].share).toBeUndefined();
    expect(r.data.posts[0].ogImage).toBe("/images/blog/_og/a.png");
    expect(msgs(r.report, "a")).toContain("Share image not found: /images/blog/a/nope.jpg. Upload it again in the editor.");
  });
  test("a post dated from 2027-01-01 without an author gets a soft problem; older posts don't", async () => {
    const r = await build(mkContent({ "new.md": post("New").replace("2026-11-10", "2027-01-02"), "old.md": post("Old") }));
    expect(msgs(r.report, "new")).toContain("Pick an author so readers and Google can see who wrote this post.");
    expect((r.report.problems["old"] ?? []).filter((x) => x.field === "author")).toEqual([]);
  });
  test("noindex: true is carried to the built post; others have no noindex key", async () => {
    const r = await build(mkContent({ "a.md": post("A", "noindex: true\n"), "b.md": post("B") }));
    expect(r.data.posts.find((p) => p.slug === "a")!.noindex).toBe(true);
    expect("noindex" in JSON.parse(JSON.stringify(r.data.posts.find((p) => p.slug === "b")))).toBe(false);
  });
});

describe("last-good and tags history", () => {
  function repo() {
    const dir = mkContent({});
    git(dir, "init", "-q");
    return dir;
  }
  const commit = (dir: string, m: string) => {
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", m);
  };
  test("broken v2 falls back to good v1 with the still-live message", async () => {
    const dir = repo();
    writeFileSync(join(dir, "posts", "p.md"), post("Good"));
    commit(dir, "v1");
    writeFileSync(join(dir, "posts", "p.md"), "---\ntitle: \"\"\n---\nbroken\n");
    commit(dir, "v2");
    const r = await build(dir);
    expect(r.data.posts[0]).toMatchObject({ slug: "p", title: "Good", source: "last-good" });
    expect(msgs(r.report, "p").some((m) => /previous version is still live/.test(m))).toBe(true);
  });
  test("draft v1 gives no still-live message and isn't published", async () => {
    const dir = repo();
    writeFileSync(join(dir, "posts", "p.md"), post("Draft", "draft: true\n"));
    commit(dir, "v1");
    writeFileSync(join(dir, "posts", "p.md"), "---\ntitle: \"\"\n---\nbroken\n");
    commit(dir, "v2");
    const r = await build(dir);
    expect(r.data.posts).toHaveLength(0);
    expect(msgs(r.report, "p").some((m) => /still live/.test(m))).toBe(false);
  });
  test("broken tags.yml falls back to the previous one", async () => {
    const dir = repo();
    writeFileSync(join(dir, "posts", "p.md"), post("A perfectly fine post"));
    commit(dir, "v1");
    writeFileSync(join(dir, "tags.yml"), "tags: [\n");
    commit(dir, "v2");
    const r = await build(dir);
    expect(msgs(r.report, "_tags")).toContain("tags.yml has a problem, so the previous tag list is still in use.");
    expect(r.data.tags.map((t) => t.slug)).toEqual(["safety"]);
    expect(r.report.problems["p"]).toBeUndefined();
  });
  test("broken tags.yml with no history: empty tags, no per-post tag noise", async () => {
    const dir = mkContent({ "p.md": post("A perfectly fine post") }, false);
    writeFileSync(join(dir, "tags.yml"), "tags: [\n");
    const r = await build(dir);
    expect(r.data.tags).toEqual([]);
    expect(r.report.problems["_tags"].length).toBeGreaterThan(0);
    expect((r.report.problems["p"] ?? []).filter((p) => p.field === "tags")).toEqual([]);
  });
  test("missing tags.yml adds a _tags problem", async () => {
    const r = await build(mkContent({ "p.md": post("A perfectly fine post") }, false));
    expect(msgs(r.report, "_tags")[0]).toMatch(/tags\.yml is missing/);
  });
});

describe("render failures", () => {
  const postBody = (title: string, text: string) => post(title).replace(BODY, text);
  function repo() {
    const dir = mkContent({});
    git(dir, "init", "-q");
    return dir;
  }
  const commit = (dir: string, m: string) => {
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", m);
  };
  test("v1 good, v2 fails to render: stays live from v1 with exactly one hard problem", async () => {
    const dir = repo();
    writeFileSync(join(dir, "posts", "p.md"), postBody("A perfectly fine post", BODY));
    writeFileSync(join(dir, "posts", "q.md"), postBody("Another fine post here", BODY));
    commit(dir, "v1");
    writeFileSync(join(dir, "posts", "p.md"), postBody("A perfectly fine post", `BOOM ${BODY}`));
    commit(dir, "v2");
    const r = await build(dir);
    const p = r.data.posts.find((x) => x.slug === "p")!;
    expect(p.source).toBe("last-good");
    expect(p.html).not.toContain("BOOM");
    const hard = r.report.problems["p"].filter((x) => x.level === "hard");
    expect(hard).toHaveLength(1);
    expect(hard[0].detail).toBe("boom failure");
    expect(msgs(r.report, "p").some((m) => /still live/.test(m))).toBe(true);
  });
  test("v1 and v2 both fail to render: post dropped", async () => {
    const dir = repo();
    writeFileSync(join(dir, "posts", "p.md"), postBody("A perfectly fine post", `BOOM ${BODY}`));
    writeFileSync(join(dir, "posts", "q.md"), postBody("Another fine post here", BODY));
    writeFileSync(join(dir, "posts", "r.md"), postBody("Third fine post here", BODY));
    commit(dir, "v1");
    writeFileSync(join(dir, "posts", "p.md"), postBody("A perfectly fine post", `BOOM again ${BODY}`));
    commit(dir, "v2");
    const r = await build(dir);
    expect(r.data.posts.map((x) => x.slug).sort()).toEqual(["q", "r"]);
  });
  test("every post failing aborts the build; 1 of 13 does not", async () => {
    await expect(build(mkContent({ "a.md": postBody("A perfectly fine post", `BOOM ${BODY}`), "b.md": postBody("Another fine post here", `BOOM ${BODY}`) }))).rejects.toThrow(
      /Blog build aborted: 2 of 2 posts failed to render — likely a code problem\. First error: boom failure/
    );
    const posts: Record<string, string> = { "bad.md": postBody("A perfectly fine post", `BOOM ${BODY}`) };
    for (let i = 0; i < 12; i++) posts[`ok-${i}.md`] = post(`A perfectly fine post ${i}`);
    const r = await build(mkContent(posts));
    expect(r.data.posts).toHaveLength(12);
  });
  test("systematic OG failure aborts the build", async () => {
    await expect(build(mkContent({ "a.md": post("NOOG one title"), "b.md": post("NOOG two title") }))).rejects.toThrow(/share images failed to generate/);
  });
  test("single OG failure falls back to the default image", async () => {
    const posts: Record<string, string> = { "bad.md": post("NOOG one title") };
    for (let i = 0; i < 3; i++) posts[`ok-${i}.md`] = post(`A perfectly fine post ${i}`);
    const r = await build(mkContent(posts));
    expect(r.data.posts.find((x) => x.slug === "bad")!.ogImage).toBe("/images/blog/_og/_blog.png");
  });
  test("redirect into a removed loop is flagged", async () => {
    const rd = (to: string) => `---\nredirectTo: ${to}\n---\n`;
    const r = await build(mkContent({ "a.md": rd("/blog/b/"), "b.md": rd("/blog/a/"), "c.md": rd("/blog/a/") }));
    expect(r.data.redirects).toEqual([{ from: "/blog/c/", to: "/blog/a/" }]);
    expect(msgs(r.report, "c")).toContain("This post redirects to /blog/a/, which is part of a redirect loop and isn't published.");
  });
  test("restored tags.yml re-enables unknown-tag warnings", async () => {
    const dir = repo();
    writeFileSync(join(dir, "posts", "p.md"), post("A perfectly fine post").replace("[safety]", "[nope]"));
    commit(dir, "v1");
    writeFileSync(join(dir, "tags.yml"), "tags: [\n");
    commit(dir, "v2");
    const r = await build(dir);
    expect((r.report.problems["p"] ?? []).some((p) => p.field === "tags")).toBe(true);
  });
  test("a one-post blog whose only post fails to render aborts", async () => {
    await expect(build(mkContent({ "a.md": postBody("A perfectly fine post", `BOOM ${BODY}`) }))).rejects.toThrow(/nothing is left to publish/);
  });
  test("history is walked lazily: an unreadable older blob doesn't matter once a newer good version is found", async () => {
    const dir = repo();
    const file = join(dir, "posts", "p.md");
    writeFileSync(file, postBody("A perfectly fine post", BODY));
    commit(dir, "v1");
    const oid1 = git(dir, "rev-parse", "HEAD:posts/p.md").toString().trim();
    writeFileSync(file, postBody("A perfectly fine post", `${BODY} second`));
    commit(dir, "v2");
    writeFileSync(file, postBody("A perfectly fine post", `BOOM ${BODY}`));
    commit(dir, "v3");
    rmSync(join(dir, ".git", "objects", oid1.slice(0, 2), oid1.slice(2)));
    const r = await build(dir);
    expect(r.data.posts[0]).toMatchObject({ slug: "p", source: "last-good" });
    expect(r.data.posts[0].html).toContain("second");
  });
});

describe("content lint", () => {
  const withBody = (title: string, text: string) => post(title).replace(BODY, text);
  test("duplicate titles get a soft problem on each post", async () => {
    const r = await build(mkContent({ "a.md": post("Same title for two posts"), "b.md": post("same title for two POSTS"), "c.md": post("A different title entirely") }));
    for (const s of ["a", "b"]) {
      expect(r.report.problems[s].some((p) => p.field === "title" && /another post has the same title/i.test(p.message))).toBe(true);
    }
    expect((r.report.problems["c"] ?? []).some((p) => p.field === "title")).toBe(false);
  });
  test("links to blog posts that don't exist get a soft problem", async () => {
    const text = `See [b](/blog/b/), [gone](/blog/missing-post/), [frag](/blog/b/#intro), [nos](/blog/b), [tag](/blog/tag/safety/), [home](/blog/) and [abs](https://lidr.io/blog/also-missing) and [abs2](https://www.lidr.io/blog/b/#x). ${BODY}`;
    const r = await build(mkContent({ "a.md": withBody("A post with several links", text), "b.md": post("The other post here") }));
    const m = (r.report.problems["a"] ?? []).filter((p) => p.field === "links").map((p) => p.message);
    expect(m).toHaveLength(2);
    expect(m.join(" ")).toMatch(/missing-post/);
    expect(m.join(" ")).toMatch(/also-missing/);
  });
  test("links to a retired post that redirects don't warn", async () => {
    const r = await build(
      mkContent({ "a.md": withBody("A post linking to old", `Read [old](/blog/old/). ${BODY}`), "b.md": post("The target post here"), "old.md": "---\nredirectTo: /blog/b/\n---\n" })
    );
    expect((r.report.problems["a"] ?? []).some((p) => p.field === "links")).toBe(false);
  });
});

describe("content lint refinements", () => {
  const withBody = (title: string, text: string) => post(title).replace(BODY, text);
  const linkMsgs = (r: { report: BlogReport }, k: string) => (r.report.problems[k] ?? []).filter((p) => p.field === "links").map((p) => p.message);
  test("link to a draft says it isn't published yet; unknown says doesn't exist", async () => {
    const r = await build(mkContent({ "a.md": withBody("A post linking around", `[d](/blog/drafty/) [u](/blog/unknown/) ${BODY}`), "drafty.md": post("A draft post here", "draft: true\n") }));
    const m = linkMsgs(r, "a");
    expect(m).toHaveLength(2);
    expect(m.find((x) => /drafty/.test(x))).toMatch(/isn't published yet \(it may be a draft\)/);
    expect(m.find((x) => /unknown/.test(x))).toMatch(/doesn't exist/);
  });
  test("uppercase, underscore and sub-path links are invalid addresses", async () => {
    const r = await build(mkContent({ "a.md": withBody("A post with bad links", `[x](/blog/My-Post/) [y](/blog/my_post/) [z](/blog/a/b/) ${BODY}`) }));
    const m = linkMsgs(r, "a");
    expect(m).toHaveLength(3);
    for (const x of m) expect(x).toMatch(/isn't a valid post address/);
    expect(m.join(" ")).toContain("/blog/My-Post");
  });
  test("tag, page, index, rss, query, fragment and http forms", async () => {
    const text = `[t](/blog/tag/x/) [p](/blog/page/2/) [i](/blog/) [r](/blog/rss.xml) [q](/blog/b/?x=1) [f](/blog/b/#frag) [h](http://lidr.io/blog/missing/) [ix](/blog/b/index.html) ${BODY}`;
    const r = await build(mkContent({ "a.md": withBody("A post with many forms", text), "b.md": post("The other post here") }));
    const m = linkMsgs(r, "a");
    expect(m).toHaveLength(1);
    expect(m[0]).toMatch(/missing/);
  });
  test("whitespace and three-way duplicate titles", async () => {
    const r = await build(mkContent({ "a.md": post("Same   title here"), "b.md": post("Same title here"), "c.md": post("SAME title  here") }));
    for (const s of ["a", "b", "c"]) {
      const t = (r.report.problems[s] ?? []).filter((p) => p.field === "title");
      expect(t).toHaveLength(1);
      expect(t[0].message).toMatch(/same title/i);
    }
  });
  test("last-good posts skip title and link lint", async () => {
    const dir = mkContent({});
    git(dir, "init", "-q");
    writeFileSync(join(dir, "posts", "p.md"), withBody("Duplicated title post", `[g](/blog/gone/) ${BODY}`));
    writeFileSync(join(dir, "posts", "q.md"), post("Duplicated title post"));
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "v1");
    writeFileSync(join(dir, "posts", "p.md"), withBody("Duplicated title post", `BOOM [g](/blog/gone/) ${BODY}`));
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "v2");
    const r = await build(dir);
    expect(r.data.posts.find((x) => x.slug === "p")!.source).toBe("last-good");
    expect(linkMsgs(r, "p")).toHaveLength(0);
    expect((r.report.problems["p"] ?? []).some((p) => p.field === "title")).toBe(false);
    expect((r.report.problems["q"] ?? []).some((p) => p.field === "title")).toBe(false);
  });
  test("a code block containing a literal href is not a link", async () => {
    const r = await build(mkContent({ "a.md": withBody("A post with code sample", `\`\`\`\n<a href="/blog/x/">x</a>\n\`\`\`\n\nInline \`<a href="/blog/y/">\` too. ${BODY}`) }));
    expect(linkMsgs(r, "a")).toHaveLength(0);
  });
});

describe("retired posts", () => {
  const redirect = (to: string) => `---\nredirectTo: ${to}\n---\n`;
  function repo(posts: Record<string, string> = {}) {
    const dir = mkContent(posts);
    git(dir, "init", "-q");
    return dir;
  }
  const commit = (dir: string, m: string) => {
    git(dir, "add", "-A", ".");
    git(dir, "commit", "-q", "-m", m);
  };
  test("fixtures: the redirect post is retired with its target", () => {
    expect(data.retired).toEqual([{ slug: "old-url", redirectTo: "/blog/welcome-to-the-lidr-blog/" }]);
  });
  test("a post hidden after being live is retired", async () => {
    const dir = repo({ "a.md": post("A") });
    writeFileSync(join(dir, "posts", "p.md"), post("Was live"));
    commit(dir, "v1");
    writeFileSync(join(dir, "posts", "p.md"), post("Was live", "draft: true\n"));
    commit(dir, "v2");
    const r = await build(dir);
    expect(r.data.posts.map((p) => p.slug)).toEqual(["a"]);
    expect(r.data.retired).toEqual([{ slug: "p" }]);
  });
  test("an uncommitted hide of a committed live post is retired", async () => {
    const dir = repo();
    writeFileSync(join(dir, "posts", "p.md"), post("Was live"));
    commit(dir, "v1");
    writeFileSync(join(dir, "posts", "p.md"), post("Was live", "draft: true\n"));
    expect((await build(dir)).data.retired).toEqual([{ slug: "p" }]);
  });
  test("a draft that was never live is not retired", async () => {
    const dir = repo();
    writeFileSync(join(dir, "posts", "p.md"), post("Never live", "draft: true\n"));
    commit(dir, "v1");
    writeFileSync(join(dir, "posts", "p.md"), post("Still never live", "draft: true\n"));
    commit(dir, "v2");
    expect((await build(dir)).data.retired).toEqual([]);
  });
  test("a deleted post is retired; a deleted then re-added live post is not", async () => {
    const dir = repo({ "a.md": post("A"), "gone.md": post("Gone"), "back.md": post("Back") });
    commit(dir, "v1");
    rmSync(join(dir, "posts", "gone.md"));
    rmSync(join(dir, "posts", "back.md"));
    commit(dir, "v2");
    writeFileSync(join(dir, "posts", "back.md"), post("Back again"));
    commit(dir, "v3");
    const r = await build(dir);
    expect(r.data.posts.map((p) => p.slug).sort()).toEqual(["a", "back"]);
    expect(r.data.retired).toEqual([{ slug: "gone" }]);
  });
  test("a renamed post retires its old slug", async () => {
    const dir = repo({ "old-name.md": post("Renamed") });
    commit(dir, "v1");
    git(dir, "mv", "posts/old-name.md", "posts/new-name.md");
    commit(dir, "v2");
    const r = await build(dir);
    expect(r.data.retired).toEqual([{ slug: "old-name" }]);
  });
  test("deleted files that aren't valid post names are ignored", async () => {
    const dir = repo({ "a.md": post("A"), "Bad_Name.md": post("Bad"), "notes.txt": "x" });
    commit(dir, "v1");
    rmSync(join(dir, "posts", "Bad_Name.md"));
    rmSync(join(dir, "posts", "notes.txt"));
    commit(dir, "v2");
    expect((await build(dir)).data.retired).toEqual([]);
  });
  test("redirect posts are retired with the final (chain-collapsed) target, sorted by slug", async () => {
    const r = await build(mkContent({ "a.md": post("A"), "c.md": redirect("/blog/b"), "b.md": redirect("/blog/a/") }));
    expect(r.data.retired).toEqual([
      { slug: "b", redirectTo: "/blog/a/" },
      { slug: "c", redirectTo: "/blog/a/" },
    ]);
    expect(r.data.redirects).toHaveLength(2);
  });
  test("without a git repo, drafts are not retired", async () => {
    const r = await build(mkContent({ "a.md": post("A"), "p.md": post("P", "draft: true\n") }));
    expect(r.data.retired).toEqual([]);
  });
  test("a live post is never retired", async () => {
    const dir = repo();
    writeFileSync(join(dir, "posts", "p.md"), post("Live v1"));
    commit(dir, "v1");
    writeFileSync(join(dir, "posts", "p.md"), post("Hidden", "draft: true\n"));
    commit(dir, "v2");
    writeFileSync(join(dir, "posts", "p.md"), post("Live again"));
    commit(dir, "v3");
    const r = await build(dir);
    expect(r.data.posts.map((p) => p.slug)).toEqual(["p"]);
    expect(r.data.retired).toEqual([]);
  });
});

describe("SEO and author photo folders", () => {
  test("images/seo and images/authors are published under /images/blog/ without being treated as posts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "seo-img-"));
    const pub = mkdtempSync(join(tmpdir(), "seo-img-pub-"));
    mkdirSync(join(dir, "posts"));
    copyFileSync(join(FIXTURES, "posts", "welcome-to-the-lidr-blog.md"), join(dir, "posts", "welcome-to-the-lidr-blog.md"));
    copyFileSync(join(FIXTURES, "tags.yml"), join(dir, "tags.yml"));
    const sharp = (await import("sharp")).default;
    for (const folder of ["seo", "authors"]) {
      mkdirSync(join(dir, "images", folder), { recursive: true });
      await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#456" } }).jpeg().toFile(join(dir, "images", folder, "photo.jpg"));
    }
    const r = await buildBlogData({ contentDir: dir, publicDir: pub });
    expect(r.manifest["/images/blog/seo/photo.jpg"]).toMatchObject({ src: "/images/blog/seo/photo-1600.jpg", width: 1200, height: 630 });
    expect(r.manifest["/images/blog/authors/photo.jpg"]).toMatchObject({ src: "/images/blog/authors/photo-1600.jpg" });
    expect(existsSync(join(pub, "images/blog/seo/photo.jpg"))).toBe(true);
    expect(existsSync(join(pub, "images/blog/authors/photo-1600.jpg"))).toBe(true);
    expect(r.report.problems).not.toHaveProperty("seo");
    expect(r.report.problems).not.toHaveProperty("authors");
    expect(r.report.problems._images ?? []).toEqual([]);
    rmSync(dir, { recursive: true, force: true });
    rmSync(pub, { recursive: true, force: true });
  });
});
