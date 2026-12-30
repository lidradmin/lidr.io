import type { MetadataRoute } from "next";
import { getSeoData } from "../lib/seo/data";
import { robotsRules } from "../lib/seo/site";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: robotsRules(getSeoData()),
    sitemap: "https://lidr.io/sitemap.xml",
  };
}
