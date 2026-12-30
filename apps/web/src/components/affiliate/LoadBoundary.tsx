"use client";

import { Component, type ReactNode } from "react";
import { useLanguage } from "@/hooks/useLanguage";

/** Fängt Fehler von useQuery ab, damit nur dieser Bereich ausfällt und nicht die ganze Seite. */
export class LoadBoundary extends Component<{ message: string; children: ReactNode }, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    render() {
        if (!this.state.failed) return this.props.children;
        return <LoadError message={this.props.message} onRetry={() => this.setState({ failed: false })} />;
    }
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
    const { t } = useLanguage();
    return (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-surface2/50 p-4 sm:p-6">
            <p>{message}</p>
            <button
                type="button"
                onClick={onRetry}
                className="min-h-11 rounded-xl bg-accent/10 px-4 text-sm font-medium text-accent transition-colors hover:bg-accent/20"
            >
                {t("Erneut versuchen", "Try again")}
            </button>
        </div>
    );
}

/** Ladeanzeige; ohne Verbindung ein Satz statt eines endlosen Kreises. */
export function Loading({ offline }: { offline: boolean }) {
    const { t } = useLanguage();
    return (
        <div role="status" className="flex min-h-24 items-center justify-center text-center text-sm text-secondary">
            {offline ? (
                t("Keine Verbindung. Wir laden weiter, sobald du online bist.", "No connection. Loading continues as soon as you are online.")
            ) : (
                <>
                    <span aria-hidden className="h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
                    <span className="sr-only">{t("Wird geladen", "Loading")}</span>
                </>
            )}
        </div>
    );
}
