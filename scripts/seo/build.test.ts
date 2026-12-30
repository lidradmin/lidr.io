// scripts/seo/build.test.ts
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { EMPTY_BLOG, type BlogData } from "../../lib/blog/types";
import { parseSeoFiles } from "../../lib/seo/parse";
import { ROUTES } from "../../lib/seo/routes.generated";
import { EMPTY_SEO } from "../../lib/seo/types";
import { buildSeoData, finishSeoForBuild, readSeoForBuild, reservedRedirects, seoProblems } from "./build";
import { contentCommit, readSeoFiles } from "./load";

const manifest = { "/images/blog/seo/team.jpg": { src: "/images/blog/seo/team-1600.jpg", srcset: "", width: 1600, height: 900 } };
const blog: BlogData = { ...EMPTY_BLOG, enabled: true };

describe("buildSeoData", () => {
  test("keeps valid entries, resolves images, reports drops", () => {
    const parsed = parseSeoFiles({
      "seo/pages/about.yml": "title: About the Lidr team\nshareImage: /images/blog/seo/team.jpg\nshareImageAlt: The team\n",
      "seo/pages/pricing.yml": `title: ${"x".repeat(70)}\n`,
      "seo/redirects/a.yml": "from: /old/\nto: /about/\n",
    });
    const { seo, issues } = buildSeoData({ parsed, blog, manifest, commit: "abc" });
    expect(seo.pages).toEqual({ about: { title: "About the Lidr team", shareImage: "/images/blog/seo/team.jpg", shareImageAlt: "The team" } });
    expect(seo.images["/images/blog/seo/team.jpg"]).toEqual({ url: "https://lidr.io/images/blog/seo/team-1600.jpg", width: 1600, height: 900 });
    expect(seo.redirects).toEqual([{ from: "/old/", to: "/about/" }]);
    expect(seo.contentCommit).toBe("abc");
    expect(issues).toHaveLength(1);
  });

  test("a share image that wasn't uploaded is dropped with a warning", () => {
    const parsed = parseSeoFiles({ "seo/pages/about.yml": "shareImage: /images/blog/seo/missing.jpg\nshareImageAlt: X\n" });
    const { seo, issues } = buildSeoData({ parsed, blog, manifest: {}, commit: null });
    expect(seo.pages.about).toBeUndefined();
    expect(issues[0]).toMatchObject({ severity: "warning", target: { entry: "about", field: "shareImage" } });
  });

  test("seoProblems maps issues to soft report problems, keeping error vs warning for the notifier", () => {
    expect(
      seoProblems([
        { severity: "error", message: "M", target: { collection: "seo-pages", entry: "about", field: "title" } },
        { severity: "warning", message: "W", target: { collection: "seo-redirects", entry: "r", field: "to" } },
      ])
    ).toEqual([
      { level: "soft", seo: "error", field: "SEO → Pages → about → title", message: "M" },
      { level: "soft", seo: "warning", field: "SEO → Redirects → r → to", message: "W" },
    ]);
  });
});

