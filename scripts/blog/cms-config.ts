import { RULES } from "../../lib/blog/rules";
import { REDIRECT_PATTERN } from "../../lib/blog/validate";
import { defaultText } from "../../lib/seo/defaults";
import { charCount, displayedTitle, HIDEABLE_PAGES, PAGE_KEYS, PAGE_LABELS, type PageKey, PROFILE_HOSTS, PROFILE_LABELS, type ProfileKey, SEO_RULES, TITLE_SUFFIX } from "../../lib/seo/rules";

/**
 * Builds the Decap CMS config (written to public/admin/config.yml by
 * prepare.ts). Every limit comes from lib/blog/rules.ts so the editor and the
 * build-time validator can never disagree. Never hand-edit config.yml.
 */
export type CmsOptions = { repo: string; branch: string; authBaseUrl: string; siteUrl: string };

export const DEFAULT_CMS_OPTIONS: CmsOptions = {
  repo: "lidradmin/lidr-blog",
  branch: "main",
  authBaseUrl: "https://cms-auth.lidr.io",
  siteUrl: "https://lidr.io",
};

const lengthPattern = (min: number, max: number, what: string): [string, string] => [
  `^[\\s\\S]{${min},${max}}$`,
  `${what} must be ${min}–${max} characters`,
];

const maxPattern = (max: number): [string, string] => [`^[\\s\\S]{0,${max}}$`, `Up to ${max} characters`];

// Editor patterns check characters as JavaScript counts them (UTF-16), the build
// counts what people see; they only differ for emoji and the build has the final say.
const SUFFIX_LEN = charCount(TITLE_SUFFIX);
const titlePattern = (isHome: boolean): [string, string] => {
  const min = Math.max(1, SEO_RULES.title.min - (isHome ? 0 : SUFFIX_LEN));
  const max = SEO_RULES.title.max - (isHome ? 0 : SUFFIX_LEN);
  return [`^[\\s\\S]{${min},${max}}$`, `Keep it to ${min}–${max} characters${isHome ? "" : ` (Google also shows "${TITLE_SUFFIX.trim()}")`}`];
};
const currently = (v: string | null) => (v ? ` Currently: ${v}` : " Currently: the site's default.");
const descriptionPattern = () => lengthPattern(SEO_RULES.description.min, SEO_RULES.description.max, "The description");
const altField = (name: string, label: string, hint?: string) => ({ name, label, widget: "string", required: false, pattern: maxPattern(SEO_RULES.altMax), ...(hint ? { hint } : {}) });

