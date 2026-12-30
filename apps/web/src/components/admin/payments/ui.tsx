"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, CircleAlert, Copy, TriangleAlert } from "lucide-react";
import type { Tone } from "@/lib/admin-payments";

const BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm transition disabled:cursor-not-allowed disabled:opacity-50";
export const PRIMARY = `${BUTTON} bg-accent font-semibold text-background hover:opacity-90`;
export const SECONDARY = `${BUTTON} bg-accent/10 font-medium text-accent hover:bg-accent/20`;
export const DANGER = `${BUTTON} bg-red-500/15 font-medium text-red-300 hover:bg-red-500/25`;
export const QUIET = `${BUTTON} font-medium text-secondary hover:bg-surface2 hover:text-primary`;
export const CARD = "rounded-2xl border border-border bg-surface2/50 p-4 sm:p-6";
export const INPUT =
    "w-full rounded-xl border bg-surface2 px-4 py-3 text-primary transition-all focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-50";

const TONES: Record<Tone, [dot: string, text: string]> = {
    draft: ["bg-orange-400", "text-orange-300"],
    pending: ["bg-amber-400", "text-amber-300"],
    paid: ["bg-green-400", "text-green-300"],
    cancelled: ["bg-secondary", "text-secondary"],
};

export function Status({ tone, label }: { tone: Tone; label: string }) {
    return (
        <span className={`inline-flex items-baseline gap-2 text-sm font-medium ${TONES[tone][1]}`}>
            <span aria-hidden className={`h-2 w-2 shrink-0 -translate-y-px rounded-full ${TONES[tone][0]}`} />
            {label}
        </span>
    );
}

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
    return (
        <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                <h2 className="text-xl font-semibold">{title}</h2>
                {aside}
            </div>
            {children}
        </section>
    );
}

export function Warning({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-sm">
            <TriangleAlert size={18} aria-hidden className="mt-0.5 shrink-0 text-amber-300" />
            <div className="min-w-0 flex-1 space-y-1 [overflow-wrap:anywhere]">
                <p className="font-semibold text-amber-200">{title}</p>
                <div className="text-secondary">{children}</div>
            </div>
        </div>
    );
}

/** Meldung dort, wo die Aktion ausgelöst wurde. */
export function ActionError({ children }: { children: string | null }) {
    return (
        <div role="alert" className="empty:hidden">
            {children && (
                <p className="flex items-start gap-2 rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                    <CircleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
                </p>
            )}
        </div>
    );
}

/** Angabe mit Knopf zum Kopieren. */
export function CopyRow({ label, text, copy }: { label: string; text: string; copy: string }) {
    const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);

    const onCopy = async () => {
        clearTimeout(timer.current);
        try {
            await navigator.clipboard.writeText(copy);
            setState("copied");
        } catch {
            setState("failed");
        }
        timer.current = setTimeout(() => setState("idle"), 2500);
    };
    return (
        <div className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
                <dt className="text-sm text-secondary">{label}</dt>
                <dd className="font-medium tabular-nums [overflow-wrap:anywhere]">{text}</dd>
            </div>
            <button type="button" onClick={onCopy} aria-label={`${label} kopieren`} className={`${SECONDARY} shrink-0`}>
                {state === "copied" ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
                <span aria-live="polite">{state === "copied" ? "Kopiert" : state === "failed" ? "Geht nicht" : "Kopieren"}</span>
            </button>
        </div>
    );
}
