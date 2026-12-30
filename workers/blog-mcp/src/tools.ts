import { isMap, isNode, isScalar, isSeq, parse as parseYaml, parseDocument, stringify, type Document, type YAMLMap } from "yaml";
import { RULES } from "../../../lib/blog/rules";
import type { Problem } from "../../../lib/blog/types";
import { parsePostFile, parseTags } from "../../../lib/blog/validate";
import { parseSeoFiles } from "../../../lib/seo/parse";
import { AI_BOTS, PAGE_KEYS, PAGE_LABELS, PAGE_PATHS, PROFILE_HOSTS, type PageKey } from "../../../lib/seo/rules";
import type { SeoIssue } from "../../../lib/seo/types";
import { normaliseFrom, normaliseTarget } from "../../../lib/seo/validate";
import {
  buildPostFile,
  checkDraft,
  imagePublicPath,
  imageRepoPath,
  isValidSlug,
  postRepoPath,
  safeFileName,
  slugify,
  today,
  type Draft,
} from "./content";
import type { FileChange } from "./github";
import type { ToolDef, ToolResult, Tools } from "./mcp";
import { applyChange, loadSeo, newIssues, type LoadedSeo } from "./seo";
import { MAX_ALT, photoKey, signUploadToken, UPLOAD_LINK_TTL_MS, type KV } from "./upload";

/** The parts of the GitHub client the tools use (faked in tests). */
export type Repo = {
  readFile(repo: string, path: string): Promise<string | null>;
  listDir(repo: string, path: string): Promise<string[]>;
  commit(repo: string, files: FileChange[], message: string): Promise<{ sha: string }>;
};

export type ToolsCtx = {
  gh: Repo;
  kv: KV;
  user: { id: number; login: string };
  repo: string;
  site: string;
  publicUrl: string;
  signingKey: string;
};

export const RATE_LIMIT_PER_HOUR = 20;
const KEEP_KEYS = ["canonical", "redirectTo"]; // editor-only settings preserved on update

class InputError extends Error {}

const str = (args: Record<string, unknown>, k: string, required = true): string => {
  const v = args[k];
  if (v === undefined || v === null || v === "") {
    if (required) throw new InputError(`Missing "${k}".`);
    return "";
  }
  if (typeof v !== "string") throw new InputError(`"${k}" must be text.`);
  return v;
};
const strList = (args: Record<string, unknown>, k: string): string[] => {
  const v = args[k];
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new InputError(`"${k}" must be a list of topic web-address parts, e.g. ["site-photos"].`);
  return v as string[];
};

const draftProps = {
  title: { type: "string", description: `Post title, ${RULES.title.min}–${RULES.title.max} characters.` },
  description: { type: "string", description: `Text shown under the title in Google, ${RULES.description.min}–${RULES.description.max} characters.` },
  tags: { type: "array", items: { type: "string" }, description: "1–3 topic web-address parts from get_blog_context, e.g. [\"site-photos\"]." },
  body: { type: "string", description: "The post in Markdown. Headings ## and ### only." },
  cover: { type: "string", description: "Optional cover photo path returned by start_photo_upload." },
  coverAlt: { type: "string", description: "What the cover photo shows (required if there's a cover)." },
  slug: { type: "string", description: "Optional web-address part. Defaults to one made from the title. Use the existing one to update a post." },
};

