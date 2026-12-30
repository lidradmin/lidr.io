import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Metadata } from "next";
import { PAGE_METADATA } from "./defaults";
import { applyPageSeo } from "./page-seo";
import type { PageKey } from "./rules";
import type { SeoData } from "./types";

// Cached for the life of the process: after content changes, restart `next dev` (re-runs predev).
let cache: SeoData | null = null;

/** Reads the output of `npm run blog:prepare`. Fails loudly if prepare didn't run. */
export function getSeoData(): SeoData {
  if (cache) return cache;
  try {
    cache = JSON.parse(readFileSync(join(process.cwd(), ".blog/seo.json"), "utf8")) as SeoData;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") throw new Error(".blog/seo.json is missing. Run `npm run build` (not `next build`) so `npm run blog:prepare` runs first.");
    throw new Error("Failed to read or parse .blog/seo.json", { cause: err });
  }
  return cache;
}

/** Metadata for a static page: its defaults plus valid overrides. */
export function pageMetadata(key: Exclude<PageKey, "blog" | "download">): Metadata {
  return applyPageSeo(key, PAGE_METADATA[key], getSeoData());
}
