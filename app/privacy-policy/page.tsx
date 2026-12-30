import { pageMetadata } from "../../lib/seo/data";
import { LegalLayout } from "../../components/LegalLayout/LegalLayout";
import { PrivacyPolicyContent } from "../../content/legal/privacy-policy";

export const metadata = pageMetadata("privacy");

export default function PrivacyPolicy() {
  return (
    <LegalLayout title="Privacy Policy">
      <PrivacyPolicyContent />
    </LegalLayout>
  );
}
