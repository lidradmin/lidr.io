import { describe, expect, test, vi } from "vitest";
import { MemoryKV } from "./testing";
import { BLOB_FETCH_BUDGET, GitHub, GitHubAuthError, mapLimit, MAX_PARALLEL_READS } from "./github";

const REPO = "lidradmin/lidr-blog";
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose JSON fixtures
type Call = { method: string; path: string; body: any; auth: string | null };

/** Fake GitHub: routes by "METHOD path", records every call. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose JSON fixtures
function fake(routes: Record<string, (body: any, n: number) => Response>) {
  const calls: Call[] = [];
  const counts: Record<string, number> = {};
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const key = `${method} ${url.pathname}`;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const headers = new Headers(init?.headers);
    calls.push({ method, path: url.pathname, body, auth: headers.get("Authorization") });
    counts[key] = (counts[key] ?? 0) + 1;
    const h = routes[key];
    return h ? h(body, counts[key]) : new Response("not found", { status: 404 });
  });
  return { gh: new GitHub("tok", fetcher as unknown as typeof fetch), calls };
}

describe("GitHub", () => {
  test("whoAmI and canWrite send the user's token", async () => {
    const { gh, calls } = fake({
      "GET /user": () => ok({ id: 7, login: "eoin" }),
      [`GET /repos/${REPO}`]: () => ok({ permissions: { push: true } }),
    });
    expect(await gh.whoAmI()).toEqual({ id: 7, login: "eoin" });
    expect(await gh.canWrite(REPO)).toBe(true);
    expect(calls.every((c) => c.auth === "Bearer tok")).toBe(true);
  });

  test("canWrite is false without push permission or on 404", async () => {
    expect(await fake({ [`GET /repos/${REPO}`]: () => ok({ permissions: { push: false } }) }).gh.canWrite(REPO)).toBe(false);
    expect(await fake({}).gh.canWrite(REPO)).toBe(false);
  });

  test("401 becomes GitHubAuthError", async () => {
    await expect(fake({ "GET /user": () => new Response("", { status: 401 }) }).gh.whoAmI()).rejects.toBeInstanceOf(GitHubAuthError);
  });

  test("readFile decodes UTF-8 and returns null for missing files", async () => {
    const content = btoa(String.fromCharCode(...new TextEncoder().encode("Café ✓")));
    const { gh } = fake({ [`GET /repos/${REPO}/contents/tags.yml`]: () => ok({ type: "file", content, encoding: "base64" }) });
    expect(await gh.readFile(REPO, "tags.yml")).toBe("Café ✓");
    expect(await gh.readFile(REPO, "nope.yml")).toBeNull();
  });

  test("listDir returns file names, [] when missing", async () => {
    const { gh } = fake({ [`GET /repos/${REPO}/contents/posts`]: () => ok([{ name: "a.md", type: "file" }, { name: "x", type: "dir" }]) });
    expect(await gh.listDir(REPO, "posts")).toEqual(["a.md"]);
    expect(await gh.listDir(REPO, "images/none")).toEqual([]);
  });

  const commitRoutes = (refUpdate: (n: number) => Response) => ({
    [`GET /repos/${REPO}/git/ref/heads/main`]: () => ok({ object: { sha: "base" } }),
    [`GET /repos/${REPO}/git/commits/base`]: () => ok({ tree: { sha: "basetree" } }),
    [`POST /repos/${REPO}/git/blobs`]: (_b: unknown, n: number) => ok({ sha: `blob${n}` }, 201),
    [`POST /repos/${REPO}/git/trees`]: () => ok({ sha: "newtree" }, 201),
    [`POST /repos/${REPO}/git/commits`]: () => ok({ sha: "newcommit" }, 201),
    [`PATCH /repos/${REPO}/git/refs/heads/main`]: (_b: unknown, n: number) => refUpdate(n),
  });

  test("commit writes all files in one commit on main", async () => {
    const { gh, calls } = fake(commitRoutes(() => ok({ object: { sha: "newcommit" } })));
    const res = await gh.commit(REPO, [
      { path: "posts/a.md", content: "hello ✓" },
      { path: "images/a/p.jpg", content: new Uint8Array([0xff, 0xd8, 0xff]) },
    ], 'Publish blog post "a"');
    expect(res).toEqual({ sha: "newcommit" });
    // Text goes straight into the tree (no extra request per file); only binary files need a blob first.
    const blobs = calls.filter((c) => c.path.endsWith("/git/blobs")).map((c) => c.body);
    expect(blobs).toEqual([{ content: "/9j/", encoding: "base64" }]);
    const tree = calls.find((c) => c.path.endsWith("/git/trees"))!.body;
    expect(tree).toEqual({
      base_tree: "basetree",
      tree: [
        { path: "posts/a.md", mode: "100644", type: "blob", content: "hello ✓" },
        { path: "images/a/p.jpg", mode: "100644", type: "blob", sha: "blob1" },
      ],
    });
    expect(calls.find((c) => c.path.endsWith("/git/commits") && c.method === "POST")!.body).toEqual({ message: 'Publish blog post "a"', tree: "newtree", parents: ["base"] });
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ sha: "newcommit", force: false });
  });

  test("commit can delete files alongside writes", async () => {
    const { gh, calls } = fake(commitRoutes(() => ok({ object: { sha: "newcommit" } })));
    await gh.commit(REPO, [
      { path: "seo/redirects/old.yml", delete: true },
      { path: "seo/redirects/new.yml", content: "from: /a/\nto: /b/\n" },
    ], "Move redirect");
    expect(calls.filter((c) => c.path.endsWith("/git/blobs"))).toEqual([]);
    expect(calls.find((c) => c.path.endsWith("/git/trees"))!.body).toEqual({
      base_tree: "basetree",
      tree: [
        { path: "seo/redirects/old.yml", mode: "100644", type: "blob", sha: null },
        { path: "seo/redirects/new.yml", mode: "100644", type: "blob", content: "from: /a/\nto: /b/\n" },
      ],
    });
  });

  test("commit retries once when main moved underneath it", async () => {
    const { gh, calls } = fake(commitRoutes((n) => (n === 1 ? new Response("not fast forward", { status: 422 }) : ok({}))));
    await gh.commit(REPO, [{ path: "posts/a.md", content: "x" }], "m");
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(2);
  });

  test("commit gives up after the retry", async () => {
    const { gh } = fake(commitRoutes(() => new Response("not fast forward", { status: 422 })));
    await expect(gh.commit(REPO, [{ path: "posts/a.md", content: "x" }], "m")).rejects.toThrow(/changed while saving/);
  });

  test("a 422 building the tree (e.g. deleting a file someone just removed) is explained, not retried", async () => {
    const routes = commitRoutes(() => ok({}));
    routes[`POST /repos/${REPO}/git/trees`] = () => new Response("tree.sha does not exist", { status: 422 });
    const { gh, calls } = fake(routes);
    await expect(gh.commit(REPO, [{ path: "seo/redirects/gone.yml", delete: true }], "m")).rejects.toThrow("Someone changed the blog at the same time. Please try again.");
    expect(calls.filter((c) => c.path.endsWith("/git/trees"))).toHaveLength(1);
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
  });

  test("a 422 at another early step is not mistaken for a race", async () => {
    const routes = commitRoutes(() => ok({}));
    routes[`POST /repos/${REPO}/git/blobs`] = () => new Response("bad blob", { status: 422 });
    const { gh, calls } = fake(routes);
    await expect(gh.commit(REPO, [{ path: "images/a/p.jpg", content: new Uint8Array([1]) }], "m")).rejects.toThrow(/failed \(422\)/);
    expect(calls.filter((c) => c.path.endsWith("/git/blobs"))).toHaveLength(1);
  });

  test("403 (no access) explains itself", async () => {
    const { gh } = fake({ [`GET /repos/${REPO}/git/ref/heads/main`]: () => new Response("forbidden", { status: 403 }) });
    await expect(gh.commit(REPO, [{ path: "posts/a.md", content: "x" }], "m")).rejects.toThrow(/permission/);
  });

  test("listTree lists every file on main in one request", async () => {
    const { gh, calls } = fake({
      [`GET /repos/${REPO}/git/trees/main`]: () =>
        ok({ truncated: false, tree: [{ path: "posts", type: "tree", sha: "t1" }, { path: "posts/a.md", type: "blob", sha: "b1" }, { path: "tags.yml", type: "blob", sha: "b2" }] }),
    });
    expect(await gh.listTree(REPO)).toEqual([{ path: "posts/a.md", sha: "b1" }, { path: "tags.yml", sha: "b2" }]);
    expect(calls).toHaveLength(1);
    expect(calls[0].path).toBe(`/repos/${REPO}/git/trees/main`);
  });

  test("listTree refuses a listing GitHub cut short", async () => {
    const { gh } = fake({ [`GET /repos/${REPO}/git/trees/main`]: () => ok({ truncated: true, tree: [] }) });
    await expect(gh.listTree(REPO)).rejects.toThrow(/too many files/);
  });
});

describe("reading many files", () => {
  const b64 = (t: string) => btoa(String.fromCharCode(...new TextEncoder().encode(t)));
  /** A GitHub whose blob reads take a moment, so overlapping reads can be counted. */
  function blobServer(n: number, cache?: MemoryKV) {
    let inFlight = 0;
    let peak = 0;
    const blobFetches: string[] = [];
    const fetcher = async (input: RequestInfo | URL) => {
      const sha = new URL(String(input)).pathname.split("/").pop()!;
      blobFetches.push(sha);
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 2));
      inFlight--;
      return ok({ content: b64(`text of ${sha} ✓`), encoding: "base64" });
    };
    const files = Array.from({ length: n }, (_, i) => ({ path: `seo/redirects/r${i}.yml`, sha: `s${i}` }));
    return { gh: new GitHub("tok", fetcher as unknown as typeof fetch, cache), files, blobFetches, peak: () => peak };
  }

  test("reads blobs in parallel, never more than the cap at once", async () => {
    const { gh, files, blobFetches, peak } = blobServer(20);
    const out = await gh.readBlobs(REPO, files);
    expect(Object.keys(out)).toHaveLength(20);
    expect(out["seo/redirects/r3.yml"]).toBe("text of s3 ✓");
    expect(blobFetches).toHaveLength(20);
    expect(peak()).toBe(MAX_PARALLEL_READS);
  });

  test("mapLimit keeps order and respects the cap", async () => {
    let inFlight = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (x) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      return x * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(peak).toBe(3);
  });

  test("without a cache, too many files is refused before reading any", async () => {
    const { gh, files, blobFetches } = blobServer(BLOB_FETCH_BUDGET + 1);
    await expect(gh.readBlobs(REPO, files)).rejects.toThrow(/more files than the connector can read in one go/);
    expect(blobFetches).toHaveLength(0);
  });

  test("with a cache, a big first read fills the cache up to the budget, then the next try finishes", async () => {
    const kv = new MemoryKV();
    const { gh, files, blobFetches } = blobServer(BLOB_FETCH_BUDGET + 5, kv);
    await expect(gh.readBlobs(REPO, files)).rejects.toThrow(/Nothing was changed\. Try again/);
    expect(blobFetches).toHaveLength(BLOB_FETCH_BUDGET);
    const out = await gh.readBlobs(REPO, files);
    expect(Object.keys(out)).toHaveLength(BLOB_FETCH_BUDGET + 5);
    expect(blobFetches).toHaveLength(BLOB_FETCH_BUDGET + 5);
    // Fully cached: no GitHub request at all.
    await gh.readBlobs(REPO, files);
    expect(blobFetches).toHaveLength(BLOB_FETCH_BUDGET + 5);
  });

  test("files with the same content are fetched once", async () => {
    const { gh, blobFetches } = blobServer(0);
    const out = await gh.readBlobs(REPO, [{ path: "a.yml", sha: "same" }, { path: "b.yml", sha: "same" }]);
    expect(out).toEqual({ "a.yml": "text of same ✓", "b.yml": "text of same ✓" });
    expect(blobFetches).toEqual(["same"]);
  });
});
