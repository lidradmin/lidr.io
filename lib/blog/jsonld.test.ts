import { expect, test } from "vitest";
import { blogPostingJsonLd, breadcrumbJsonLd } from "./jsonld";
import { jsonLd } from "../seo/site";
import type { BuiltPost } from "./types";

const post: BuiltPost = {
  slug: "p", title: "T", description: "D", date: "2026-11-10", updated: "2026-11-15", tags: ["reporting"],
  html: "", readingMinutes: 1, related: [], ogImage: "/images/blog/_og/p.png", source: "current",
};

test("BlogPosting uses absolute URLs and the organisation as author", () => {
  expect(blogPostingJsonLd(post)).toEqual({
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: "T",
    description: "D",
    image: "https://lidr.io/images/blog/_og/p.png",
    datePublished: "2026-11-10",
    dateModified: "2026-11-15",
    author: { "@type": "Organization", name: "Lidr.io", url: "https://lidr.io" },
    publisher: { "@type": "Organization", name: "Lidr.io", url: "https://lidr.io", logo: { "@type": "ImageObject", url: "https://lidr.io/favicon-270x270.png" } },
    mainEntityOfPage: { "@type": "WebPage", "@id": "https://lidr.io/blog/p/" },
  });
});

test("breadcrumb: Blog > Tag > Post", () => {
  const b = breadcrumbJsonLd(post, { slug: "reporting", name: "Reporting" });
  expect(b.itemListElement.map((i: { name: string }) => i.name)).toEqual(["Blog", "Reporting", "T"]);
});

test("canonical overrides the page URL", () => {
  const j = blogPostingJsonLd({ ...post, canonical: "https://example.com/orig" });
  expect(j.mainEntityOfPage).toEqual({ "@type": "WebPage", "@id": "https://example.com/orig" });
});

test("dateModified falls back to date", () => {
  expect(blogPostingJsonLd({ ...post, updated: undefined }).dateModified).toBe("2026-11-10");
});

test("absolute image URLs pass through", () => {
  expect(blogPostingJsonLd({ ...post, ogImage: "https://cdn.example.com/x.png" }).image).toBe("https://cdn.example.com/x.png");
});

test("breadcrumb without a tag has 2 items with positions and URLs", () => {
  const b = breadcrumbJsonLd(post);
  expect(b.itemListElement).toEqual([
    { "@type": "ListItem", position: 1, name: "Blog", item: "https://lidr.io/blog/" },
    { "@type": "ListItem", position: 2, name: "T", item: "https://lidr.io/blog/p/" },
  ]);
});

test("a post with an author names a Person with job title and LinkedIn", () => {
  const j = blogPostingJsonLd({ ...post, author: { slug: "jane", name: "Jane Doe", role: "Site manager", linkedin: "https://www.linkedin.com/in/jane", photo: { url: "/x.jpg", alt: "x" } } });
  expect(j.author).toEqual({ "@type": "Person", name: "Jane Doe", jobTitle: "Site manager", sameAs: ["https://www.linkedin.com/in/jane"] });
  expect(j.publisher).toMatchObject({ "@type": "Organization", name: "Lidr.io" });
});

test("an author without role or LinkedIn is a Person with just a name", () => {
  expect(blogPostingJsonLd({ ...post, author: { slug: "jane", name: "Jane Doe" } }).author).toEqual({ "@type": "Person", name: "Jane Doe" });
});

test("an author name can't close the JSON-LD script tag", () => {
  const html = jsonLd([blogPostingJsonLd({ ...post, author: { slug: "x", name: "</script><script>alert(1)</script>" } })]);
  expect(html).not.toContain("<");
  expect(JSON.parse(html)[0].author.name).toBe("</script><script>alert(1)</script>");
});
