import { pageMetadata } from "../../lib/seo/data";
import { LegalLayout } from "../../components/LegalLayout/LegalLayout";
import { GdprPolicyContent } from "../../content/legal/gdpr-policy";

export const metadata = pageMetadata("gdpr");

export default function GdprPolicy() {
  return (
    <LegalLayout title="GDPR Policy">
      <GdprPolicyContent />
    </LegalLayout>
  );
}
