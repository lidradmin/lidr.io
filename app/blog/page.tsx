import type { Metadata } from "next";
import { BlogIndex } from "../../components/blog/BlogIndex";
import { getPosts, getTags, hasPosts } from "../../lib/blog/data";
import { pageCount, pageSlice } from "../../lib/blog/paginate";
import { getSeoData } from "../../lib/seo/data";
import { BLOG_DESCRIPTION, BLOG_TITLE } from "../../lib/seo/defaults";
import { applyPageSeo } from "../../lib/seo/page-seo";
import { blogOpenGraph, blogTwitter, RSS_URL } from "../../lib/blog/seo";

export const metadata: Metadata = applyPageSeo("blog", {
  title: BLOG_TITLE,
  description: BLOG_DESCRIPTION,
  alternates: {
    canonical: "https://lidr.io/blog/",
    types: { "application/rss+xml": RSS_URL },
  },
  openGraph: blogOpenGraph({ title: BLOG_TITLE, description: BLOG_DESCRIPTION, url: "https://lidr.io/blog/" }),
  twitter: blogTwitter(BLOG_TITLE, BLOG_DESCRIPTION),
  // An empty blog shouldn't be indexed.
  robots: hasPosts() ? undefined : { index: false, follow: true },
}, getSeoData());

export default function BlogPage() {
  const posts = getPosts();
  const { featured, items } = pageSlice(posts, 1);
  return (
    <BlogIndex
      heading="Blog"
      intro="Guides for site teams on photo records and reporting."
      tags={getTags()}
      featured={featured}
      posts={items}
      page={1}
      totalPages={pageCount(posts.length)}
    />
  );
}
