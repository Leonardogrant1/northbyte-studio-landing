"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useConvexAuth } from "convex/react";
import { AffiliateDataProvider } from "@/components/affiliate/AffiliateData";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { LanguageContext, useBrowserLanguage, useDocumentLanguage } from "@/hooks/useLanguage";
import { isAffiliateRoute } from "@/lib/admin-routes";
import { AdminHeader } from "./AdminHeader";
import { AdminSidebar } from "./AdminSidebar";

/** Kopfzeile, Navigation und Inhalt. Unter lg liegt die Navigation in einem ausklappbaren Menü. */
export function AdminShell({ children }: { children: ReactNode }) {
    const [menuOpen, setMenuOpen] = useState(false);
    const pathname = usePathname();
    const user = useCurrentUser();
    const { isAuthenticated } = useConvexAuth();
    const isAffiliate = user?.type === "affiliate";
    // Angemeldet, aber ohne Rolle: RoleGuard nimmt eine offene Einladung an oder zeigt "Kein Zugang"
    const isUninvited = isAuthenticated && user === null;
    // Affiliates und Leute ohne Einladung sehen die Sprache ihres Browsers, alle anderen Deutsch
    const browserLanguage = useBrowserLanguage();
    const language = isAffiliate || isUninvited ? browserLanguage : "de";
    useDocumentLanguage(isAffiliate || isUninvited ? language : null);
    // Erst mit dem User steht die Sprache fest, sonst blitzt für englische Affiliates Deutsch auf
    const isWaiting = isAffiliateRoute(pathname) && !user && !isUninvited;

    useEffect(() => setMenuOpen(false), [pathname]);

    useEffect(() => {
        if (!menuOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") setMenuOpen(false);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [menuOpen]);

    return (
        <LanguageContext value={language}>
            {/* Admins können die Affiliate-Seiten auch öffnen; alle anderen laden hier nichts */}
            <AffiliateDataProvider enabled={isAffiliate || (user?.type === "admin" && isAffiliateRoute(pathname))}>
                <AdminHeader menuOpen={menuOpen} onToggleMenu={() => setMenuOpen((o) => !o)} />
                <div className="flex">
                    {menuOpen && (
                        <div aria-hidden onClick={() => setMenuOpen(false)} className="fixed inset-0 top-16 z-30 bg-black/60 lg:hidden" />
                    )}
                    <aside
                        id="admin-nav"
                        className={`fixed bottom-0 left-0 top-16 z-40 w-72 max-w-[85vw] shrink-0 overflow-y-auto overscroll-contain border-r border-border bg-surface p-4 transition-[transform,visibility] duration-200 motion-reduce:transition-none lg:visible lg:sticky lg:h-[calc(100svh-4rem)] lg:w-60 lg:translate-x-0 ${
                            menuOpen ? "visible translate-x-0" : "invisible -translate-x-full"
                        }`}
                    >
                        <AdminSidebar onNavigate={() => setMenuOpen(false)} />
                    </aside>
                    <main className="min-w-0 flex-1 px-4 py-6 sm:p-8">
                        {isWaiting ? <span aria-hidden className="mx-auto mt-16 block h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" /> : children}
                    </main>
                </div>
            </AffiliateDataProvider>
        </LanguageContext>
    );
}