function seoPageFile(key: PageKey) {
  const isHome = key === "home";
  const d = defaultText(key);
  const fields: Record<string, unknown>[] = [
    { name: "title", label: "Google title", widget: "string", required: false, pattern: titlePattern(isHome), hint: `The blue link in Google. Leave empty to keep the current one.${currently(d.title ? displayedTitle(d.title, isHome) : null)}` },
    { name: "description", label: "Google description", widget: "text", required: false, pattern: descriptionPattern(), hint: `The grey text under the link in Google. Leave empty to keep the current one.${currently(d.description)}` },
    { name: "shareImage", label: "Share image", widget: "image", required: false, choose_url: false, hint: "Shown when the page is shared on LinkedIn, WhatsApp and so on. Leave empty to use the site's default share image.", media_library: { config: { max_file_size: RULES.maxImageBytes } } },
    altField("shareImageAlt", "Describe the share image", "What the photo shows. Needed if you add a share image."),
  ];
  if (HIDEABLE_PAGES.includes(key)) fields.push({ name: "noindex", label: "Hide from Google", widget: "boolean", default: false, required: false, hint: "People with the link can still open the page." });
  return { name: key, label: PAGE_LABELS[key], file: `seo/pages/${key}.yml`, fields };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const profilePattern = (kind: ProfileKey): [string, string] => [
  `^https://(?:${PROFILE_HOSTS[kind].map(escapeRe).join("|")})/.+$`,
  `Use the full https:// link to the ${PROFILE_LABELS[kind]} page, e.g. https://${PROFILE_HOSTS[kind].find((h) => h.startsWith("www.")) ?? PROFILE_HOSTS[kind][0]}/…`,
];

// Redirect addresses: accept what lib/seo/validate.ts normalises (a path with or
// without the trailing slash, or a full https://lidr.io link) and refuse only clearly
// wrong input. Each segment starts with "/", so there's no nested-quantifier backtracking.
const LIDR_HOST = "(?:https://(?:www\\.)?lidr\\.io)?";
const SYSTEM = `(?!(?:${SEO_RULES.protectedPrefixes.map((p) => escapeRe(p.replace(/\/$/, ""))).join("|")})(?:/|\\s*$))`;
const REDIRECT_FROM_PATTERN: [string, string] = [
  `^\\s*${LIDR_HOST}${SYSTEM}(?:/[a-z0-9-]+)+/?\\s*$`,
  "Use a lowercase lidr.io address like /old-page/ (not /admin/, /images/, /blog/tag/ or /blog/page/)",
];
// (?=\S): blank or spaces-only isn't an address (everything after it is optional).
const REDIRECT_TO_PATTERN: [string, string] = [`^\\s*(?=\\S)${LIDR_HOST}(?:/[a-z0-9-]+)*/?\\s*$`, "Use a lowercase lidr.io address like /features/"];

const dateField = (name: string, label: string, required: boolean, hint?: string) => ({
  name,
  label,
  widget: "datetime",
  format: "YYYY-MM-DD",
  time_format: false,
  required,
  ...(required ? { default: "{{now}}" } : {}),
  ...(hint ? { hint } : {}),
});

export function buildCmsConfig(o: CmsOptions = DEFAULT_CMS_OPTIONS) {
  const maxMb = Math.round(RULES.maxImageBytes / 1024 / 1024);
  return {
    backend: {
      name: "github",
      repo: o.repo,
      branch: o.branch,
      base_url: o.authBaseUrl,
      auth_endpoint: "auth",
      commit_messages: {
        create: 'Create {{collection}} "{{slug}}"',
        update: 'Update {{collection}} "{{slug}}"',
        delete: 'Delete {{collection}} "{{slug}}"',
        uploadMedia: 'Upload "{{path}}"',
        deleteMedia: 'Delete "{{path}}"',
      },
    },
    site_url: o.siteUrl,
    display_url: o.siteUrl,
    logo: { src: "/favicon-270x270.png" },
    locale: "en",
    media_folder: "images",
    public_folder: "/images/blog",
    slug: { encoding: "ascii", clean_accents: true, sanitize_replacement: "-" },
    collections: [
      {
        name: "blog",
        label: "Blog posts",
        label_singular: "Blog post",
        description: "Write a post, check the preview on the right, then click Publish. It's live on lidr.io in about 3 minutes.",
        folder: "posts",
        create: true,
        delete: false, // retire posts with "Hide this post" or a redirect, never delete (spec §2)
        slug: "{{slug}}",
        extension: "md",
        format: "frontmatter",
        preview_path: "blog/{{slug}}",
        media_folder: "/images/{{slug}}",
        public_folder: "/images/blog/{{slug}}",
        summary: "{{title}} ({{date}})",
        sortable_fields: ["date", "title"],
        fields: [
          {
            name: "title",
            label: "Title",
            widget: "string",
            pattern: [
              `^(?![\\s\\S]*[_~])[\\s\\S]{${RULES.title.min},${RULES.title.max}}$`,
              `The title must be ${RULES.title.min}–${RULES.title.max} characters and can't contain _ or ~`,
            ],
            hint: `The page heading and the blue link in Google. ${RULES.title.min}–${RULES.title.max} characters.`,
          },
          {
            name: "description",
            label: "Description for Google",
            widget: "text",
            pattern: lengthPattern(RULES.description.min, RULES.description.max, "The description"),
            hint: `One or two sentences shown under the title in Google results. ${RULES.description.min}–${RULES.description.max} characters.`,
          },
          dateField("date", "Publish date", true),
          dateField("updated", "Last updated", false, "Set this to today when you make a real change to a live post."),
          {
            name: "tags",
            label: "Topics",
            widget: "relation",
            collection: "settings",
            file: "tags",
            value_field: "tags.*.slug",
            search_fields: ["tags.*.name"],
            display_fields: ["tags.*.name"],
            multiple: true,
            min: RULES.tags.min,
            max: RULES.tags.max,
            hint: `Pick ${RULES.tags.min}–${RULES.tags.max} topics.`,
          },
          {
            name: "cover",
            label: "Cover photo",
            widget: "image",
            required: false,
            choose_url: false,
            hint: `Type the title first, then add photos. Optional. JPEG, PNG or WebP up to ${maxMb} MB. Turn off location on your phone's camera before taking site photos.`,
            media_library: { config: { max_file_size: RULES.maxImageBytes } },
          },
          {
            name: "coverAlt",
            label: "Describe the cover photo",
            widget: "string",
            required: false,
            hint: "What the photo shows, for people using screen readers. Needed if you add a cover photo.",
          },
          {
            name: "author",
            label: "Author",
            widget: "relation",
            collection: "settings",
            file: "authors",
            value_field: "authors.*.slug",
            search_fields: ["authors.*.name"],
            display_fields: ["authors.*.name"],
            required: false,
            hint: "Add people in Settings → Authors.",
          },
          { name: "shareImage", label: "Share image", widget: "image", required: false, choose_url: false, hint: "Replaces the automatic share image.", media_library: { config: { max_file_size: RULES.maxImageBytes } } },
          altField("shareImageAlt", "Describe the share image", "What the photo shows. Needed if you add a share image."),
          { name: "noindex", label: "Hide from Google", widget: "boolean", default: false, required: false, hint: "The post stays on the blog for people, but Google won't list it." },
          { name: "draft", label: "Hide this post (draft)", widget: "boolean", default: false, required: false },
          {
            name: "redirectTo",
            label: "Retire this post and send visitors to",
            widget: "string",
            required: false,
            pattern: [REDIRECT_PATTERN.source, "Use a lidr.io path like /blog/another-post/"],
            hint: "Only to retire a post. Leave empty otherwise.",
          },
          {
            name: "body",
            label: "Post",
            widget: "markdown",
            sanitize_preview: true,
            hint: "Type the title first before adding photos. Use 'Heading 2' or smaller for headings.",
            media_library: { config: { max_file_size: RULES.maxImageBytes } },
            modes: ["rich_text", "raw"],
            buttons: ["bold", "italic", "link", "heading-two", "heading-three", "quote", "bulleted-list", "numbered-list"],
            editor_components: ["image"],
          },
        ],
      },
      {
        name: "settings",
        label: "Settings",
        label_singular: "Setting",
        delete: false,
        editor: { preview: false },
        files: [
          {
            name: "tags",
            label: "Topics",
            file: "tags.yml",
            fields: [
              {
                name: "tags",
                label: "Topics",
                widget: "list",
                summary: "{{fields.name}}",
                fields: [
                  { name: "name", label: "Name", widget: "string" },
                  {
                    name: "slug",
                    label: "Web address part",
                    widget: "string",
                    pattern: [RULES.slugPattern.source, "Lowercase letters, numbers and hyphens only, e.g. site-photos"],
                    hint: "Used in the topic page's address. Never change it once posts use the topic.",
                  },
                  { name: "description", label: "Intro text on the topic page", widget: "text", required: false },
                  { name: "seoTitle", label: "Google title", widget: "string", required: false, pattern: titlePattern(false), hint: "Leave empty to use '<Name>: Blog | Lidr.io'." },
                  { name: "seoDescription", label: "Google description", widget: "text", required: false, pattern: descriptionPattern(), hint: "The grey text under the link in Google. Leave empty to use the intro text." },
                  { name: "noindex", label: "Hide this topic page from Google", widget: "boolean", default: false, required: false, hint: "Useful while a topic has only one post." },
                ],
              },
            ],
          },
          {
            name: "authors",
            label: "Authors",
            file: "authors.yml",
            media_folder: "/images/authors",
            public_folder: SEO_RULES.authorImagePrefix.replace(/\/$/, ""),
            fields: [
              {
                name: "authors",
                label: "Authors",
                widget: "list",
                summary: "{{fields.name}}",
                fields: [
                  { name: "name", label: "Name", widget: "string", pattern: [`^[\\s\\S]{1,${SEO_RULES.nameMax}}$`, `Up to ${SEO_RULES.nameMax} characters`] },
                  {
                    name: "slug",
                    label: "Web address part",
                    widget: "string",
                    pattern: [RULES.slugPattern.source, "Lowercase letters, numbers and hyphens only, e.g. eoin-smith"],
                    hint: "Never change it once posts use this author.",
                  },
                  { name: "role", label: "Role", widget: "string", required: false, pattern: maxPattern(SEO_RULES.roleMax), hint: "e.g. Site manager" },
                  { name: "bio", label: "Short bio", widget: "text", required: false, pattern: maxPattern(SEO_RULES.bioMax) },
                  { name: "photo", label: "Photo", widget: "image", required: false, choose_url: false, media_library: { config: { max_file_size: RULES.maxImageBytes } } },
                  altField("photoAlt", "Describe the photo", "What the photo shows. Needed if you add a photo."),
                  { name: "linkedin", label: "LinkedIn", widget: "string", required: false, pattern: profilePattern("linkedin") },
                ],
              },
            ],
          },
        ],
      },
      {
        name: "seo-pages",
        label: "SEO: Pages",
        label_singular: "Page",
        description: "How each page looks in Google and when shared. Leave a field empty to keep the current text. Live in about 3 minutes.",
        media_folder: "/images/seo",
        public_folder: SEO_RULES.seoImagePrefix.replace(/\/$/, ""),
        delete: false,
        files: PAGE_KEYS.map(seoPageFile),
      },
      {
        name: "seo-redirects",
        label: "SEO: Redirects",
        label_singular: "Redirect",
        description: "Send visitors from an old address to a new one. Problems are listed at lidr.io/admin/seo/.",
        folder: "seo/redirects",
        create: true,
        delete: true,
        extension: "yml",
        format: "yml",
        identifier_field: "from",
        // Decap turns "/old-page/" into the file name "old-page.yml"; it's fixed when the redirect is created.
        slug: "{{fields.from}}",
        summary: "{{from}} → {{to}}",
        editor: { preview: true },
        fields: [
          { name: "from", label: "Old address", widget: "string", pattern: REDIRECT_FROM_PATTERN, hint: "The address people used to visit, e.g. /old-page/ or https://lidr.io/old-page/." },
          { name: "to", label: "New address", widget: "string", pattern: REDIRECT_TO_PATTERN, hint: "Where to send them, e.g. /features/." },
          { name: "note", label: "Note", widget: "string", required: false, pattern: maxPattern(SEO_RULES.noteMax), hint: "Why this redirect exists. Only editors see it." },
        ],
      },
      {
        name: "seo-settings",
        label: "SEO: Site settings",
        delete: false,
        editor: { preview: false },
        media_folder: "/images/seo",
        public_folder: SEO_RULES.seoImagePrefix.replace(/\/$/, ""),
        files: [
          {
            name: "site",
            label: "Site settings",
            file: "seo/site.yml",
            fields: [
              { name: "defaultShareImage", label: "Default share image", widget: "image", required: false, choose_url: false, hint: "Used when a page has no share image of its own.", media_library: { config: { max_file_size: RULES.maxImageBytes } } },
              altField("defaultShareImageAlt", "Describe the default share image", "What the photo shows. Needed if you add a default share image."),
              {
                name: "profiles",
                label: "Company profiles",
                widget: "object",
                required: false,
                hint: "Links to Lidr's own pages. Search engines use them to connect the site to the company.",
                fields: (Object.keys(PROFILE_HOSTS) as ProfileKey[]).map((k) => ({ name: k, label: k === "x" ? "X (Twitter)" : PROFILE_LABELS[k], widget: "string", required: false, pattern: profilePattern(k) })),
              },
              {
                name: "verification",
                label: "Search engine verification",
                widget: "object",
                required: false,
                hint: "Only add codes from your own company Google/Bing account. Anyone whose code is on the site can control its search settings.",
                fields: [
                  { name: "google", label: "Google Search Console code", widget: "string", required: false, hint: "Paste the code (or the whole <meta> tag) from Search Console." },
                  { name: "bing", label: "Bing code", widget: "string", required: false, hint: "Paste the code (or the whole <meta> tag) from Bing Webmaster Tools." },
                ],
              },
              {
                name: "aiCrawlers",
                label: "Let AI assistants read the site",
                widget: "select",
                options: [
                  { label: "Allow", value: "allow" },
                  { label: "Block", value: "block" },
                ],
                default: "allow",
                required: false,
                hint: "Block stops ChatGPT, Claude, Perplexity and similar AI bots that respect robots.txt from reading the site: for training, for their search, and even when a person asks an assistant to read a link to one of our pages (ChatGPT-User, Claude-User). It doesn't affect Google or Bing search, or Google's AI Overviews.",
              },
            ],
          },
        ],
      },
    ],
  };
}
