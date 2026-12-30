import type { ReactNode } from "react";
import { useLanguage } from "@/hooks/useLanguage";

/** Kasten mit einem Satz, wenn es nichts zu zeigen gibt. */
export function EmptyBox({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className="rounded-2xl border border-border bg-surface2/50 px-4 py-10 text-center sm:px-6">
            <p className="font-medium">{title}</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-secondary">{children}</p>
        </div>
    );
}

/** Angemeldet, aber noch ohne Affiliate-Profil. */
export function NoProfile() {
    const { t } = useLanguage();
    return (
        <EmptyBox title={t("Noch kein Affiliate-Profil", "No affiliate profile yet")}>
            {t("Für deinen Account gibt es noch kein Affiliate-Profil. Bitte melde dich bei uns.", "Your account doesn't have an affiliate profile yet. Please get in touch with us.")}
        </EmptyBox>
    );
}
