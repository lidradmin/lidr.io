import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Safety net for SEO changes: the SEO-relevant parts of a built site, so a
 * refactor can prove it changed nothing. Usage:
 *   tsx scripts/seo/head-snapshot.ts write <out> <file.json>
 *   tsx scripts/seo/head-snapshot.ts compare <out> <file.json>
 */
export type Snapshot = Record<string, string[]>;

const SEO_TAG = /<title>[\s\S]*?<\/title>|<meta\s+(?:name|property)="[^"]*"[^>]*\/?>|<link\s+rel="(?:canonical|alternate)"[^>]*\/?>|<script type="application\/ld\+json">[\s\S]*?<\/script>/g;
const LD_JSON = /<script type="application\/ld\+json">[\s\S]*?<\/script>/g;

/**
 * `<html lang>`, then the SEO tags in <head> (in order), then any JSON-LD
 * rendered in <body> (blog posts put their BlogPosting there), in order.
 */
export function extractHead(html: string): string[] {
  const lang = /<html\b[^>]*\slang="([^"]*)"/.exec(html)?.[1];
  const headMatch = /<head>([\s\S]*?)<\/head>/.exec(html);
  const head = headMatch?.[1] ?? "";
  const rest = headMatch ? html.slice(headMatch.index + headMatch[0].length) : html;
  return [
    ...(lang !== undefined ? [`<html lang="${lang}">`] : []),
    ...(head.match(SEO_TAG) ?? []),
    ...(rest.match(LD_JSON) ?? []),
  ];
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "_next" && e.name !== "images") walk(p, out);
    } else if (e.name.endsWith(".html")) out.push(p);
  }
  return out;
}

const lines = (s: string) => s.split("\n").map((l) => l.trimEnd()).filter(Boolean);

export function snapshotOut(outDir: string): Snapshot {
  const snap: Snapshot = {};
  for (const f of walk(outDir).sort()) snap[relative(outDir, f)] = extractHead(readFileSync(f, "utf8"));
  const text = (name: string, fix: (s: string) => string = (s) => s) => {
    const p = join(outDir, name);
    if (existsSync(p)) snap[name] = lines(fix(readFileSync(p, "utf8")));
  };
  text("robots.txt");
  text("sitemap.xml", (s) => s.replace(/<lastmod>[^<]*<\/lastmod>/g, ""));
  text("_redirects");
  text("blog/rss.xml");
  return snap;
}

export function diffSnapshots(before: Snapshot, after: Snapshot): string[] {
  const out: string[] = [];
  for (const k of Object.keys(before).sort()) {
    if (!(k in after)) out.push(`removed: ${k}`);
    else if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) {
      const gone = before[k].filter((l) => !after[k].includes(l)).map((l) => `  - ${l}`);
      const added = after[k].filter((l) => !before[k].includes(l)).map((l) => `  + ${l}`);
      out.push([`changed: ${k}`, ...gone, ...added].join("\n"));
    }
  }
  for (const k of Object.keys(after).sort()) if (!(k in before)) out.push(`added: ${k}`);
  return out;
}

if (process.argv[1]?.endsWith("head-snapshot.ts")) {
  const [mode, outDir, file] = process.argv.slice(2);
  if (!mode || !outDir || !file) throw new Error("usage: head-snapshot.ts write|compare <out> <file.json>");
  const snap = snapshotOut(outDir);
  if (mode === "write") {
    writeFileSync(file, JSON.stringify(snap, null, 2));
    console.log(`seo: wrote ${Object.keys(snap).length} entries to ${file}`);
  } else {
    const diff = diffSnapshots(JSON.parse(readFileSync(file, "utf8")) as Snapshot, snap);
    for (const d of diff) console.log(d);
    console.log(diff.length ? `seo: ${diff.length} difference(s)` : "seo: no differences");
    process.exitCode = diff.length ? 1 : 0;
  }
}
