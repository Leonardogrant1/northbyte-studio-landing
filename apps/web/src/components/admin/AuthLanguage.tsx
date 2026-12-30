"use client";

import type { ReactNode } from "react";
import { LanguageContext, useBrowserLanguage, useDocumentLanguage } from "@/hooks/useLanguage";
import type { Language } from "@/lib/i18n";

/** Sprache des Browsers für die Seiten vor dem Anmelden, für alle Rollen. `onServer` siehe AuthLayout. */
export function AuthLanguage({ onServer, children }: { onServer: Language; children: ReactNode }) {
    const language = useBrowserLanguage(onServer);
    useDocumentLanguage(language);
    return <LanguageContext value={language}>{children}</LanguageContext>;
}