describe("loading from a content checkout", () => {
  const mkContent = () => {
    const dir = mkdtempSync(join(tmpdir(), "seo-content-"));
    mkdirSync(join(dir, "posts"), { recursive: true });
    return dir;
  };

  test("readSeoFiles picks up only SEO YAML files", () => {
    const dir = mkContent();
    mkdirSync(join(dir, "seo", "pages"), { recursive: true });
    mkdirSync(join(dir, "seo", "redirects"), { recursive: true });
    writeFileSync(join(dir, "seo", "pages", "about.yml"), "title: x\n");
    writeFileSync(join(dir, "seo", "pages", "notes.txt"), "ignored");
    writeFileSync(join(dir, "seo", "redirects", "a.yaml"), "from: /a/\n");
    writeFileSync(join(dir, "seo", "site.yml"), "aiCrawlers: allow\n");
    writeFileSync(join(dir, "authors.yml"), "authors: []\n");
    writeFileSync(join(dir, "tags.yml"), "ignored: true\n");
    expect(Object.keys(readSeoFiles(dir).files).sort()).toEqual(["authors.yml", "seo/pages/about.yml", "seo/redirects/a.yaml", "seo/site.yml"]);
  });

  test("contentCommit is the checkout's HEAD, or null outside git", () => {
    const dir = mkContent();
    expect(contentCommit(dir)).toBeNull();
    const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, stdio: "pipe" });
    git("init", "-q");
    git("commit", "-q", "--allow-empty", "-m", "x");
    expect(contentCommit(dir)).toMatch(/^[0-9a-f]{40}$/);
  });

  test("contentCommit is null for a folder inside some other git repo", () => {
    const repo = realpathSync(mkContent());
    const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: repo, stdio: "pipe" });
    git("init", "-q");
    git("commit", "-q", "--allow-empty", "-m", "x");
    const sub = join(repo, "sub");
    mkdirSync(sub);
    expect(contentCommit(sub)).toBeNull();
    expect(contentCommit(repo)).toMatch(/^[0-9a-f]{40}$/);
  });

  test("an unreadable file is skipped and reported; the others still load", () => {
    const dir = mkContent();
    mkdirSync(join(dir, "seo", "pages"), { recursive: true });
    writeFileSync(join(dir, "seo", "pages", "about.yml"), "title: About the Lidr team\n");
    writeFileSync(join(dir, "seo", "pages", "pricing.yml"), "title: y\n");
    chmodSync(join(dir, "seo", "pages", "pricing.yml"), 0o000);
    const r = readSeoFiles(dir);
    expect(Object.keys(r.files)).toEqual(["seo/pages/about.yml"]);
    expect(r.unreadable).toEqual(["seo/pages/pricing.yml"]);
    const read = readSeoForBuild(dir);
    expect(read.error).toBeUndefined();
    const out = finishSeoForBuild(read, { contentDir: dir, blog, manifest: {} });
    expect(out.seo.pages.about).toEqual({ title: "About the Lidr team" });
    expect(out.problems).toEqual([expect.objectContaining({ level: "soft", message: expect.stringContaining("seo/pages/pricing.yml") })]);
    expect(out.notes).toEqual([{ severity: "error", message: expect.stringContaining("seo/pages/pricing.yml") }]);
    chmodSync(join(dir, "seo", "pages", "pricing.yml"), 0o644);
  });

  test("a page missing from the generated list is reported, and the live list is used for validation", () => {
    const dir = mkContent();
    mkdirSync(join(dir, "seo", "redirects"), { recursive: true });
    writeFileSync(join(dir, "seo", "redirects", "a.yml"), "from: /old/\nto: /brand-new/\n");
    const app = mkdtempSync(join(tmpdir(), "seo-app-"));
    for (const r of [...ROUTES.map((x) => x.replace(/^\/|\/$/g, "")), "brand-new"]) {
      mkdirSync(join(app, r), { recursive: true });
      writeFileSync(join(app, r, "page.tsx"), "");
    }
    const out = finishSeoForBuild(readSeoForBuild(dir), { contentDir: dir, blog, manifest: {}, appDir: app });
    expect(out.seo.redirects).toEqual([{ from: "/old/", to: "/brand-new/" }]);
    expect(out.problems).toEqual([
      { level: "soft", seo: "warning", field: "SEO", message: "The site's page list is out of date. A developer needs to run `npm run seo:routes`." },
    ]);
    expect(out.notes).toEqual([{ severity: "warning", message: expect.stringContaining("For developers") }]);
  });

  test("an SEO redirect from an address public/_redirects already handles is ignored and reported", () => {
    const dir = mkContent();
    mkdirSync(join(dir, "seo", "redirects"), { recursive: true });
    writeFileSync(join(dir, "seo", "redirects", "a.yml"), "from: /sign-up/\nto: /features/\n");
    const file = join(mkdtempSync(join(tmpdir(), "seo-redir-")), "_redirects");
    writeFileSync(file, "# hand written\n\n/sign-up   /  301\n/sign-up/  /  301\n\n# blog (generated)\n/blog/old/  /blog/new/  301\n");
    const out = finishSeoForBuild(readSeoForBuild(dir), { contentDir: dir, blog, manifest: {}, redirectsFile: file });
    expect(out.seo.redirects).toEqual([]);
    expect(out.notes).toEqual([]); // entry issues reach the report as issues, not notes
    expect(out.problems[0].message).toContain("already redirected by the site itself");
  });

  test("reservedRedirects: skips comments, blanks and the generated block; missing file → empty", () => {
    const file = join(mkdtempSync(join(tmpdir(), "seo-redir-")), "_redirects");
    writeFileSync(file, "# c\n\n/sign-up   /  301\n/Old-Page  /x/  302\n\n# blog (generated)\n/blog/old/  /blog/new/  301\n");
    expect(reservedRedirects(file)).toEqual(["/sign-up/", "/Old-Page/"]);
    expect(reservedRedirects(join(tmpdir(), "does-not-exist-xyz", "_redirects"))).toEqual([]);
  });

  test("reservedRedirects: splat and placeholder rules reserve their prefix (trailing *)", () => {
    const file = join(mkdtempSync(join(tmpdir(), "seo-redir-")), "_redirects");
    writeFileSync(file, "/old/*  /new/:splat  301\n/news/:slug/  /blog/:slug/  301\n/legacy*  /  301\n/exact  /  301\n");
    expect(reservedRedirects(file)).toEqual(["/old/*", "/news/*", "/legacy*", "/exact/"]);
  });

  test("no drift → no problem", () => {
    const dir = mkContent();
    mkdirSync(join(dir, "seo"));
    writeFileSync(join(dir, "seo", "site.yml"), "aiCrawlers: allow\n");
    const out = finishSeoForBuild(readSeoForBuild(dir), { contentDir: dir, blog, manifest: {}, appDir: join(process.cwd(), "app") });
    expect(out.problems).toEqual([]);
  });

  test("no seo/ folder and no authors.yml → empty SEO data and no _seo problems", () => {
    const dir = mkContent();
    const read = readSeoForBuild(dir);
    expect(read).toMatchObject({ authors: [] });
    expect(read.error).toBeUndefined();
    const r = finishSeoForBuild(read, { contentDir: dir, blog, manifest: {} });
    expect(r.seo).toEqual(EMPTY_SEO);
    expect(r.issues).toEqual([]);
    expect(r.problems).toEqual([]);
  });

  test("blog disabled (no content dir) → empty SEO data", () => {
    const read = readSeoForBuild(null);
    expect(finishSeoForBuild(read, { contentDir: null, blog: EMPTY_BLOG, manifest: {} })).toEqual({ seo: EMPTY_SEO, issues: [], problems: [], notes: [] });
  });

  test("valid authors are handed to the blog build", () => {
    const dir = mkContent();
    writeFileSync(join(dir, "authors.yml"), "authors:\n  - slug: jane-doe\n    name: Jane Doe\n");
    expect(readSeoForBuild(dir).authors).toEqual([{ slug: "jane-doe", name: "Jane Doe" }]);
  });
});

