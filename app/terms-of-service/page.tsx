import { pageMetadata } from "../../lib/seo/data";
import { LegalLayout } from "../../components/LegalLayout/LegalLayout";
import { TermsOfServiceContent } from "../../content/legal/terms-of-service";

export const metadata = pageMetadata("terms");

export default function TermsOfService() {
  return (
    <LegalLayout title="Terms of Service">
      <TermsOfServiceContent />
    </LegalLayout>
  );
}
