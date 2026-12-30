import { pageMetadata } from "../../lib/seo/data";
import { LegalLayout } from "../../components/LegalLayout/LegalLayout";
import { ComplaintsPolicyContent } from "../../content/legal/complaints-policy";

export const metadata = pageMetadata("complaints");

export default function ComplaintsPolicy() {
  return (
    <LegalLayout title="Complaints Policy">
      <ComplaintsPolicyContent />
    </LegalLayout>
  );
}