describe("SEO never fails the build", () => {
  test("a read failure becomes one soft problem and empty SEO data", () => {
    const r = finishSeoForBuild({ parsed: null, authors: [], error: new Error("disk on fire") }, { contentDir: "/x", blog, manifest: {} });
    expect(r.seo).toEqual(EMPTY_SEO);
    expect(r.problems).toEqual([expect.objectContaining({ level: "soft", field: "SEO", detail: "disk on fire" })]);
    expect(r.notes).toEqual([{ severity: "error", message: expect.stringContaining("couldn't be processed") }]);
  });

  test("an unexpected error while building becomes one soft problem and empty SEO data", () => {
    const dir = mkdtempSync(join(tmpdir(), "seo-content-"));
    const read = { parsed: parseSeoFiles({}), authors: [] };
    const broken = { ...blog, posts: null } as unknown as BlogData;
    const r = finishSeoForBuild(read, { contentDir: dir, blog: broken, manifest: {} });
    expect(r.seo).toEqual(EMPTY_SEO);
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0]).toMatchObject({ level: "soft", field: "SEO" });
  });

  test("an unreadable seo/ folder is caught, not thrown", () => {
    const dir = mkdtempSync(join(tmpdir(), "seo-content-"));
    mkdirSync(join(dir, "seo"));
    writeFileSync(join(dir, "seo", "pages"), "a file where a folder should be");
    const read = readSeoForBuild(dir);
    expect(read.error).toBeInstanceOf(Error);
    const r = finishSeoForBuild(read, { contentDir: dir, blog, manifest: {} });
    expect(r.seo).toEqual(EMPTY_SEO);
    expect(r.problems).toEqual([expect.objectContaining({ level: "soft", field: "SEO" })]);
  });
});
