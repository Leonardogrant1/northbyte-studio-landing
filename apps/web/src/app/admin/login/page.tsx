"use client";

import { Suspense, useState } from "react";
import { useSignIn } from "@clerk/nextjs";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import { AuthShell, authButtonClass, authLinkClass } from "@/components/admin/AuthShell";
import { Eye, EyeOff } from "lucide-react";
import { useLanguage } from "@/hooks/useLanguage";
import { safeTarget, signupPath } from "@/lib/admin-routes";
import { clerkErrorText } from "@/lib/clerk-error";

function AdminLoginPage() {
    const { signIn, setActive, isLoaded } = useSignIn();
    const router = useRouter();
    // Seite, die vor dem Anmelden gewünscht war (proxy.ts)
    const next = useSearchParams().get("next");
    const { language, t } = useLanguage();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [code, setCode] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [needs2FA, setNeeds2FA] = useState(false);
    const [showPassword, setShowPassword] = useState(false);


    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!isLoaded || !signIn) return;
        setError("");


        setLoading(true);
        // Auch für einen Status, den diese Seite nicht kennt
        const failed = t("Die Anmeldung hat nicht geklappt. Bitte versuche es noch einmal.", "Logging in did not work. Please try again.");

        try {
            if (needs2FA) {
                const result = await signIn.attemptSecondFactor({
                    strategy: "totp",
                    code,
                });

                if (result.status === "complete") {
                    await setActive!({ session: result.createdSessionId });
                    router.push(safeTarget(next) ?? "/admin");
                } else {
                    setError(failed);
                }
            } else {
                const result = await signIn.create({
                    identifier: email,
                    password,
                });

                if (result.status === "complete") {
                    await setActive!({ session: result.createdSessionId });
                    router.push(safeTarget(next) ?? "/admin");
                } else if (result.status === "needs_second_factor") {
                    setNeeds2FA(true);
                } else {
                    setError(failed);
                }
            }
        } catch (err: unknown) {
            setError(clerkErrorText(err, language) ?? failed);
        } finally {
            setLoading(false);
        }
    };

    return (
        <AuthShell
            title={t("Admin Login", "Admin login")}
            footer={
                <>
                    <Link href={signupPath(next)} className={authLinkClass}>{t("Noch kein Account? Registrieren", "No account yet? Sign up")}</Link>
                    <Link href="/" className={authLinkClass}>{t("Zurück zur Hauptseite", "Back to the main site")}</Link>
                </>
            }
        >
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

                {!needs2FA ? (
                    <>
                        <div className="space-y-2">
                            <label htmlFor="email" className="text-sm font-medium text-secondary">
                                {t("E-Mail", "Email")}
                            </label>
                            <input
                                type="email"
                                id="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                required
                                disabled={loading}
                                className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                                placeholder={t("deine@email.com", "you@email.com")}
                            />
                        </div>

                        <div className="space-y-2">
                            <label htmlFor="password" className="text-sm font-medium text-secondary">
                                {t("Passwort", "Password")}
                            </label>
                            <div className="relative">
                                <input
                                    type={showPassword ? "text" : "password"}
                                    id="password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    required
                                    disabled={loading}
                                    className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 pr-12 text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                                    placeholder="••••••••"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(v => !v)}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary hover:text-primary transition-colors"
                                    tabIndex={-1}
                                >
                                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                                </button>
                            </div>
                        </div>
                    </>
                ) : (
                    <div className="space-y-2">
                        <label htmlFor="code" className="text-sm font-medium text-secondary">
                            {t("2FA-Code", "2FA code")}
                        </label>
                        <input
                            type="text"
                            id="code"
                            value={code}
                            onChange={(e) => setCode(e.target.value)}
                            required
                            disabled={loading}
                            autoFocus
                            maxLength={6}
                            className="w-full bg-surface2 border border-border rounded-xl px-4 py-3 text-primary text-center text-2xl tracking-widest font-mono focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                            placeholder="000000"
                        />
                        <p className="text-xs text-secondary/70">
                            {t("Geben Sie den 6-stelligen Code aus Ihrer Authenticator-App ein", "Enter the 6-digit code from your authenticator app")}
                        </p>
                        <button
                            type="button"
                            onClick={() => {
                                setNeeds2FA(false);
                                setCode("");
                                setError("");
                            }}
                            className="text-sm text-accent hover:underline"
                        >
                            ← {t("Zurück zum Login", "Back to login")}
                        </button>
                    </div>
                )}

                <button
                    type="submit"
                    disabled={loading || !isLoaded}
                    className={authButtonClass}
                >
                    {loading
                        ? (needs2FA ? t("Wird verifiziert...", "Verifying...") : t("Wird angemeldet...", "Logging in..."))
                        : (needs2FA ? t("Code verifizieren", "Verify code") : t("Anmelden", "Log in"))}
                </button>
            </form>
        </AuthShell>
    );
}

export default function AdminLoginPageWrapper() {
    return (
        <Suspense fallback={null}>
            <AdminLoginPage />
        </Suspense>
    );
}
