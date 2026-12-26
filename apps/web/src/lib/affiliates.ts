import type { Id } from "@repo/backend/convex/_generated/dataModel";

export type CommissionType = "percentage" | "fixed" | "flat";

export interface AffiliateRow {
    appIds: Id<"apps">[];
    profileId: Id<"affiliate_profiles">;
    name: string;
    email: string | null;
    affiliateCode: string;
    commissionType: CommissionType;
    commissionAmount: number;
    commissionOnRenewals: boolean;
    isActive: boolean;
    isStandalone: boolean;
    stats: {
        earned: number | null;
        revenue: number;
        proceeds: number;
        net: number;
        linkViews: number;
        storeClicks: number;
        clickThroughRate: number;
        referredUsers: number;
        activeTrials: number;
        convertedUsers: number;
        renewals: number;
        hasRenewals: boolean;
        conversionRate: number;
        trialConversionRate: number;
        cancelRate: number;
        refundRate: number;
    };
}

export function formatUsd(amount: number) {
    return `${amount < 0 ? "-" : ""}$${Math.abs(amount).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatAmount(type: CommissionType, amount: number) {
    if (type === "percentage") return `${amount}%`;
    return `$${amount}`;
}

export function typeLabel(type: CommissionType) {
    if (type === "percentage") return "Provision (%)";
    if (type === "fixed") return "Fix pro Conversion";
    return "Pauschale";
}