export const TOOL_DEFS: ToolDef[] = [
  {
    name: "get_blog_context",
    title: "Get blog topics and posts",
    description: "Lists the blog's topics, its existing posts (including hidden ones) and the writing limits. Call this first.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "check_post",
    title: "Check a draft post",
    description: "Runs lidr.io's own publishing rules on a draft without saving anything. Returns blocking problems (must fix) and warnings (should fix), and the post's web address.",
    inputSchema: { type: "object", properties: draftProps, required: ["title", "description", "tags", "body"], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "start_photo_upload",
    title: "Start a photo upload",
    description:
      "Prepares a one-time upload (valid 15 minutes) for a photo the user attached. Run the returned sandbox_command in your code execution tool: it removes location data, converts to JPEG and uploads. Then use the returned path in the post.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "The post's title (used to work out its web address) — or give slug." },
        slug: { type: "string", description: "The post's web-address part, if already known." },
        source_path: { type: "string", description: "Where the photo is in your sandbox, e.g. /mnt/user-data/uploads/IMG_1234.jpg" },
        filename: { type: "string", description: "Short descriptive file name, e.g. rebar-cage.jpg" },
        kind: { type: "string", enum: ["cover", "inline"], description: "cover = the photo at the top; inline = a photo inside the text." },
        alt: { type: "string", description: "What the photo shows, for screen readers and Google." },
      },
      required: ["source_path", "filename", "kind", "alt"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "publish_post",
    title: "Publish a post on lidr.io",
    description:
      "Checks and publishes a post (with any photos uploaded for it) to lidr.io as the signed-in user. Refuses posts with blocking problems. Live in about 3 minutes. To change an existing post, pass its slug and update: true.",
    inputSchema: {
      type: "object",
      properties: { ...draftProps, update: { type: "boolean", description: "true to replace an existing post at the same address." } },
      required: ["title", "description", "tags", "body"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: "get_post",
    title: "Read a post",
    description: "Returns an existing post's exact settings and Markdown text. Call this before updating a post, then send the changed version to publish_post with update: true.",
    inputSchema: { type: "object", properties: { slug: { type: "string", description: "The post's web-address part, e.g. snagging-photos" } }, required: ["slug"], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "hide_post",
    title: "Hide a post",
    description: "Takes a post off lidr.io by turning on 'Hide this post'. Nothing is deleted; publishing it again with update: true brings it back.",
    inputSchema: { type: "object", properties: { slug: { type: "string" } }, required: ["slug"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  },
  {
    name: "get_seo",
    title: "Get SEO settings",
    description: "Returns lidr.io's SEO overrides (pages, redirects, site settings, topic SEO, authors) and current problems. Verification codes show only as set/not set.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "seo_check",
    title: "Check SEO settings",
    description: "Runs lidr.io's SEO rules on the saved settings and lists problems (must fix / should fix).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "update_page_seo",
    title: "Update a page's SEO",
    description:
      "Sets a main page's Google title, Google description or hide-from-Google switch. Empty string clears a field (back to the page's default). Other settings on the page (such as its share image) are kept. Refuses changes that break the SEO rules.",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "string", enum: [...PAGE_KEYS] },
        title: { type: "string", description: "Google title without the ' | Lidr.io' suffix (added automatically except on home)." },
        description: { type: "string", description: "Google description, 50–160 characters." },
        noindex: { type: "boolean", description: "Hide from Google (legal pages, download and delete-account only)." },
      },
      required: ["page"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  {
    name: "manage_redirects",
    title: "Add or remove redirects",
    description:
      "Adds redirects (old lidr.io address → new lidr.io address) and/or removes them by old address, all in one save. Refuses loops, live pages and system addresses; a chain is saved pointing straight at the final page. To change where an old address goes, remove it and add it again in the same call.",
    inputSchema: {
      type: "object",
      properties: {
        add: {
          type: "array",
          items: {
            type: "object",
            properties: { from: { type: "string", description: "Old address, e.g. /old-page/" }, to: { type: "string", description: "New address, e.g. /features/" }, note: { type: "string", description: "Why the redirect exists (editors only)." } },
            required: ["from", "to"],
            additionalProperties: false,
          },
        },
        remove: { type: "array", items: { type: "string" }, description: "Old addresses to stop redirecting." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  },
  {
    name: "update_site_seo",
    title: "Update site-wide SEO",
    description: `Sets company profile links and the AI assistants switch (block stops ${AI_BOTS.join(", ")} via robots.txt, including assistants fetching a page when a person asks them to read a link). An empty string removes a profile link. Search engine verification codes can only be changed in lidr.io/admin.`,
    inputSchema: {
      type: "object",
      properties: {
        profiles: {
          type: "object",
          properties: { linkedin: { type: "string" }, x: { type: "string" }, facebook: { type: "string" }, instagram: { type: "string" } },
          additionalProperties: false,
        },
        aiCrawlers: { type: "string", enum: ["allow", "block"] },
        verification: { type: "object", description: "Not allowed here; use lidr.io/admin." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  {
    name: "update_topic_seo",
    title: "Update a topic page's SEO",
    description: "Sets a topic page's Google title, Google description or hide-from-Google switch in tags.yml. Empty string clears a field (back to the default).",
    inputSchema: {
      type: "object",
      properties: {
        topic: { type: "string", description: "The topic's web-address part from get_blog_context, e.g. site-photos." },
        seoTitle: { type: "string" },
        seoDescription: { type: "string" },
        noindex: { type: "boolean" },
      },
      required: ["topic"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
];

const UNREADABLE = (what: string, where: string) => ({ text: `${what} can't be read safely, so nothing was changed. Open ${where} in lidr.io/admin and save it again.`, isError: true });

/**
 * Opens a settings file for editing so its other keys and comments survive
 * the save. null if it can't be read or isn't a list of settings.
 */
function openYaml(raw: string | undefined): Document | null {
  const doc = parseDocument(raw ?? "");
  if (doc.errors.length) return null;
  return doc.contents === null || isMap(doc.contents) ? doc : null;
}

/** Sets or (empty/undefined) removes a value at a path, without touching anything else. */
function setOrDelete(doc: Document, path: string[], value: unknown) {
  if (value === undefined || value === "") {
    const parent = path.length > 1 ? doc.getIn(path.slice(0, -1), true) : doc.contents;
    if (isMap(parent)) removeKey(parent, path[path.length - 1], doc);
  } else doc.setIn(path, value);
}

/**
 * Removes one key from a map. A comment written above the key (often the
 * file's opening comment) moves to the next key, or to the end of the file,
 * instead of disappearing with it.
 */
function removeKey(map: YAMLMap, key: string, doc: Document) {
  const i = map.items.findIndex((p) => (isScalar(p.key) ? p.key.value : p.key) === key);
  if (i === -1) return;
  const [pair] = map.items.splice(i, 1);
  const c = isNode(pair.key) ? pair.key.commentBefore : undefined;
  if (!c) return;
  const next = map.items[i]?.key;
  if (isNode(next)) next.commentBefore = next.commentBefore ? `${c}\n${next.commentBefore}` : c;
  else doc.comment = doc.comment ? `${c}\n${doc.comment}` : c;
}

/** The file text, or "" when no settings are left. */
function yamlText(doc: Document): string {
  return isMap(doc.contents) && doc.contents.items.length === 0 ? "" : doc.contents === null ? "" : doc.toString({ lineWidth: 0 });
}

const bool = (args: Record<string, unknown>, k: string): boolean | undefined => {
  const v = args[k];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "boolean") throw new InputError(`"${k}" must be true or false.`);
  return v;
};

/** A redirect file name made from its old address, the way the editor makes it. */
const redirectId = (from: string) => from.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "redirect";

function notSaved(errors: SeoIssue[]): ToolResult {
  return { text: `Not saved. ${errors.map((e) => e.message).join(" ")}`, isError: true };
}
function warningLines(warnings: SeoIssue[]): string {
  return warnings.length ? ["Saved, with something to check (should fix):", ...warnings.map((w) => `- ${w.message}`)].join("\n") : "";
}

function describeProblems(hard: Problem[], soft: Problem[]): string {
  const lines: string[] = [];
  if (hard.length) lines.push("Blocking (must fix):", ...hard.map((p) => `- ${p.message}`));
  if (soft.length) lines.push("Warnings (should fix):", ...soft.map((p) => `- ${p.message}`));
  return lines.length ? lines.join("\n") : "No problems found.";
}

function readDraft(args: Record<string, unknown>): Draft {
  return {
    title: str(args, "title").trim(),
    description: str(args, "description").trim(),
    tags: strList(args, "tags"),
    body: str(args, "body"),
    cover: str(args, "cover", false) || undefined,
    coverAlt: str(args, "coverAlt", false).trim() || undefined,
  };
}

function resolveSlug(args: Record<string, unknown>, title: string): string {
  const slug = str(args, "slug", false) || slugify(title);
  if (!isValidSlug(slug)) throw new InputError(`"${slug || title}" can't be used as a web address. Use lowercase words joined by hyphens, e.g. snagging-photos.`);
  return slug;
}

const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export function sandboxCommand(sourcePath: string, uploadUrl: string): string {
  return [
    `SRC=${shellQuote(sourcePath)}`,
    `python3 - "$SRC" <<'PY'`,
    "import subprocess, sys",
    "from PIL import Image, ImageOps",
    "try:",
    "    im = Image.open(sys.argv[1])",
    "except Exception:",
    "    subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', 'pillow-heif'], check=True)",
    "    from pillow_heif import register_heif_opener",
    "    register_heif_opener()",
    "    im = Image.open(sys.argv[1])",
    "im = ImageOps.exif_transpose(im).convert('RGB')",
    "im.thumbnail((2400, 2400))",
    "im.save('/tmp/lidr-upload.jpg', 'JPEG', quality=85, optimize=True)  # saved without EXIF/GPS",
    "PY",
    `curl -sS --fail-with-body -X POST -H 'Content-Type: image/jpeg' --data-binary @/tmp/lidr-upload.jpg ${shellQuote(uploadUrl)}`,
  ].join("\n");
}

export function createTools(ctx: ToolsCtx): Tools {
  const { gh, kv, user, repo, site } = ctx;

  async function loadTags() {
    const raw = await gh.readFile(repo, "tags.yml");
    return parseTags(raw ?? "").tags;
  }

  /**
   * Photos the draft points at that were uploaded for this post and are waiting
   * in KV. Looked up by key (KV reads of a key just written are reliable;
   * listing isn't), so a photo uploaded seconds ago is never missed.
   */
  async function pendingPhotos(d: Draft, slug: string): Promise<{ file: string; path: string; key: string; bytes: ArrayBuffer }[]> {
    const prefix = imagePublicPath(slug, "");
    const re = new RegExp(`${prefix.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}([a-z0-9-]+\\.jpg)`, "g");
    const files = new Set([...`${d.cover ?? ""}\n${d.body}`.matchAll(re)].map((m) => m[1]));
    const found = [];
    for (const file of files) {
      const key = photoKey(user.id, slug, file);
      const bytes = await kv.get(key, "arrayBuffer");
      if (bytes) found.push({ file, path: imagePublicPath(slug, file), key, bytes });
    }
    return found;
  }

  async function knownImages(d: Draft, slug: string): Promise<Set<string>> {
    const pending = await pendingPhotos(d, slug);
    const inRepo = await gh.listDir(repo, `images/${slug}`);
    return new Set([...pending.map((p) => p.path), ...inRepo.map((f) => imagePublicPath(slug, f))]);
  }

  async function rateLimit() {
    const hour = new Date().toISOString().slice(0, 13);
    const key = `rl:${user.id}:${hour}`;
    const n = Number((await kv.get(key)) ?? "0");
    if (n >= RATE_LIMIT_PER_HOUR) throw new InputError(`You've published ${RATE_LIMIT_PER_HOUR} times in the last hour, which is the limit. Try again later.`);
    await kv.put(key, String(n + 1), { expirationTtl: 3700 });
  }

  const handlers: Record<string, (args: Record<string, unknown>) => Promise<ToolResult>> = {
    async get_blog_context() {
      const tags = await loadTags();
      const files = (await gh.listDir(repo, "posts")).filter((f) => f.endsWith(".md")).slice(0, 200);
      const posts = [];
      for (const f of files) {
        const raw = await gh.readFile(repo, `posts/${f}`);
        if (!raw) continue;
        const p = parsePostFile(raw);
        if (!p.ok) continue;
        const slug = f.replace(/\.md$/, "");
        posts.push({
          slug,
          url: `${site}/blog/${slug}/`,
          title: String(p.data.title ?? ""),
          description: String(p.data.description ?? ""),
          topics: Array.isArray(p.data.tags) ? p.data.tags.map(String) : [],
          hidden: p.data.draft === true,
        });
      }
      const structured = {
        topics: [...tags.values()].map((t) => ({ slug: t.slug, name: t.name, description: t.description })),
        posts,
        rules: { title: RULES.title, description: RULES.description, topics: RULES.tags, headings: "## and ### only", words: "700–1,400" },
        facts: [`${site}/features/`, `${site}/pricing/`],
      };
      const text = [
        `Topics: ${structured.topics.map((t) => `${t.name} (${t.slug})`).join(", ") || "none yet"}`,
        `Posts (${posts.length}):`,
        ...posts.map((p) => `- ${p.title} — ${p.url}${p.hidden ? " [hidden]" : ""} [${p.topics.join(", ")}]`),
        `Facts about Lidr: ${structured.facts.join(" and ")}`,
      ].join("\n");
      return { text, structured };
    },

    async check_post(args) {
      const d = readDraft(args);
      const slug = resolveSlug(args, d.title);
      const exists = (await gh.readFile(repo, postRepoPath(slug))) !== null;
      const { hard, soft } = await checkDraft(d, { slug, tags: await loadTags(), knownImages: await knownImages(d, slug) });
      const url = `${site}/blog/${slug}/`;
      const text = [
        `Address: ${url}${exists ? " (a post already exists here: publishing needs update: true and will replace it)" : ""}`,
        describeProblems(hard, soft),
        hard.length ? "This post would NOT publish until the blocking problems are fixed." : "This post can be published.",
      ].join("\n");
      return { text, structured: { slug, url, exists, blocking: hard.map((p) => p.message), warnings: soft.map((p) => p.message) } };
    },

    async start_photo_upload(args) {
      const slug = str(args, "slug", false) ? resolveSlug(args, "") : resolveSlug({}, str(args, "title"));
      const kind = str(args, "kind");
      if (kind !== "cover" && kind !== "inline") throw new InputError('"kind" must be "cover" or "inline".');
      const alt = str(args, "alt").trim();
      if (alt.length > MAX_ALT) throw new InputError(`Keep the photo description under ${MAX_ALT} characters (it's ${alt.length}).`);
      const file = safeFileName(str(args, "filename"));
      const sourcePath = str(args, "source_path");
      const token = await signUploadToken({ u: user.id, s: slug, f: file, k: kind, alt, exp: Date.now() + UPLOAD_LINK_TTL_MS }, ctx.signingKey);
      const uploadUrl = `${ctx.publicUrl}/upload/${token}`;
      const path = imagePublicPath(slug, file);
      const command = sandboxCommand(sourcePath, uploadUrl);
      const text = [
        `Run this in your code execution tool (bash). It strips location data, converts to JPEG and uploads:`,
        "```bash",
        command,
        "```",
        `When it prints "ok": true, use ${path} as ${kind === "cover" ? `the cover (with coverAlt: ${JSON.stringify(alt)})` : `![${alt}](${path}) in the text`}.`,
        "The link works once and expires in 15 minutes.",
      ].join("\n");
      return { text, structured: { slug, path, upload_url: uploadUrl, sandbox_command: command } };
    },

    async publish_post(args) {
      const d = readDraft(args);
      const slug = resolveSlug(args, d.title);
      const update = args.update === true;
      const existingRaw = await gh.readFile(repo, postRepoPath(slug));
      const extra: Record<string, unknown> = {};
      if (existingRaw !== null) {
        if (!update) {
          return { text: `A post already exists at ${site}/blog/${slug}/. To replace it, call publish_post again with update: true. For a new post, use a different title or slug.`, isError: true };
        }
        const prev = parsePostFile(existingRaw);
        if (prev.ok) {
          const date = prev.data.date instanceof Date ? prev.data.date.toISOString().slice(0, 10) : String(prev.data.date ?? "").slice(0, 10);
          if (date) d.date = date;
          for (const k of KEEP_KEYS) if (prev.data[k] !== undefined) extra[k] = prev.data[k];
        }
        d.updated = today();
      } else {
        d.date = today();
      }
      d.draft = false;

      const { hard, soft } = await checkDraft(d, { slug, tags: await loadTags(), knownImages: await knownImages(d, slug) });
      if (hard.length) return { text: `Not published. ${describeProblems(hard, soft)}`, isError: true };

      await rateLimit();
      const pending = await pendingPhotos(d, slug);
      const files: FileChange[] = [
        { path: postRepoPath(slug), content: buildPostFile(d, extra) },
        ...pending.map((p) => ({ path: imageRepoPath(slug, p.file), content: new Uint8Array(p.bytes) })),
      ];
      const verb = existingRaw === null ? "Publish" : "Update";
      const { sha } = await gh.commit(repo, files, `${verb} blog post "${slug}"`);
      for (const p of pending) await kv.delete(p.key);
      const url = `${site}/blog/${slug}/`;
      const text = [
        `${existingRaw === null ? "Published" : "Updated"}: ${url} — live in about 3 minutes${pending.length ? ` (with ${pending.length} photo${pending.length > 1 ? "s" : ""})` : ""}.`,
        soft.length ? describeProblems([], soft) : "",
        `If anything needs attention after the site builds, ${user.login} gets a GitHub email ("Post needs attention").`,
      ].filter(Boolean).join("\n");
      return { text, structured: { url, slug, commit: sha, photos: pending.map((p) => p.path), warnings: soft.map((p) => p.message) } };
    },

    async get_post(args) {
      const slug = str(args, "slug").trim().replace(/^.*\/blog\//, "").replace(/\/+$/, "");
      if (!isValidSlug(slug)) throw new InputError(`"${slug}" isn't a post address.`);
      const raw = await gh.readFile(repo, postRepoPath(slug));
      if (raw === null) return { text: `There's no post at ${site}/blog/${slug}/.`, isError: true };
      const p = parsePostFile(raw);
      if (!p.ok) return { text: "That post's settings block can't be read. Open it in lidr.io/admin instead.", isError: true };
      const d = p.data;
      const dateStr = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : undefined);
      const post = {
        slug,
        url: `${site}/blog/${slug}/`,
        title: String(d.title ?? ""),
        description: String(d.description ?? ""),
        tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
        cover: d.cover ? String(d.cover) : undefined,
        coverAlt: d.coverAlt ? String(d.coverAlt) : undefined,
        date: dateStr(d.date),
        updated: dateStr(d.updated),
        hidden: d.draft === true,
        body: p.body.trim(),
      };
      const text = [
        `${post.title} — ${post.url}${post.hidden ? " [hidden]" : ""}`,
        `description: ${post.description}`,
        `tags: ${JSON.stringify(post.tags)}`,
        post.cover ? `cover: ${post.cover} (coverAlt: ${JSON.stringify(post.coverAlt ?? "")})` : "cover: none",
        "",
        "Markdown text:",
        post.body,
      ].join("\n");
      return { text, structured: post };
    },

    async hide_post(args) {
      const slug = str(args, "slug");
      if (!isValidSlug(slug)) throw new InputError(`"${slug}" isn't a post address.`);
      const raw = await gh.readFile(repo, postRepoPath(slug));
      if (raw === null) return { text: `There's no post at ${site}/blog/${slug}/.`, isError: true };
      // Split exactly the way the site's parser does (lib/blog/validate.ts).
      const lines = raw.replace(/^\uFEFF/, "").split(/\r\n|\n/);
      const close = lines.findIndex((l, i) => i > 0 && l.trimEnd() === "---");
      const unreadable = { text: "That post's settings block can't be read, so it wasn't changed. Hide it in lidr.io/admin instead.", isError: true };
      if (lines[0].trimEnd() !== "---" || close === -1) return unreadable;
      const fm = lines.slice(1, close).join("\n");
      const rest = lines.slice(close + 1).join("\n");
      const doc = parseDocument(fm);
      if (doc.errors.length || typeof parseYaml(fm) !== "object") return unreadable;
      if (doc.get("draft") === true) return { text: `${site}/blog/${slug}/ is already hidden.` };
      doc.set("draft", true);
      await rateLimit();
      const { sha } = await gh.commit(repo, [{ path: postRepoPath(slug), content: `---\n${doc.toString({ lineWidth: 0 })}---\n${rest}` }], `Hide blog post "${slug}"`);
      return { text: `Hidden: ${site}/blog/${slug}/ will disappear from lidr.io in about 3 minutes. Nothing was deleted.`, structured: { slug, commit: sha } };
    },

    async get_seo() {
      const s = await loadSeo(gh, repo);
      const v = s.content.site.verification ?? {};
      // Verification codes never leave the worker: only whether one is set.
      const siteSeo = { ...s.content.site, verification: { google: v.google ? "set" : "not set", bing: v.bing ? "set" : "not set" } };
      const tags = await loadTags();
      const topics = [...tags.values()].map((t) => ({ slug: t.slug, name: t.name, seoTitle: t.seoTitle, seoDescription: t.seoDescription, noindex: t.noindex ?? false }));
      const pages = Object.fromEntries(Object.entries(s.content.pages).map(([k, o]) => [k, { ...o, address: `${site}${PAGE_PATHS[k as PageKey]}` }]));
      const structured = {
        pages,
        redirects: s.content.redirects.map(({ from, to, note }) => ({ from, to, note })),
        site: siteSeo,
        topics,
        authors: s.content.authors.map((a) => ({ slug: a.slug, name: a.name })),
        problems: s.issues.map((i) => ({ severity: i.severity, message: i.message })),
      };
      const text = [
        `Pages with SEO changes: ${Object.keys(s.content.pages).map((k) => PAGE_LABELS[k as PageKey]).join(", ") || "none"}`,
        ...Object.entries(s.content.pages).map(([k, o]) => `- ${PAGE_LABELS[k as PageKey]}: ${[o.title && `title "${o.title}"`, o.description && `description "${o.description}"`, o.noindex && "hidden from Google", o.shareImage && "own share image"].filter(Boolean).join(", ")}`),
        `Redirects (${s.content.redirects.length}):`,
        ...s.content.redirects.map((r) => `- ${r.from} → ${r.to}${r.note ? ` (${r.note})` : ""}`),
        `Profiles: ${Object.entries(siteSeo.profiles ?? {}).map(([k, u]) => `${k} ${u}`).join(", ") || "none"}`,
        `AI assistants: ${s.content.site.aiCrawlers ?? "allow"}`,
        `Verification codes: Google ${siteSeo.verification.google}, Bing ${siteSeo.verification.bing}`,
        `Topics with SEO changes: ${topics.filter((t) => t.seoTitle || t.seoDescription || t.noindex).map((t) => t.slug).join(", ") || "none"}`,
        `Problems: ${s.issues.length}${s.issues.length ? " (run seo_check for the list)" : ""}`,
      ].join("\n");
      return { text, structured };
    },

    async seo_check() {
      const s = await loadSeo(gh, repo);
      const must = s.issues.filter((i) => i.severity === "error");
      const should = s.issues.filter((i) => i.severity === "warning");
      const lines = [...(must.length ? ["Must fix:", ...must.map((i) => `- ${i.message}`)] : []), ...(should.length ? ["Should fix:", ...should.map((i) => `- ${i.message}`)] : [])];
      return { text: lines.length ? lines.join("\n") : "No SEO problems found.", structured: { mustFix: must.map((i) => i.message), shouldFix: should.map((i) => i.message) } };
    },

    async update_page_seo(args) {
      const page = str(args, "page");
      if (!(PAGE_KEYS as readonly string[]).includes(page)) throw new InputError(`"${page}" isn't a page. Use one of: ${PAGE_KEYS.join(", ")}.`);
      const key = page as PageKey;
      const noindex = bool(args, "noindex");
      const fields = (["title", "description"] as const).filter((k) => args[k] !== undefined && args[k] !== null);
      if (!fields.length && noindex === undefined) throw new InputError('Give "title", "description" and/or "noindex" to change.');
      const s = await loadSeo(gh, repo);
      const path = [`seo/pages/${page}.yml`, `seo/pages/${page}.yaml`].find((p) => p in s.files) ?? `seo/pages/${page}.yml`;
      const doc = openYaml(s.files[path]);
      if (!doc) return UNREADABLE(`The ${PAGE_LABELS[key]} SEO settings file`, `SEO: Pages → ${PAGE_LABELS[key]}`);
      for (const k of fields) setOrDelete(doc, [k], str(args, k, false).trim());
      if (noindex !== undefined) setOrDelete(doc, ["noindex"], noindex ? true : undefined);
      const text = yamlText(doc);
      if (text === (s.files[path] ?? "")) return { text: `Nothing to change: ${PAGE_LABELS[key]} already has those settings.`, structured: { page } };
      const after = applyChange(s, path, text).issues;
      const errors = newIssues(s.issues, after, "error");
      if (errors.length) return notSaved(errors);
      await rateLimit();
      const { sha } = await gh.commit(repo, [{ path, content: text }], `Update SEO for page "${page}"`);
      const warnings = newIssues(s.issues, after, "warning");
      return {
        text: [`Saved. ${PAGE_LABELS[key]} (${site}${PAGE_PATHS[key]}) updates on lidr.io in about 3 minutes.`, warningLines(warnings)].filter(Boolean).join("\n"),
        structured: { page, commit: sha, warnings: warnings.map((w) => w.message) },
      };
    },

    async manage_redirects(args) {
      if (args.add !== undefined && !Array.isArray(args.add)) throw new InputError('"add" must be a list of redirects like {"from": "/old-page/", "to": "/features/"}.');
      if (args.remove !== undefined && (!Array.isArray(args.remove) || args.remove.some((x) => typeof x !== "string"))) throw new InputError('"remove" must be a list of old addresses, e.g. ["/old-page/"].');
      const add = (args.add ?? []) as unknown[];
      const remove = (args.remove ?? []) as string[];
      if (!add.length && !remove.length) throw new InputError('Give "add" and/or "remove".');
      const s = await loadSeo(gh, repo);

      // Redirect files by their `from` field: file names are fixed at creation and don't follow later edits.
      const files = Object.keys(s.files)
        .filter((p) => /^seo\/redirects\/[^/]+\.ya?ml$/.test(p))
        .map((path) => ({ path, id: path.slice("seo/redirects/".length).replace(/\.ya?ml$/, ""), r: parseSeoFiles({ [path]: s.files[path] }).content.redirects[0] }));
      const changes = new Map<string, FileChange>();
      let cur: LoadedSeo = s;
      const change = (c: FileChange) => {
        changes.set(c.path, c);
        cur = { ...applyChange(cur, c.path, c.delete ? null : String(c.content)), ctx: s.ctx };
      };

      const removed: string[] = [];
      const removedPaths = new Set<string>();
      for (const raw of remove) {
        const from = normaliseFrom(raw);
        const hits = files.filter((f) => f.r && normaliseFrom(f.r.from) === from);
        if (!hits.length) throw new InputError(`There's no redirect from ${from}.`);
        for (const f of hits) if (!removedPaths.has(f.path)) {
          removedPaths.add(f.path);
          change({ path: f.path, delete: true });
        }
        removed.push(from);
      }

      // A removed file's name can be reused in the same save (that's how a redirect is changed).
      const taken = new Set(files.filter((f) => !removedPaths.has(f.path)).map((f) => f.id));
      const remaining = new Map(files.filter((f) => f.r && !removedPaths.has(f.path)).map((f) => [normaliseFrom(f.r!.from), f.r!.to] as const));
      const added: { from: string; to: string }[] = [];
      for (const item of add) {
        if (!item || typeof item !== "object" || Array.isArray(item)) throw new InputError('Each redirect to add needs "from" and "to", e.g. {"from": "/old-page/", "to": "/features/"}.');
        const a = item as Record<string, unknown>;
        const from = normaliseFrom(str(a, "from"));
        const toRaw = str(a, "to").trim();
        const to = normaliseTarget(toRaw) ?? toRaw;
        const note = str(a, "note", false).trim();
        if (added.some((x) => x.from === from)) throw new InputError(`${from} is in the list to add twice. Give each old address once.`);
        const existing = remaining.get(from);
        if (existing !== undefined) throw new InputError(`There's already a redirect from ${from} (to ${existing}). To change it, remove ${from} and add it again in the same call.`);
        const base = redirectId(from);
        let id = base;
        for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
        taken.add(id);
        change({ path: `seo/redirects/${id}.yml`, content: stringify({ from, to, ...(note ? { note } : {}) }, { lineWidth: 0 }) });
        added.push({ from, to });
      }

      // The whole set of changes is checked together, against everything already saved.
      const errors = newIssues(s.issues, cur.issues, "error");
      if (errors.length) return notSaved(errors);
      await rateLimit();
      const { sha } = await gh.commit(repo, [...changes.values()], `Update redirects (+${added.length} −${removed.length})`);
      const warnings = newIssues(s.issues, cur.issues, "warning");
      const text = [
        "Saved.",
        ...added.map((x) => `- Added ${x.from} → ${x.to}`),
        ...removed.map((f) => `- Removed ${f}`),
        "Redirects update on lidr.io in about 3 minutes.",
        warningLines(warnings),
      ].filter(Boolean).join("\n");
      return { text, structured: { added, removed, commit: sha, warnings: warnings.map((w) => w.message) } };
    },

    async update_site_seo(args) {
      if (args.verification !== undefined) throw new InputError("Search engine verification codes can only be changed in lidr.io/admin (SEO: Site settings), for security. Nothing was changed.");
      const ai = args.aiCrawlers;
      if (ai !== undefined && ai !== "allow" && ai !== "block") throw new InputError('"aiCrawlers" must be "allow" or "block".');
      const profiles = args.profiles;
      if (profiles !== undefined && (!profiles || typeof profiles !== "object" || Array.isArray(profiles))) throw new InputError('"profiles" must be links by name, e.g. {"linkedin": "https://www.linkedin.com/company/lidr"}.');
      const entries = Object.entries((profiles ?? {}) as Record<string, unknown>);
      for (const [k, v] of entries) {
        if (!(k in PROFILE_HOSTS)) throw new InputError(`"${k}" isn't a profile the site shows. Use ${Object.keys(PROFILE_HOSTS).join(", ")}.`);
        if (typeof v !== "string") throw new InputError(`The ${k} profile must be a link (or "" to remove it).`);
      }
      if (ai === undefined && !entries.length) throw new InputError('Give "profiles" and/or "aiCrawlers" to change.');
      const s = await loadSeo(gh, repo);
      const path = "seo/site.yml";
      const doc = openYaml(s.files[path]);
      const unreadable = UNREADABLE("The SEO site settings file", "SEO: Site settings");
      if (!doc) return unreadable;
      if (ai !== undefined) doc.set("aiCrawlers", ai);
      if (entries.length) {
        const cur = doc.get("profiles", true);
        if (cur !== undefined && cur !== null && !isMap(cur)) return unreadable;
        for (const [k, v] of entries) setOrDelete(doc, ["profiles", k], (v as string).trim());
        const p = doc.get("profiles", true);
        if (isMap(p) && p.items.length === 0) setOrDelete(doc, ["profiles"], undefined);
      }
      const text = yamlText(doc);
      if (text === (s.files[path] ?? "")) return { text: "Nothing to change: the site settings already say that." };
      const after = applyChange(s, path, text).issues;
      const errors = newIssues(s.issues, after, "error");
      if (errors.length) return notSaved(errors);
      await rateLimit();
      const { sha } = await gh.commit(repo, [{ path, content: text }], "Update site SEO settings");
      const warnings = newIssues(s.issues, after, "warning");
      return { text: ["Saved. Live on lidr.io in about 3 minutes.", warningLines(warnings)].filter(Boolean).join("\n"), structured: { commit: sha, warnings: warnings.map((w) => w.message) } };
    },

    async update_topic_seo(args) {
      const topic = str(args, "topic").trim().replace(/^.*\/blog\/tag\//, "").replace(/\/+$/, "");
      const noindex = bool(args, "noindex");
      const fields = (["seoTitle", "seoDescription"] as const).filter((k) => args[k] !== undefined && args[k] !== null);
      if (!fields.length && noindex === undefined) throw new InputError('Give "seoTitle", "seoDescription" and/or "noindex" to change.');
      const raw = await gh.readFile(repo, "tags.yml");
      if (raw === null) return { text: "There are no topics yet. Add them in lidr.io/admin (Settings → Tags).", isError: true };
      const doc = openYaml(raw);
      const list = doc?.get("tags", true);
      if (!doc || !isSeq(list)) return UNREADABLE("The topic list", "Settings → Tags");
      const item = list.items.find((it) => isMap(it) && it.get("slug") === topic);
      if (!isMap(item)) throw new InputError(`There's no topic "${topic}". Call get_blog_context to see the topics.`);
      for (const k of fields) {
        const v = str(args, k, false).trim();
        if (v) item.set(k, v);
        else removeKey(item, k, doc);
      }
      if (noindex !== undefined) {
        if (noindex) item.set("noindex", true);
        else removeKey(item, "noindex", doc);
      }
      const text = doc.toString({ lineWidth: 0 });
      if (text === raw) return { text: `Nothing to change: the topic "${topic}" already has those settings.`, structured: { topic } };
      const before = parseTags(raw).problems.map((p) => p.message);
      const added = parseTags(text).problems.filter((p) => !before.includes(p.message));
      if (added.length) return { text: `Not saved. ${added.map((p) => p.message).join(" ")}`, isError: true };
      await rateLimit();
      const { sha } = await gh.commit(repo, [{ path: "tags.yml", content: text }], `Update SEO for topic "${topic}"`);
      return { text: `Saved. The topic page ${site}/blog/tag/${topic}/ updates on lidr.io in about 3 minutes.`, structured: { topic, commit: sha } };
    },
  };

  return {
    defs: TOOL_DEFS,
    async call(name, args) {
      const h = handlers[name];
      if (!h) return { text: `Unknown tool: ${name}`, isError: true };
      try {
        return await h(args);
      } catch (e) {
        if (e instanceof InputError) return { text: e.message, isError: true };
        throw e;
      }
    },
  };
}
