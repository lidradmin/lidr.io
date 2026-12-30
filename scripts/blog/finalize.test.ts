import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { EMPTY_SEO } from "../../lib/seo/types";
import { finalizeOut, siteCommit } from "./finalize";

test("removes __empty placeholders and appends redirects", () => {
  const out = mkdtempSync(join(tmpdir(), "out-"));
  mkdirSync(join(out, "blog/__empty"), { recursive: true });
  mkdirSync(join(out, "blog/page/__empty"), { recursive: true });
  mkdirSync(join(out, "blog/real"), { recursive: true });
  writeFileSync(join(out, "blog/__empty.txt"), "x");
  writeFileSync(join(out, "_redirects"), "/sign-up   /  301\n");

  finalizeOut(out, { enabled: true, posts: [], tags: [], retired: [], redirects: [{ from: "/blog/old/", to: "/blog/new/" }] });

  expect(existsSync(join(out, "blog/__empty"))).toBe(false);
  expect(existsSync(join(out, "blog/page/__empty"))).toBe(false);
  expect(existsSync(join(out, "blog/__empty.txt"))).toBe(false);
  expect(existsSync(join(out, "blog/real"))).toBe(true);
  const redirects = readFileSync(join(out, "_redirects"), "utf8");
  expect(redirects).toBe("/sign-up   /  301\n\n# blog (generated)\n/blog/old/  /blog/new/  301\n/blog/old  /blog/new/  301\n");
});

const empty = { enabled: true, posts: [], tags: [], retired: [], redirects: [{ from: "/blog/old/", to: "/blog/new/" }] };

test("is idempotent: the generated block appears once", () => {
  const out = mkdtempSync(join(tmpdir(), "out-"));
  writeFileSync(join(out, "_redirects"), "/sign-up   /  301\n");
  finalizeOut(out, empty);
  finalizeOut(out, empty);
  const r = readFileSync(join(out, "_redirects"), "utf8");
  expect(r.split("# blog (generated)").length).toBe(2);
  expect(r).toBe("/sign-up   /  301\n\n# blog (generated)\n/blog/old/  /blog/new/  301\n/blog/old  /blog/new/  301\n");
});

test("only exact placeholders are removed", () => {
  const out = mkdtempSync(join(tmpdir(), "out-"));
  mkdirSync(join(out, "blog/__empty-foo"), { recursive: true });
  mkdirSync(join(out, "blog/__empty"), { recursive: true });
  finalizeOut(out, { ...empty, redirects: [] });
  expect(existsSync(join(out, "blog/__empty-foo"))).toBe(true);
  expect(existsSync(join(out, "blog/__empty"))).toBe(false);
});

test("creates _redirects when missing", () => {
  const out = mkdtempSync(join(tmpdir(), "out-"));
  finalizeOut(out, empty);
  expect(readFileSync(join(out, "_redirects"), "utf8")).toContain("/blog/old/  /blog/new/  301");
});

test("no redirects leaves _redirects untouched; no out/blog does not throw", () => {
  const out = mkdtempSync(join(tmpdir(), "out-"));
  writeFileSync(join(out, "_redirects"), "/a  /b  301");
  finalizeOut(out, { ...empty, redirects: [] });
  expect(readFileSync(join(out, "_redirects"), "utf8")).toBe("/a  /b  301");
});

test("removes blog/page and blog/tag when emptied, keeps them when not", () => {
  const out = mkdtempSync(join(tmpdir(), "out-"));
  mkdirSync(join(out, "blog/page/__empty"), { recursive: true });
  mkdirSync(join(out, "blog/tag/__empty"), { recursive: true });
  finalizeOut(out, { enabled: true, posts: [], tags: [], retired: [], redirects: [] });
  expect(existsSync(join(out, "blog/page"))).toBe(false);
  expect(existsSync(join(out, "blog/tag"))).toBe(false);

  const out2 = mkdtempSync(join(tmpdir(), "out-"));
  mkdirSync(join(out2, "blog/page/2"), { recursive: true });
  mkdirSync(join(out2, "blog/page/__empty"), { recursive: true });
  mkdirSync(join(out2, "blog/tag/__empty"), { recursive: true });
  finalizeOut(out2, { enabled: true, posts: [], tags: [], retired: [], redirects: [] });
  expect(existsSync(join(out2, "blog/page/2"))).toBe(true);
  expect(existsSync(join(out2, "blog/tag"))).toBe(false);
});

test("SEO redirects are written after blog redirects, with and without the trailing slash", () => {
  const out = mkdtempSync(join(tmpdir(), "out-"));
  finalizeOut(out, { ...empty, redirects: [{ from: "/blog/a/", to: "/blog/b/" }] }, { ...EMPTY_SEO, redirects: [{ from: "/old-features/", to: "/features/" }] });
  const text = readFileSync(join(out, "_redirects"), "utf8");
  expect(text).toContain("/blog/a/  /blog/b/  301\n/blog/a  /blog/b/  301\n/old-features/  /features/  301\n/old-features  /features/  301");
});

test("SEO redirects alone still create the generated block, idempotently", () => {
  const out = mkdtempSync(join(tmpdir(), "out-"));
  const seo = { ...EMPTY_SEO, redirects: [{ from: "/x/", to: "/y/" }] };
  finalizeOut(out, { ...empty, redirects: [] }, seo);
  finalizeOut(out, { ...empty, redirects: [] }, seo);
  const r = readFileSync(join(out, "_redirects"), "utf8");
  expect(r.split("# blog (generated)").length).toBe(2);
  expect(r.trim()).toBe("# blog (generated)\n/x/  /y/  301\n/x  /y/  301");
});

test("build.json records the content and site commits", () => {
  const out = mkdtempSync(join(tmpdir(), "out-"));
  finalizeOut(out, { ...empty, redirects: [] }, { ...EMPTY_SEO, contentCommit: "abc" }, { siteCommit: "def", now: "2026-12-30T12:00:00.000Z" });
  expect(JSON.parse(readFileSync(join(out, "build.json"), "utf8"))).toEqual({ contentCommit: "abc", siteCommit: "def", builtAt: "2026-12-30T12:00:00.000Z" });
});

test("build.json uses null when commits are unknown", () => {
  const out = mkdtempSync(join(tmpdir(), "out-"));
  finalizeOut(out, { ...empty, redirects: [] });
  const j = JSON.parse(readFileSync(join(out, "build.json"), "utf8"));
  expect(j.contentCommit).toBeNull();
  expect(j.siteCommit).toBeNull();
  expect(typeof j.builtAt).toBe("string");
});

test("siteCommit uses the Cloudflare value, and falls back when it is empty or unset", () => {
  expect(siteCommit({ CF_PAGES_COMMIT_SHA: "abc123" }, () => "git")).toBe("abc123");
  expect(siteCommit({ CF_PAGES_COMMIT_SHA: "" }, () => "git")).toBe("git");
  expect(siteCommit({}, () => "git")).toBe("git");
});
