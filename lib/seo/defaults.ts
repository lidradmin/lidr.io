import type { Metadata } from "next";
import { displayedTitle, type PageKey } from "./rules";

/** The site-wide title and description (app/layout.tsx); pages without their own text use these. */
export const SITE_TITLE = "Lidr.io — Construction Photo Documentation & Reporting";
export const SITE_DESCRIPTION =
  "Lidr.io helps construction teams capture, organise, and report on site photos with GPS tagging, annotations, and one-click PDF reports.";

/** The site-wide share defaults (app/layout.tsx). A page without its own openGraph inherits these. */
export const SITE_OPEN_GRAPH = {
  siteName: "Lidr.io",
  locale: "en_US",
  images: [
    {
      url: "https://lidr.io/images/Group-198.webp",
      width: 2962,
      height: 4320,
      alt: "Lidr.io app screenshot",
    },
  ],
} satisfies NonNullable<Metadata["openGraph"]>;

/**
 * Each static page's metadata as it was before SEO overrides existed (copied
 * verbatim from app/<page>/page.tsx). Editors override fields from the admin
 * portal; these stay the defaults. Changing text here changes the live site.
 */
export const PAGE_METADATA: Record<Exclude<PageKey, "blog" | "download">, Metadata> = {
  home: {
    title: "Smart, Scalable Solutions to Simplify Your Workflow | LIDR.IO",
    description:
      "LIDR.io streamlines your workflow with smart, secure, and scalable solutions. Discover tools designed to simplify data management, enhance collaboration, and drive productivity—tailored for businesses of all sizes.",
    alternates: { canonical: "https://lidr.io/" },
    openGraph: {
      title: "Smart, Scalable Solutions to Simplify Your Workflow | LIDR.IO",
      description:
        "LIDR.io streamlines your workflow with smart, secure, and scalable solutions. Discover tools designed to simplify data management, enhance collaboration, and drive productivity—tailored for businesses of all sizes.",
      url: "https://lidr.io/",
      siteName: "Lidr.io",
      locale: "en_US",
      type: "website",
    },
  },
  about: {
    title: "About",
    description:
      "Built by builders — learn how Lidr.io helps construction teams capture, organise, and transform site documentation into professional records.",
    alternates: { canonical: "https://lidr.io/about/" },
    openGraph: {
      title: "About - Lidr.io",
      description:
        "Built by builders — learn how Lidr.io helps construction teams capture, organise, and transform site documentation into professional records.",
      url: "https://lidr.io/about/",
      type: "article",
    },
  },
  features: {
    title: "Features",
    description:
      "Photo capture, GPS tagging, image annotations, one-click PDF reports, team collaboration, AI assistance, and secure cloud storage — all in one platform.",
    alternates: { canonical: "https://lidr.io/features/" },
    openGraph: {
      title: "Features - Lidr.io",
      description:
        "Photo capture, GPS tagging, image annotations, one-click PDF reports, team collaboration, AI assistance, and secure cloud storage — all in one platform.",
      url: "https://lidr.io/features/",
      type: "article",
    },
  },
  pricing: {
    title: "Pricing",
    description:
      "Simple, transparent pricing for construction teams of every size. Start with a 14-day free trial — no credit card required.",
    alternates: { canonical: "https://lidr.io/pricing/" },
    openGraph: {
      title: "Pricing - Lidr.io",
      description:
        "Simple, transparent pricing for construction teams of every size. Start with a 14-day free trial — no credit card required.",
      url: "https://lidr.io/pricing/",
      type: "article",
    },
  },
  contact: {
    title: "Contact Us",
    description:
      "Get in touch with the Lidr.io team — we're here to help with questions, demos, and support for your construction documentation needs.",
    alternates: { canonical: "https://lidr.io/contact-us/" },
    openGraph: {
      title: "Contact Us - Lidr.io",
      description: "Contact Us",
      url: "https://lidr.io/contact-us/",
      type: "article",
    },
  },
  privacy: {
    title: "Lidr Privacy Policy - How We Protect Your Data",
    description:
      "Lidr privacy policy. How we collect, use, and protect your photos, location data, and account information. EU-hosted, GDPR compliant.",
    alternates: { canonical: "https://lidr.io/privacy-policy/" },
    openGraph: {
      title: "Lidr Privacy Policy - How We Protect Your Data",
      description:
        "Lidr privacy policy. How we collect, use, and protect your photos, location data, and account information. EU-hosted, GDPR compliant.",
      url: "https://lidr.io/privacy-policy/",
      siteName: "Lidr.io",
      locale: "en_US",
      type: "article",
    },
  },
  gdpr: {
    title: "GDPR Policy",
    description:
      "How Lidr.io complies with the General Data Protection Regulation — your rights, our data processing practices, and how to contact our DPO.",
    alternates: { canonical: "https://lidr.io/gdpr-policy/" },
    openGraph: {
      title: "GDPR Policy - Lidr.io",
      url: "https://lidr.io/gdpr-policy/",
      type: "article",
    },
  },
  terms: {
    title: "Lidr Terms of Service - User Agreement and Policies",
    description:
      "Lidr terms of service. Covers subscriptions, data backups, user content ownership, liability limitations, and your rights.",
    alternates: { canonical: "https://lidr.io/terms-of-service/" },
    openGraph: {
      title: "Lidr Terms of Service - User Agreement and Policies",
      description:
        "Lidr terms of service. Covers subscriptions, data backups, user content ownership, liability limitations, and your rights.",
      url: "https://lidr.io/terms-of-service/",
      siteName: "Lidr.io",
      locale: "en_US",
      type: "article",
    },
  },
  "fair-use": {
    title: "Fair Use Policy",
    description:
      "Lidr.io fair use policy — guidelines for responsible use of our construction documentation platform and storage resources.",
    alternates: { canonical: "https://lidr.io/fair-use-policy/" },
    openGraph: {
      title: "Fair Use Policy - Lidr.io",
      url: "https://lidr.io/fair-use-policy/",
      type: "article",
    },
  },
  complaints: {
    title: "Complaints Policy",
    description:
      "How to raise a complaint with Lidr.io — our process for handling feedback, escalation steps, and resolution timelines.",
    alternates: { canonical: "https://lidr.io/complaints-policy/" },
    openGraph: {
      title: "Complaints Policy - Lidr.io",
      url: "https://lidr.io/complaints-policy/",
      type: "article",
    },
  },
  "delete-account": {
    title: "Delete Account",
    description:
      "Request deletion of your Lidr.io account and all associated data.",
    alternates: { canonical: "https://lidr.io/delete-account/" },
    openGraph: {
      title: "Delete Account - Lidr.io",
      description: "Request deletion of your Lidr.io account.",
      url: "https://lidr.io/delete-account/",
      type: "website",
    },
  },
};

export const BLOG_TITLE = "Blog: Site Photo and Reporting Guides";
export const BLOG_DESCRIPTION = "Practical guides for construction teams on capturing, organising and reporting site photos.";

/** Default title/description per page, for editor hints and the SEO report. */
export function defaultText(key: PageKey): { title: string | null; description: string | null } {
  if (key === "blog") return { title: BLOG_TITLE, description: BLOG_DESCRIPTION };
  if (key === "download") return { title: null, description: null }; // uses the site-wide default title
  const m = PAGE_METADATA[key];
  return { title: typeof m.title === "string" ? m.title : null, description: m.description ?? null };
}

/** What Google is shown today for a page with no SEO override: the title as displayed (suffix rule applied) and the description. Used by the editor preview. */
export function currentGoogleText(key: PageKey): { title: string; description: string } {
  const d = defaultText(key);
  return { title: d.title ? displayedTitle(d.title, key === "home") : SITE_TITLE, description: d.description ?? SITE_DESCRIPTION };
}
