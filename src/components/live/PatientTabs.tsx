import Link from "next/link";
import { Building2, ClipboardList } from "lucide-react";

export default function PatientTabs({
  care = false,
  hindi = false,
}: {
  care?: boolean;
  hindi?: boolean;
}) {
  return (
    <nav aria-label="Patient account" className="patient-tabs">
      <Link href="/welcome/queue" aria-current={!care ? "page" : undefined}>
        <Building2 size={18} aria-hidden />
        {hindi ? "मेरे क्लिनिक" : "My clinics"}
      </Link>
      <Link
        href="/welcome/patient?care=1"
        aria-current={care ? "page" : undefined}
      >
        <ClipboardList size={18} aria-hidden />
        {hindi ? "मेरी देखभाल" : "Care plan"}
      </Link>
    </nav>
  );
}
