"use client";

import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useLanguage } from "@/hooks/useLanguage";
import { leavingFailed } from "@/hooks/useUnsavedWarning";
import { useClerk, useUser } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { LogOut, Menu, X } from "lucide-react";

interface AdminHeaderProps {
    menuOpen?: boolean;
    /** Ohne Handler (Seiten ohne Navigation) entfällt der Menü-Button */
    onToggleMenu?: () => void;
}

export function AdminHeader({ menuOpen, onToggleMenu }: AdminHeaderProps) {
    const currentUser = useCurrentUser();
    const { t } = useLanguage();
    const { user: clerkUser } = useUser();
    const { signOut } = useClerk();
    const router = useRouter();

    const email = currentUser?.email ?? clerkUser?.primaryEmailAddress?.emailAddress;

    const handleLogout = async () => {
        try {
            await signOut();
        } catch (err) {
            leavingFailed();
            throw err;
        }
        router.push("/");
    };

    return (
        <header className="sticky top-0 z-40 flex h-16 items-center gap-2 border-b-[3px] border-[#0d8dfd] bg-[#052a63] px-4 sm:px-8 lg:px-6">
            {onToggleMenu && <button
                onClick={onToggleMenu}
                aria-label={menuOpen ? t("Menü schließen", "Close menu") : t("Menü öffnen", "Open menu")}
                aria-expanded={menuOpen}
                aria-controls="admin-nav"
                className="-ml-2.5 rounded-xl p-2.5 text-white transition-colors hover:bg-white/10 lg:hidden"
            >
                {menuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>}
            <Link href="/admin" className="transition-opacity hover:opacity-80">
                <Image src="/logo.svg" alt="NorthByte Studio Admin" width={180} height={60} priority className="h-8 w-auto" />
            </Link>
            {email && (
                <div className="ml-auto flex min-w-0 items-center gap-2">
                    <span className="hidden truncate text-sm text-white/85 sm:block">{email}</span>
                    <button
                        onClick={handleLogout}
                        data-leaves-page
                        className="flex items-center gap-2 rounded-xl p-2.5 text-white transition-colors hover:bg-white/10 sm:px-3"
                        title={t("Abmelden", "Log out")}
                        aria-label={t("Abmelden", "Log out")}
                    >
                        <LogOut size={18} />
                        {/* In beiden Sprachen gleich: steht schon da, bevor der User und damit die Sprache geladen ist */}
                        <span className="hidden text-sm font-semibold sm:inline">Logout</span>
                    </button>
                </div>
            )}
        </header>
    );
}
