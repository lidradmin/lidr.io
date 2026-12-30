import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PLACEHOLDER } from "../../lib/blog/data";
import type { BlogData } from "../../lib/blog/types";
import { EMPTY_SEO, type SeoData } from "../../lib/seo/types";

const MARKER = "# blog (generated)";

function removePlaceholders(dir: string) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.name === PLACEHOLDER || entry.name.startsWith(`${PLACEHOLDER}.`)) rmSync(path, { recursive: true, force: true });
    else if (entry.isDirectory()) removePlaceholders(path);
  }
}

export function finalizeOut(outDir: string, data: BlogData, seo: SeoData = EMPTY_SEO, meta: { siteCommit?: string | null; now?: string } = {}) {
  const blogDir = join(outDir, "blog");
  if (existsSync(blogDir)) {
    removePlaceholders(blogDir);
    // Pagination/tag index dirs that only held placeholders are now empty; drop them.
    for (const d of ["page", "tag"]) {
      const dir = join(blogDir, d);
      if (existsSync(dir) && readdirSync(dir).length === 0) rmdirSync(dir);
    }
  }
  const allRedirects = [...data.redirects, ...seo.redirects];
  if (allRedirects.length) {
    const lines = allRedirects.flatMap(({ from, to }) => [`${from}  ${to}  301`, `${from.replace(/\/$/, "")}  ${to}  301`]);
    const file = join(outDir, "_redirects");
    let existing = existsSync(file) ? readFileSync(file, "utf8") : "";
    const at = existing.indexOf(MARKER);
    if (at !== -1) existing = existing.slice(0, at).replace(/\n+$/, "\n");
    writeFileSync(file, `${existing}\n${MARKER}\n${lines.join("\n")}\n`);
  }
  // Read by the SEO report page to tell editors whether the live site has their latest changes.
  writeFileSync(
    join(outDir, "build.json"),
    JSON.stringify({ contentCommit: seo.contentCommit, siteCommit: meta.siteCommit ?? null, builtAt: meta.now ?? new Date().toISOString() })
  );
}

/** Cloudflare's commit, or the local git HEAD when it is unset or empty. */
export function siteCommit(env: Record<string, string | undefined> = process.env, head: () => string | null = gitHead): string | null {
  return env.CF_PAGES_COMMIT_SHA || head();
}

function gitHead(): string | null {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: process.cwd(), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    return null;
  }
}

// CLI: `tsx scripts/blog/finalize.ts` (npm postbuild)
if (process.argv[1]?.endsWith("finalize.ts")) {
  const dataFile = join(process.cwd(), ".blog/data.json");
  const outDir = join(process.cwd(), "out");
  if (!existsSync(dataFile) || !existsSync(outDir)) {
    console.error("blog: .blog/data.json or out/ is missing. Run `npm run build` (not `next build`) so prebuild and postbuild both run.");
    process.exit(1);
  }
  const data = JSON.parse(readFileSync(dataFile, "utf8")) as BlogData;
  const seoFile = join(process.cwd(), ".blog/seo.json");
  const seo = existsSync(seoFile) ? (JSON.parse(readFileSync(seoFile, "utf8")) as SeoData) : EMPTY_SEO;
  finalizeOut(outDir, data, seo, { siteCommit: siteCommit() });
  console.log(`blog: finalized out/ (${data.redirects.length} redirect(s), ${seo.redirects.length} SEO redirect(s))`);
}
