import { Suspense } from "react";
import { PaymentsPage } from "@/components/admin/payments/PaymentsPage";

export default function Page() {
    // useSearchParams braucht beim Bauen eine Suspense-Grenze
    return (
        <Suspense>
            <PaymentsPage />
        </Suspense>
    );
}
