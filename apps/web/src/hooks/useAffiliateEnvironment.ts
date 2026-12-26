"use client";

import { useCallback, useSyncExternalStore } from "react";

export type AffiliateEnvironment = "PRODUCTION" | "SANDBOX";

const STORAGE_KEY = "affiliate-environment";
const CHANGE_EVENT = "affiliate-environment-change";
const isDev = process.env.NODE_ENV === "development";
const DEFAULT: AffiliateEnvironment = isDev ? "SANDBOX" : "PRODUCTION";

// Fallback, falls localStorage nicht verfügbar ist (z.B. blockiert)
let current: AffiliateEnvironment = DEFAULT;

function read(): AffiliateEnvironment {
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored === "PRODUCTION" || stored === "SANDBOX") return stored;
    } catch {}
    return current;
}

function subscribe(onChange: () => void) {
    window.addEventListener(CHANGE_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
        window.removeEventListener(CHANGE_EVENT, onChange);
        window.removeEventListener("storage", onChange);
    };
}

/**
 * Production/Sandbox-Auswahl der Affiliate-Seiten, bleibt über Reloads und Seiten hinweg erhalten.
 * Umschalten dürfen nur Admins (und lokal alle) — für alle anderen gilt immer Production.
 */
export function useAffiliateEnvironment(isAdmin: boolean) {
    const stored = useSyncExternalStore(subscribe, read, () => DEFAULT);
    const canSwitch = isDev || isAdmin;

    const setEnvironment = useCallback((next: AffiliateEnvironment) => {
        current = next;
        try {
            localStorage.setItem(STORAGE_KEY, next);
        } catch {}
        window.dispatchEvent(new Event(CHANGE_EVENT));
    }, []);

    return { environment: canSwitch ? stored : ("PRODUCTION" as const), setEnvironment, canSwitch };
}
