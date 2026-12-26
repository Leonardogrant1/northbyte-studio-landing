"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AdminHeader } from "./AdminHeader";
import { AdminSidebar } from "./AdminSidebar";

/** Kopfzeile, Navigation und Inhalt. Unter lg liegt die Navigation in einem ausklappbaren Menü. */
export function AdminShell({ children }: { children: ReactNode }) {
    const [menuOpen, setMenuOpen] = useState(false);
    const pathname = usePathname();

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
        <>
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
                <main className="min-w-0 flex-1 px-4 py-6 sm:p-8">{children}</main>
            </div>
        </>
    );
}
