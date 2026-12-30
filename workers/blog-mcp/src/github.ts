/** Thin GitHub REST client acting as the signed-in teammate. */

export class GitHubAuthError extends Error {
  /** Tells the MCP layer to answer 401 so Claude re-authenticates. */
  readonly authFailure = true;
  constructor() {
    super("Your GitHub sign-in has expired or was removed. Reconnect the Lidr Blog connector in Claude's settings, then try again.");
  }
}

class GitHubError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** A file to write, or (`delete: true`) a file to remove, in one commit. */
export type FileChange = { path: string; content: string | Uint8Array; delete?: never } | { path: string; delete: true; content?: never };

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64Utf8(b64: string): string {
  const bin = atob(b64.replace(/\n/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/*
 * Subrequest budget. Cloudflare caps the outgoing requests one tool call may make
 * (https://developers.cloudflare.com/workers/platform/limits/, checked 2026-12-30):
 * Workers Free (this worker's plan: wrangler.toml has no paid-only settings and its
 * logs note the free tier) allows 50 fetch() subrequests per request; Workers Paid
 * allows 1,000 (Cloudflare's page now says 10,000 by default). KV reads and writes
 * count against a separate allowance for Cloudflare's own services (1,000 on Free).
 *
 * Every GitHub call is a fetch() subrequest, so reading many files goes like this:
 * one tree listing (`listTree`), then one blob request per file whose text is
 * needed and isn't already in the KV blob cache (`readBlobs`). Blobs are
 * addressed by content hash, so a cached blob never goes stale. At most
 * BLOB_FETCH_BUDGET blob requests are made per call; that leaves
 * 50 - 38 = 12 for everything else a tool does (the tree listing, a few single
 * file reads, and a commit, which costs 5 requests plus one per photo).
 */
export const FREE_PLAN_SUBREQUESTS = 50;
export const BLOB_FETCH_BUDGET = 38;
/** How many GitHub reads run at once (keeps bursts polite and under GitHub's secondary rate limits). */
export const MAX_PARALLEL_READS = 6;
const BLOB_CACHE_TTL_S = 30 * 24 * 3600;

/** A file in the repo: its path and the hash of its content. */
export type TreeFile = { path: string; sha: string };

/** Where blob texts are remembered between calls (the worker's KV namespace). */
export type BlobCache = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
};

/** Runs `fn` over `items` with at most `limit` running at once; results keep the input order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export class GitHub {
  private fetcher: typeof fetch;
  // Workers throw "Illegal invocation" if the global fetch is called as a method
  // of another object (this.fetcher(...)), so always call it through a wrapper.
  constructor(private token: string, fetcher: typeof fetch = fetch, private cache?: BlobCache) {
    this.fetcher = (input, init) => fetcher(input, init);
  }

  private async req<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.fetcher(`https://api.github.com${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "lidr-blog-mcp",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) throw new GitHubAuthError();
    if (!res.ok) throw new GitHubError(res.status, `GitHub ${method} ${path} failed (${res.status})`);
    return (await res.json()) as T;
  }

  async whoAmI(): Promise<{ id: number; login: string }> {
    const u = await this.req<{ id: number; login: string }>("GET", "/user");
    return { id: u.id, login: u.login };
  }

  async canWrite(repo: string): Promise<boolean> {
    try {
      const r = await this.req<{ permissions?: { push?: boolean } }>("GET", `/repos/${repo}`);
      return !!r.permissions?.push;
    } catch (e) {
      if (e instanceof GitHubError) return false;
      throw e;
    }
  }

  async readFile(repo: string, path: string): Promise<string | null> {
    try {
      const r = await this.req<{ content?: string }>("GET", `/repos/${repo}/contents/${path}`);
      return r.content === undefined ? null : fromBase64Utf8(r.content);
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return null;
      throw e;
    }
  }

  async listDir(repo: string, path: string): Promise<string[]> {
    try {
      const r = await this.req<{ name: string; type: string }[]>("GET", `/repos/${repo}/contents/${path}`);
      return Array.isArray(r) ? r.filter((e) => e.type === "file").map((e) => e.name) : [];
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return [];
      throw e;
    }
  }

  /** Every file on main, in one request. */
  async listTree(repo: string): Promise<TreeFile[]> {
    const r = await this.req<{ truncated?: boolean; tree: { path: string; type: string; sha: string }[] }>("GET", `/repos/${repo}/git/trees/main?recursive=1`);
    if (r.truncated) throw new Error("The blog repository has too many files for the connector to list in one go. Nothing was changed. Ask a developer to look at the Lidr Blog connector.");
    return r.tree.filter((e) => e.type === "blob").map((e) => ({ path: e.path, sha: e.sha }));
  }

  /**
   * The text of many files (path → text), all or nothing. Cached blobs cost no
   * GitHub request; the rest are fetched MAX_PARALLEL_READS at a time. If more
   * than BLOB_FETCH_BUDGET would have to be fetched, this throws a plain-English
   * error instead of running out of subrequests halfway. With a cache it first
   * fetches and remembers as many as the budget allows, so asking again
   * finishes the job; nothing is ever returned from a partial read.
   */
  async readBlobs(repo: string, files: TreeFile[]): Promise<Record<string, string>> {
    const key = (sha: string) => `blob:${repo}:${sha}`;
    const texts = new Map<string, string>();
    const shas = [...new Set(files.map((f) => f.sha))];
    if (this.cache) {
      const cache = this.cache;
      await mapLimit(shas, MAX_PARALLEL_READS, async (sha) => {
        const hit = await cache.get(key(sha));
        if (hit !== null) texts.set(sha, hit);
      });
    }
    const missing = shas.filter((sha) => !texts.has(sha));
    const tooMany = missing.length > BLOB_FETCH_BUDGET;
    if (tooMany && !this.cache) throw this.tooManyFiles(0, missing.length);
    await mapLimit(missing.slice(0, BLOB_FETCH_BUDGET), MAX_PARALLEL_READS, async (sha) => {
      const b = await this.req<{ content: string }>("GET", `/repos/${repo}/git/blobs/${sha}`);
      const text = fromBase64Utf8(b.content);
      texts.set(sha, text);
      await this.cache?.put(key(sha), text, { expirationTtl: BLOB_CACHE_TTL_S });
    });
    if (tooMany) throw this.tooManyFiles(BLOB_FETCH_BUDGET, missing.length);
    return Object.fromEntries(files.map((f) => [f.path, texts.get(f.sha)!]));
  }

  private tooManyFiles(read: number, needed: number): Error {
    return new Error(
      read
        ? `The blog has more files than the connector can read in one go (read ${read} of ${needed} new or changed files; it remembers them). Nothing was changed. Try again and it will carry on from there.`
        : `The blog has more files than the connector can read in one go (${needed} files, the limit is ${BLOB_FETCH_BUDGET}). Nothing was changed. Ask a developer to look at the Lidr Blog connector.`,
    );
  }

  /** One commit on main containing every file (writes and deletes). Retries once if main moved meanwhile. */
  async commit(repo: string, files: FileChange[], message: string): Promise<{ sha: string }> {
    for (let attempt = 1; ; attempt++) {
      let stage = "prepare";
      try {
        const ref = await this.req<{ object: { sha: string } }>("GET", `/repos/${repo}/git/ref/heads/main`);
        const base = ref.object.sha;
        const baseCommit = await this.req<{ tree: { sha: string } }>("GET", `/repos/${repo}/git/commits/${base}`);
        const tree: ({ path: string; mode: string; type: string } & ({ sha: string | null } | { content: string }))[] = [];
        for (const f of files) {
          if (f.delete) {
            // Git Trees API: a null sha removes the path from the base tree.
            tree.push({ path: f.path, mode: "100644", type: "blob", sha: null });
          } else if (typeof f.content === "string") {
            // Text goes into the tree itself, so it costs no request (and no subrequest) of its own.
            tree.push({ path: f.path, mode: "100644", type: "blob", content: f.content });
          } else {
            const blob = await this.req<{ sha: string }>("POST", `/repos/${repo}/git/blobs`, { content: toBase64(f.content), encoding: "base64" });
            tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
          }
        }
        stage = "tree";
        const newTree = await this.req<{ sha: string }>("POST", `/repos/${repo}/git/trees`, { base_tree: baseCommit.tree.sha, tree });
        stage = "commit";
        const commit = await this.req<{ sha: string }>("POST", `/repos/${repo}/git/commits`, { message, tree: newTree.sha, parents: [base] });
        stage = "update-ref";
        await this.req("PATCH", `/repos/${repo}/git/refs/heads/main`, { sha: commit.sha, force: false });
        return { sha: commit.sha };
      } catch (e) {
        const raced = e instanceof GitHubError && e.status === 422 && stage === "update-ref";
        if (raced && attempt < 2) continue;
        if (raced) throw new Error("The blog changed while saving (someone else published at the same moment). Try publishing again.");
        // GitHub refuses a tree that no longer fits main, e.g. removing a file someone else just removed.
        if (e instanceof GitHubError && e.status === 422 && stage === "tree") throw new Error("Someone changed the blog at the same time. Please try again.");
        if (e instanceof GitHubError && (e.status === 403 || e.status === 404)) {
          throw new Error("GitHub refused the save: your account doesn't have permission to publish to the blog. Ask the site owner to invite you to lidr-blog.");
        }
        throw e;
      }
    }
  }
}
