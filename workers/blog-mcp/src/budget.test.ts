import { describe, expect, test } from "vitest";
import { BLOB_FETCH_BUDGET, FREE_PLAN_SUBREQUESTS, GitHub } from "./github";
import { MemoryKV } from "./testing";
import { createTools } from "./tools";

const REPO = "lidradmin/lidr-blog";
const b64 = (t: string) => btoa(String.fromCharCode(...new TextEncoder().encode(t)));
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

/** A blog repo of the given size behind a fake GitHub REST API that counts requests. */
function blog(posts: number, pages: number, redirects: number) {
  const files = new Map<string, string>([
    ["tags.yml", "tags:\n  - slug: site-photos\n    name: Site photos\n"],
    ["authors.yml", "authors:\n  - slug: eoin\n    name: Eoin Smith\n"],
    ["seo/site.yml", "aiCrawlers: allow\n"],
  ]);
  for (let i = 0; i < posts; i++) files.set(`posts/post-${i}.md`, `---\ntitle: Post number ${i}\n---\nBody\n`);
  for (let i = 0; i < pages; i++) files.set(`seo/pages/page-${i}.yml`, `title: Page ${i} title for testing\n`);
  for (let i = 0; i < redirects; i++) files.set(`seo/redirects/old-${i}.yml`, `from: /old-${i}/\nto: /features/\n`);
  files.set("images/post-0/cover.jpg", "jpeg");
  let requests = 0;
  const fetcher = async (input: RequestInfo | URL) => {
    requests++;
    const path = decodeURIComponent(new URL(String(input)).pathname);
    const prefix = `/repos/${REPO}/`;
    if (path === `${prefix}git/trees/main`) return ok({ truncated: false, tree: [...files.keys()].map((p) => ({ path: p, type: "blob", sha: `sha-${p}` })) });
    if (path.startsWith(`${prefix}git/blobs/sha-`)) return ok({ content: b64(files.get(path.slice(`${prefix}git/blobs/sha-`.length))!), encoding: "base64" });
    if (path.startsWith(`${prefix}contents/`)) {
      const p = path.slice(`${prefix}contents/`.length);
      if (files.has(p)) return ok({ type: "file", content: b64(files.get(p)!), encoding: "base64" });
      const dir = [...files.keys()].filter((k) => k.startsWith(`${p}/`) && !k.slice(p.length + 1).includes("/"));
      if (dir.length) return ok(dir.map((k) => ({ name: k.slice(p.length + 1), type: "file" })));
    }
    return new Response("not found", { status: 404 });
  };
  const kv = new MemoryKV();
  const gh = new GitHub("tok", fetcher as unknown as typeof fetch, kv);
  const tools = createTools({ gh, kv, user: { id: 7, login: "eoin" }, repo: REPO, site: "https://lidr.io", publicUrl: "https://mcp.lidr.io", signingKey: "k".repeat(48) });
  const count = async (name: string) => {
    const before = requests;
    const r = await tools.call(name, {}).catch((e: Error) => ({ isError: true, text: e.message }));
    return { requests: requests - before, r };
  };
  return { count };
}

describe("GitHub requests per call (Workers Free allows 50)", () => {
  test("get_seo with 9 posts, 13 page files and 20 redirects", async () => {
    const { count } = blog(9, 13, 20);
    // 45 files to read the first time: more than one call may fetch, so the first call
    // fetches and remembers BLOB_FETCH_BUDGET of them and asks to be run again.
    const first = await count("get_seo");
    expect(first.r.isError).toBe(true);
    expect(first.r.text).toMatch(/Nothing was changed\. Try again/);
    expect(first.requests).toBe(1 + BLOB_FETCH_BUDGET);
    const second = await count("get_seo");
    expect(second.r.isError).toBeFalsy();
    expect(second.requests).toBe(1 + (45 - BLOB_FETCH_BUDGET) + 1); // tree + the rest + tags.yml
    // From then on only the tree listing and tags.yml: unchanged files come from the cache.
    expect((await count("get_seo")).requests).toBe(2);
    expect((await count("seo_check")).requests).toBe(1);
  });

  test("a small blog loads in one call, well inside the limit", async () => {
    const { count } = blog(9, 5, 10);
    const first = await count("get_seo");
    expect(first.r.isError).toBeFalsy();
    expect(first.requests).toBe(1 + 27 + 1);
    expect(first.requests).toBeLessThan(FREE_PLAN_SUBREQUESTS);
  });

  test("get_blog_context with 9 posts", async () => {
    const { count } = blog(9, 13, 20);
    expect((await count("get_blog_context")).requests).toBe(1 + 9 + 2); // tree + posts + tags.yml + authors.yml
    expect((await count("get_blog_context")).requests).toBe(3);
  });
});
