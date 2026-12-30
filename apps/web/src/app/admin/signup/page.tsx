"use client";

import { useState, useEffect, Suspense } from "react";
import { useSignUp } from "@clerk/nextjs";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import { AuthShell, authButtonClass, authLinkClass } from "@/components/admin/AuthShell";
import { useQuery, useMutation, useConvexAuth } from "convex/react";
import { api } from "@repo/backend/convex/_generated/api";
import { Id } from "@repo/backend/convex/_generated/dataModel";
import { useLanguage } from "@/hooks/useLanguage";
import { loginPath, safeTarget } from "@/lib/admin-routes";
import { clerkErrorText } from "@/lib/clerk-error";
import { convexErrorText } from "@/lib/convex/error-text";

function AdminSignUpPage() {
    const { signUp, setActive, isLoaded } = useSignUp();
    const router = useRouter();
    const searchParams = useSearchParams();
    const tokenFromUrl = searchParams.get("token");
    // Seite, die vor dem Anmelden gewünscht war (proxy.ts)
    const next = searchParams.get("next");
    const { language, t } = useLanguage();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [firstName, setFirstName] = useState("");
    const [lastName, setLastName] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [verificationCode, setVerificationCode] = useState("");
    const [pendingVerification, setPendingVerification] = useState(false);
    const [pendingInvite, setPendingInvite] = useState<{
        inviteId: Id<"user_invites">;
        name?: string;
        lastName?: string;
    } | null>(null);
    const { isAuthenticated } = useConvexAuth();

    // Token path: used when arriving via magic link
    const inviteByToken = useQuery(
        api.user_invites.queries.getByToken,
        tokenFromUrl ? { token: tokenFromUrl } : "skip"
    );

    // Email path: existing behavior, skip if a token is already in the URL
    const inviteByEmail = useQuery(
        api.user_invites.queries.getOpenInviteByEmail,
        !tokenFromUrl && email.length > 3 ? { email } : "skip"
    );

    // Unified invite reference — handleSubmit logic stays unchanged
    const invite = tokenFromUrl ? inviteByToken : inviteByEmail;

    // Pre-fill email when arriving via magic link
    useEffect(() => {
        if (inviteByToken) {
            setEmail(inviteByToken.email);
        }
    }, [inviteByToken]);

    const createUserFromInvite = useMutation(api.users.mutations.createUserFromInvite);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!isLoaded || !signUp) return;
        setError("");

        // invite === undefined means query is still loading; null means no invite found
        if (invite === null) {
            setError(t("Du wurdest nicht eingeladen. Bitte wende dich an einen Admin.", "You have not been invited. Please contact an admin."));
            return;
        }
        if (invite === undefined) {
            setError(t("Einladung wird geprüft…", "Checking your invitation…"));
            return;
        }

        if (password !== confirmPassword) {
            setError(t("Passwörter stimmen nicht überein.", "The passwords do not match."));
            return;
        }
        if (password.length < 8) {
            setError(t("Passwort muss mindestens 8 Zeichen lang sein.", "The password must be at least 8 characters long."));
            return;
        }

        setLoading(true);
        try {
            await signUp.create({
                emailAddress: email,
                password,
                firstName,
                lastName,
            });

            await signUp.prepareEmailAddressVerification({ strategy: "email_code" });

            setPendingVerification(true);
        } catch (err: unknown) {
            setError(clerkErrorText(err, language) ?? t("Die Registrierung hat nicht geklappt. Bitte versuche es noch einmal.", "Signing up did not work. Please try again."));
        } finally {
            setLoading(false);
        }
    };

    const handleVerification = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!isLoaded || !signUp) return;
        setError("");
        setLoading(true);
        // Auch für einen Status, den diese Seite nicht kennt
        const failed = t("Die Verifizierung hat nicht geklappt. Bitte versuche es noch einmal.", "Verification did not work. Please try again.");

        try {
            const result = await signUp.attemptEmailAddressVerification({
                code: verificationCode,
            });

            if (result.status === "complete") {
                await setActive!({ session: result.createdSessionId });
                // Der Convex-Client bekommt das Clerk-Token erst asynchron nach setActive.
                // createUserFromInvite hier direkt aufzurufen ist eine Race Condition
                // (Mutation kam teils unauthentifiziert an) — stattdessen im Effekt unten
                // feuern, sobald Convex die Session kennt. Loading bleibt bis dahin aktiv.
                setPendingInvite({
                    inviteId: invite!._id,
                    name: firstName || undefined,
                    lastName: lastName || undefined,
                });
                return;
            }
            setError(failed);
            setLoading(false);
        } catch (err: unknown) {
            setError(clerkErrorText(err, language, "signupCode") ?? failed);
            setLoading(false);
        }
    };

    useEffect(() => {
        if (!pendingInvite || !isAuthenticated) return;
        const inviteArgs = pendingInvite;
        setPendingInvite(null);
        (async () => {
            try {
                await createUserFromInvite(inviteArgs);
                router.push(safeTarget(next) ?? "/admin");
            } catch (err: unknown) {
                setError(convexErrorText(err, language) ?? t("Registrierung konnte nicht abgeschlossen werden. Bitte melde dich an, dann versuchen wir es noch einmal.", "Your registration could not be completed. Please log in and we will try again."));
                setLoading(false);
            }
        })();
    }, [pendingInvite, isAuthenticated, createUserFromInvite, router, next, language, t]);

    return (
        <AuthShell
            title={t("Registrierung", "Sign up")}
            footer={
                <>
                    <Link href={loginPath(next)} className={authLinkClass}>{t("Bereits registriert? Zum Login", "Already registered? Log in")}</Link>
                    <Link href="/" className={authLinkClass}>{t("Zurück zur Hauptseite", "Back to the main site")}</Link>
                </>
            }
        >
            {!pendingVerification ? (
                <form onSubmit={handleSubmit} className="space-y-6">
                    {error && (
                        <motion.div
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm"
                        >
                            {error}
                        </motion.div>
                    )}

                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <label htmlFor="firstName" className="text-sm font-medium text-secondary">
                                {t("Vorname", "First name")}
                            </label>
                            <input
                                type="text"
                                id="firstName"
                                value={firstName}
                                onChange={(e) => setFirstName(e.target.value)}
                                required
                                disabled={loading}
                                className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                                placeholder={t("Max", "Alex")}
                            />
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="lastName" className="text-sm font-medium text-secondary">
                                {t("Nachname", "Last name")}
                            </label>
                            <input
                                type="text"
                                id="lastName"
                                value={lastName}
                                onChange={(e) => setLastName(e.target.value)}
                                required
                                disabled={loading}
                                className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                                placeholder={t("Mustermann", "Smith")}
                            />
                        </div>
                    </div>

                    <div className="space-y-2">
                        <label htmlFor="email" className="text-sm font-medium text-secondary">
                            {t("E-Mail", "Email")}
                        </label>
                        <input
                            type="email"
                            id="email"
                            value={email}
                            onChange={(e) => !tokenFromUrl && setEmail(e.target.value)}
                            readOnly={!!tokenFromUrl}
                            required
                            disabled={loading}
                            className={`w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50 ${tokenFromUrl ? "opacity-70 cursor-default" : ""}`}
                            placeholder={t("deine@email.com", "you@email.com")}
                        />
                        {/* Token path feedback */}
                        {tokenFromUrl && inviteByToken === null && (
                            <p className="text-xs text-red-400">{t("Dieser Einladungslink ist ungültig oder wurde bereits verwendet.", "This invitation link is invalid or has already been used.")}</p>
                        )}
                        {tokenFromUrl && inviteByToken && (
                            <p className="text-xs text-green-400">{t("Einladung gefunden — Rolle:", "Invitation found. Role:")} {inviteByToken.role}</p>
                        )}
                        {/* Email path feedback */}
                        {!tokenFromUrl && email.length > 3 && inviteByEmail === null && (
                            <p className="text-xs text-red-400">{t("Keine Einladung für diese E-Mail gefunden.", "No invitation found for this email.")}</p>
                        )}
                        {!tokenFromUrl && email.length > 3 && inviteByEmail && (
                            <p className="text-xs text-green-400">{t("Einladung gefunden — Rolle:", "Invitation found. Role:")} {inviteByEmail.role}</p>
                        )}
                    </div>

                    <div className="space-y-2">
                        <label htmlFor="password" className="text-sm font-medium text-secondary">
                            {t("Passwort", "Password")}
                        </label>
                        <input
                            type="password"
                            id="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                            disabled={loading}
                            className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                            placeholder="••••••••"
                        />
                        <p className="text-xs text-secondary/70">{t("Mindestens 8 Zeichen", "At least 8 characters")}</p>
                    </div>

                    <div className="space-y-2">
                        <label htmlFor="confirmPassword" className="text-sm font-medium text-secondary">
                            {t("Passwort bestätigen", "Confirm password")}
                        </label>
                        <input
                            type="password"
                            id="confirmPassword"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            required
                            disabled={loading}
                            className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                            placeholder="••••••••"
                        />
                    </div>

                    <button
                        type="submit"
                        disabled={loading || !isLoaded}
                        className={authButtonClass}
                    >
                        {loading ? t("Wird registriert...", "Signing up...") : t("Registrieren", "Sign up")}
                    </button>
                </form>
            ) : (
                <form onSubmit={handleVerification} className="space-y-6">
                    {error && (
                        <motion.div
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm"
                        >
                            {error}
                        </motion.div>
                    )}

                    <div className="text-center mb-6">
                        <p className="text-secondary">
                            {t("Wir haben einen Verifizierungscode an", "We have sent a verification code to")} <strong className="text-primary">{email}</strong>{t(" gesendet.", ".")}
                        </p>
                    </div>

                    <div className="space-y-2">
                        <label htmlFor="code" className="text-sm font-medium text-secondary">
                            {t("Verifizierungscode", "Verification code")}
                        </label>
                        <input
                            type="text"
                            id="code"
                            value={verificationCode}
                            onChange={(e) => setVerificationCode(e.target.value)}
                            required
                            disabled={loading}
                            autoFocus
                            maxLength={6}
                            className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary text-center text-2xl tracking-widest font-mono focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                            placeholder="000000"
                        />
                        <p className="text-xs text-secondary/70">
                            {t("Geben Sie den 6-stelligen Code aus Ihrer E-Mail ein", "Enter the 6-digit code from your email")}
                        </p>
                    </div>

                    <button
                        type="submit"
                        disabled={loading || !isLoaded}
                        className={authButtonClass}
                    >
                        {loading ? t("Wird verifiziert...", "Verifying...") : t("Verifizieren", "Verify")}
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            setPendingVerification(false);
                            setVerificationCode("");
                            setError("");
                        }}
                        className="w-full text-sm text-accent hover:underline"
                    >
                        ← {t("Zurück zur Registrierung", "Back to sign up")}
                    </button>
                </form>
            )}
        </AuthShell>
    );
}

export default function AdminSignUpPageWrapper() {
    return (
        <Suspense fallback={null}>
            <AdminSignUpPage />
        </Suspense>
    );
}
