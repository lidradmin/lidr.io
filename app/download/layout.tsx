import { applyPageSeo } from "../../lib/seo/page-seo";
import { getSeoData } from "../../lib/seo/data";

// page.tsx is a client component and can't export metadata.
export const metadata = applyPageSeo("download", {}, getSeoData());

export default function DownloadLayout({ children }: { children: React.ReactNode }) {
  return children;
}
