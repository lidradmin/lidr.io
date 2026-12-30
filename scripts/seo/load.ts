// scripts/seo/load.ts
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** SEO files from a content checkout, as repo-relative path → text. */
export function readSeoFiles(contentDir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rel of ["seo/site.yml", "authors.yml"]) {
    const p = join(contentDir, rel);
    if (existsSync(p)) out[rel] = readFileSync(p, "utf8");
  }
  for (const dir of ["seo/pages", "seo/redirects"]) {
    const abs = join(contentDir, dir);
    if (!existsSync(abs)) continue;
    for (const f of readdirSync(abs).sort()) if (/\.ya?ml$/.test(f)) out[`${dir}/${f}`] = readFileSync(join(abs, f), "utf8");
  }
  return out;
}

/** The content checkout's HEAD commit, or null when it isn't a git checkout. */
export function contentCommit(contentDir: string): string | null {
  try {
    return execFileSync("git", ["-C", contentDir, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    return null;
  }
}
