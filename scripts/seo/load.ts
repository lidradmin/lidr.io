// scripts/seo/load.ts
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

/** SEO files from a content checkout, as repo-relative path → text. A file that can't be read is skipped and listed in `unreadable`. */
export function readSeoFiles(contentDir: string): { files: Record<string, string>; unreadable: string[] } {
  const files: Record<string, string> = {};
  const unreadable: string[] = [];
  const read = (rel: string) => {
    try {
      files[rel] = readFileSync(join(contentDir, rel), "utf8");
    } catch {
      unreadable.push(rel);
    }
  };
  for (const rel of ["seo/site.yml", "authors.yml"]) if (existsSync(join(contentDir, rel))) read(rel);
  for (const dir of ["seo/pages", "seo/redirects"]) {
    const abs = join(contentDir, dir);
    if (!existsSync(abs)) continue;
    for (const f of readdirSync(abs).sort()) if (/\.ya?ml$/.test(f)) read(`${dir}/${f}`);
  }
  return { files, unreadable };
}

/** The content checkout's HEAD commit, or null when contentDir isn't itself the root of a git checkout. */
export function contentCommit(contentDir: string): string | null {
  try {
    const git = (...args: string[]) => execFileSync("git", ["-C", contentDir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (realpathSync(git("rev-parse", "--show-toplevel")) !== realpathSync(contentDir)) return null;
    return git("rev-parse", "HEAD") || null;
  } catch {
    return null;
  }
}
