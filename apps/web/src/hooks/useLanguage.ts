import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import { preferredLanguage, translate, type Language } from "@/lib/i18n";

/** Sprache für alles darunter. Ohne Provider Deutsch, so bleiben die Admin-Seiten, die Komponenten mitnutzen, unverändert. */
export const LanguageContext = createContext<Language>("de");

export function useLanguage() {
    const language = useContext(LanguageContext);
    return { language, t: translate(language) };
}

function subscribe(onChange: () => void) {
    window.addEventListener("languagechange", onChange);
    return () => window.removeEventListener("languagechange", onChange);
}

/** Sprache des Browsers. `onServer` gilt auf dem Server und beim Hydrieren, bis der Browser gefragt werden kann. */
export function useBrowserLanguage(onServer: Language = "de"): Language {
    return useSyncExternalStore(subscribe, () => preferredLanguage(navigator.languages), () => onServer);
}

/** Setzt die Sprache am Dokument, damit sie auch für Meldungen gilt, und danach wieder zurück. null: unverändert. */
export function useDocumentLanguage(language: Language | null) {
    useEffect(() => {
        if (!language) return;
        const before = document.documentElement.lang;
        document.documentElement.lang = language;
        return () => {
            document.documentElement.lang = before;
        };
    }, [language]);
}
