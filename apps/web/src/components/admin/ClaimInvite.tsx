"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SignOutButton, useUser } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { api } from "@repo/backend/convex/_generated/api";
import type { Id } from "@repo/backend/convex/_generated/dataModel";
import { useLanguage } from "@/hooks/useLanguage";
import { claimView, type ClaimFailure } from "@/lib/claim-invite";

const buttonClass = "rounded-xl px-5 py-3 font-semibold transition-opacity hover:opacity-90";

/**
 * Angemeldet, aber noch ohne Rolle: nimmt die offene Einladung an, sonst "Kein Zugang". Wie ClaimInvite in der App.
 * Danach gibt es den User, und RoleGuard zeigt die gewünschte Seite oder die Startseite der Rolle.
 * Ob die Einladung zu dieser Person gehört, prüft allein der Server.
 */
export function ClaimInvite() {
    const { t, language } = useLanguage();
    const { user, isLoaded } = useUser();
    const email = user?.primaryEmailAddress?.emailAddress;
    const invite = useQuery(api.user_invites.queries.getOpenInviteByEmail, email ? { email } : "skip");
    const accept = useMutation(api.users.mutations.createUserFromInvite);
    const [failure, setFailure] = useState<ClaimFailure | null>(null);
    // Jede Einladung nur einmal, auch wenn der Effekt im Strict Mode zweimal läuft
    const started = useRef<string | null>(null);

    const inviteId = invite?._id;
    const name = user?.firstName ?? undefined;
    const lastName = user?.lastName ?? undefined;
    const claim = useCallback((id: Id<"user_invites">) => {
        setFailure(null);
        accept({ inviteId: id, name, lastName, onlyNew: true }).catch((error: unknown) => setFailure({ inviteId: id, error }));
    }, [accept, name, lastName]);

    useEffect(() => {
        if (!inviteId || started.current === inviteId) return;
        started.current = inviteId;
        claim(inviteId);
    }, [inviteId, claim]);

    const view = claimView({ isLoaded, email, invite, failure, language });
    if (view.state === "loading") {
        return (
            <div role="status" className="mx-auto max-w-md py-16 text-center text-secondary">
                <span aria-hidden className="mx-auto block h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
                <p className={view.isClaiming ? "mt-4" : "sr-only"}>
                    {view.isClaiming ? t("Deine Einladung wird angenommen…", "Accepting your invitation…") : t("Wird geladen…", "Loading…")}
                </p>
            </div>
        );
    }

    const canRetry = view.state === "failed" && view.canRetry;
    return (
        <div className="mx-auto max-w-md py-16 text-center">
            <h1 className="text-2xl font-bold">{view.state === "failed" ? t("Einladung nicht angenommen", "Invitation not accepted") : t("Kein Zugang", "No access")}</h1>
            <p role={view.state === "failed" ? "alert" : undefined} className="mt-2 text-secondary">
                {view.state === "failed" ? view.text : t("Für diesen Account gibt es keine Einladung. Bitte wende dich an einen Admin.", "There is no invitation for this account. Please contact an admin.")}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
                {canRetry && inviteId && (
                    <button type="button" onClick={() => claim(inviteId)} className={`${buttonClass} bg-accent text-background`}>{t("Erneut versuchen", "Try again")}</button>
                )}
                <SignOutButton redirectUrl="/admin/login">
                    <button className={`${buttonClass} ${canRetry ? "border border-border" : "bg-accent text-background"}`}>{t("Abmelden", "Log out")}</button>
                </SignOutButton>
            </div>
        </div>
    );
}
