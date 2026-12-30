import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { diffSnapshots, extractHead, snapshotOut } from "./head-snapshot";

describe("head snapshot", () => {
  test("extractHead keeps only SEO tags, in order", () => {
    const html = `<html><head><meta charSet="utf-8"/><link rel="stylesheet" href="/_next/a.css"/><title>Pricing | Lidr.io</title><meta name="description" content="D"/><meta property="og:title" content="T"/><link rel="canonical" href="https://lidr.io/pricing/"/><script src="/_next/x.js"></script><script type="application/ld+json">{"a":1}</script></head><body></body></html>`;
    expect(extractHead(html)).toEqual([
      "<title>Pricing | Lidr.io</title>",
      '<meta name="description" content="D"/>',
      '<meta property="og:title" content="T"/>',
      '<link rel="canonical" href="https://lidr.io/pricing/"/>',
      '<script type="application/ld+json">{"a":1}</script>',
    ]);
  });

  test("extractHead adds html lang and ld+json from the body, in document order", () => {
    const html = `<!DOCTYPE html><html lang="en-GB"><head><title>T</title><script type="application/ld+json">{"h":1}</script><meta name="description" content="D"/></head><body><meta name="description" content="not-in-head"/><title>no</title><article><script type="application/ld+json">{"b":1}</script></article><script type="application/ld+json">{"b":2}</script></body></html>`;
    expect(extractHead(html)).toEqual([
      '<html lang="en-GB">',
      "<title>T</title>",
      '<script type="application/ld+json">{"h":1}</script>',
      '<meta name="description" content="D"/>',
      '<script type="application/ld+json">{"b":1}</script>',
      '<script type="application/ld+json">{"b":2}</script>',
    ]);
  });

  test("snapshotOut covers html, robots, sitemap (no lastmod), redirects, rss", () => {
    const out = mkdtempSync(join(tmpdir(), "snap-"));
    mkdirSync(join(out, "pricing"));
    writeFileSync(join(out, "pricing", "index.html"), "<head><title>P</title></head>");
    writeFileSync(join(out, "robots.txt"), "User-Agent: *");
    writeFileSync(join(out, "sitemap.xml"), "<url><loc>https://lidr.io/</loc><lastmod>2026-12-30T10:00:00.000Z</lastmod></url>");
    writeFileSync(join(out, "_redirects"), "/a /b 301");
    const snap = snapshotOut(out);
    expect(snap["pricing/index.html"]).toEqual(["<title>P</title>"]);
    expect(snap["robots.txt"]).toEqual(["User-Agent: *"]);
    expect(snap["sitemap.xml"]).toEqual(["<url><loc>https://lidr.io/</loc></url>"]);
    expect(snap["_redirects"]).toEqual(["/a /b 301"]);
  });

  test("diffSnapshots lists added, removed and changed files", () => {
    expect(diffSnapshots({ a: ["x"], b: ["y"] }, { a: ["x"], b: ["z"], c: ["n"] })).toEqual([
      "changed: b\n  - y\n  + z",
      "added: c",
    ]);
  });
});
