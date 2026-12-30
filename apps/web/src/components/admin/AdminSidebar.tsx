"use client";

import Link from "next/link";
import { usePathname, useParams, useSearchParams } from "next/navigation";
import { BarChart2, Bug, Lightbulb, AppWindow, Image, FlaskConical, FileEdit, Users, AtSign, Bot, LayoutList, TrendingUp, LayoutDashboard, Headphones, UserCheck, Percent, Wallet, FileText, Settings } from "lucide-react";
import { Suspense } from "react";
import { useAffiliateData } from "@/components/affiliate/AffiliateData";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useLanguage } from "@/hooks/useLanguage";

function AdminSidebarInner({ onNavigate }: { onNavigate: () => void }) {
    const pathname = usePathname();
    const params = useParams();
    const searchParams = useSearchParams();
    const user = useCurrentUser();
    const { t } = useLanguage();
    const { newDocuments, dataMissing } = useAffiliateData();

    const appIdFromRoute = params?.appId as string | undefined;
    const appIdFromQuery = searchParams.get("app");
    const currentAppId = appIdFromRoute || appIdFromQuery;
    const appQuery = currentAppId ? `?app=${currentAppId}` : "";

    const isAdmin = user?.type === "admin";
    const isAffiliate = user?.type === "affiliate";
    const isCreator = user?.type === "creator";
    const isSupport = user?.type === "support";

    const allTabs = [
        {
            label: "Analytics",
            icon: BarChart2,
            href: `/admin${appQuery}`,
            isActive: pathname === "/admin",
            adminOnly: true,
            affiliateOnly: false,
            creatorOnly: false,
        },
        {
            label: "Bugs",
            icon: Bug,
            href: `/admin/bugs${appQuery}`,
            isActive: pathname === "/admin/bugs",
            adminOnly: true,
            affiliateOnly: false,
            creatorOnly: false,
        },
        {
            label: "Features",
            icon: Lightbulb,
            href: `/admin/features${appQuery}`,
            isActive: pathname === "/admin/features",
            adminOnly: true,
            affiliateOnly: false,
            creatorOnly: false,
        },
        {
            label: "Apps",
            icon: AppWindow,
            href: `/admin/apps${appQuery}`,
            isActive: pathname === "/admin/apps",
            adminOnly: true,
            affiliateOnly: false,
            creatorOnly: false,
        },
        {
            label: "Applications",
            icon: UserCheck,
            href: `/admin/creator-applications${appQuery}`,
            isActive: pathname === "/admin/creator-applications",
            adminOnly: true,
            affiliateOnly: false,
            creatorOnly: false,
        },
        {
            label: "Media",
            icon: Image,
            href: "/admin/media",
            isActive: pathname === "/admin/media",
            adminOnly: false,
            affiliateOnly: false,
            creatorOnly: false,
        },
        {
            label: "AI-Lab",
            icon: FlaskConical,
            href: "/admin/ai-lab",
            isActive: pathname === "/admin/ai-lab",
            adminOnly: false,
            affiliateOnly: false,
            creatorOnly: false,
        },
        {
            label: "Post Content",
            icon: FileEdit,
            href: "/admin/post-content",
            isActive: pathname === "/admin/post-content",
            adminOnly: false,
            affiliateOnly: false,
            creatorOnly: false,
        },
        {
            label: "Contents",
            icon: LayoutList,
            href: "/admin/contents",
            isActive: pathname === "/admin/contents",
            adminOnly: false,
            affiliateOnly: false,
            creatorOnly: false,
        },
        {
            label: "Social Accounts",
            icon: AtSign,
            href: "/admin/social-accounts",
            isActive: pathname === "/admin/social-accounts",
            adminOnly: true,
            affiliateOnly: false,
            creatorOnly: false,
        },
        {
            label: "AI Avatars",
            icon: Bot,
            href: "/admin/ai-avatars",
            isActive: pathname === "/admin/ai-avatars",
            adminOnly: true,
            affiliateOnly: false,
            creatorOnly: false,
        },
        {
            label: "User & Roles",
            icon: Users,
            href: "/admin/users",
            isActive: pathname === "/admin/users",
            adminOnly: true,
            affiliateOnly: false,
            creatorOnly: false,
        },
        {
            label: "Affiliates",
            icon: Percent,
            href: "/admin/affiliates",
            isActive: pathname === "/admin/affiliates",
            adminOnly: true,
            affiliateOnly: false,
            creatorOnly: false,
        },
        {
            label: "Payments",
            icon: Wallet,
            href: "/admin/payments",
            isActive: pathname === "/admin/payments",
            adminOnly: true,
            affiliateOnly: false,
            creatorOnly: false,
        },
        {
            label: "Dashboard",
            icon: TrendingUp,
            href: "/admin/affiliate",
            isActive: pathname === "/admin/affiliate",
            adminOnly: false,
            affiliateOnly: true,
            creatorOnly: false,
        },
        {
            label: t("Dokumente", "Documents"),
            icon: FileText,
            href: "/admin/affiliate/documents",
            isActive: pathname === "/admin/affiliate/documents",
            adminOnly: false,
            affiliateOnly: true,
            creatorOnly: false,
            badge: newDocuments > 0 && (
                <span className="ml-auto rounded-full bg-accent px-2 text-xs font-bold leading-5 text-background">
                    <span aria-hidden>{newDocuments}</span>
                    <span className="sr-only">{newDocuments === 1 ? t("1 neues Dokument", "1 new document") : `${newDocuments} ${t("neue Dokumente", "new documents")}`}</span>
                </span>
            ),
        },
        {
            label: t("Einstellungen", "Settings"),
            icon: Settings,
            href: "/admin/affiliate/settings",
            isActive: pathname === "/admin/affiliate/settings",
            adminOnly: false,
            affiliateOnly: true,
            creatorOnly: false,
            badge: dataMissing && (
                <span className="ml-auto">
                    <span aria-hidden className="block h-2.5 w-2.5 rounded-full bg-amber-400" />
                    <span className="sr-only">{t("Abrechnungsdaten fehlen", "Billing details missing")}</span>
                </span>
            ),
        },
        {
            label: "Dashboard",
            icon: LayoutDashboard,
            href: "/admin/creator-dashboard",
            isActive: pathname === "/admin/creator-dashboard",
            adminOnly: false,
            affiliateOnly: false,
            creatorOnly: true,
        },
        {
            label: "Support",
            icon: Headphones,
            href: "/admin/support",
            isActive: pathname === "/admin/support",
            adminOnly: false,
            affiliateOnly: false,
            creatorOnly: false,
        },
    ];

    const tabs = allTabs.filter((tab) => {
        if (user === undefined || user === null) return false;
        if (isAffiliate) return tab.affiliateOnly === true;
        if (isCreator) {
            if (tab.href === "/admin/support") return false;
            if (tab.href === "/admin/ai-lab" && user?.aiLabVisible !== true) return false;
            return !tab.adminOnly && !tab.affiliateOnly;
        }
        if (isSupport) return tab.href === "/admin/support";
        if (isAdmin) return !tab.affiliateOnly && !tab.creatorOnly;
        return false;
    });

    return (
        <nav className="space-y-1">
            {tabs.map(({ label, icon: Icon, href, isActive, badge }) => (
                <Link
                    key={href}
                    href={href}
                    onClick={onNavigate}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-xl px-4 py-3 font-semibold transition-colors lg:py-2.5 ${
                        isActive
                            ? "bg-white text-[#052a63]"
                            : "text-secondary hover:bg-surface2 hover:text-primary"
                    }`}
                >
                    <Icon size={18} />
                    <span>{label}</span>
                    {badge}
                </Link>
            ))}
        </nav>
    );
}

export function AdminSidebar({ onNavigate }: { onNavigate: () => void }) {
    return (
        <Suspense fallback={null}>
            <AdminSidebarInner onNavigate={onNavigate} />
        </Suspense>
    );
}
