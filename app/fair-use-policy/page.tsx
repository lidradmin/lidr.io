import { pageMetadata } from "../../lib/seo/data";
import { LegalLayout } from "../../components/LegalLayout/LegalLayout";
import { FairUsePolicyContent } from "../../content/legal/fair-use-policy";

export const metadata = pageMetadata("fair-use");

export default function FairUsePolicy() {
  return (
    <LegalLayout title="Fair Use Policy">
      <FairUsePolicyContent />
    </LegalLayout>
  );
}
