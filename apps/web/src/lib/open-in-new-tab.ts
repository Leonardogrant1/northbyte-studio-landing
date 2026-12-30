import { translate, type Language } from "./i18n";

export type OpenResult = "opened" | "closed" | "blocked" | "missing" | "failed";

/**
 * Öffnet einen Link, der erst geladen werden muss. Der Tab entsteht sofort im Klick, sonst hielte ihn
 * der Browser für ein Pop-up; die Adresse folgt, sobald sie da ist. „closed“: inzwischen selbst geschlossen.
 */
export async function openInNewTab(load: () => Promise<string | null>, language: Language = "de", timeoutMs = 15_000): Promise<OpenResult> {
    const tab = window.open("", "_blank");
    if (!tab) return "blocked";
    tab.opener = null;
    const text = translate(language)("PDF wird geladen", "Loading PDF");
    tab.document.title = text;
    tab.document.body.textContent = `${text} …`;

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        // Ohne Verbindung wartet Convex endlos
        const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
        });
        const url = await Promise.race([load(), timeout]);
        if (tab.closed) return "closed";
        if (url === null) {
            tab.close();
            return "missing";
        }
        tab.location.replace(url);
        return "opened";
    } catch {
        tab.close();
        return "failed";
    } finally {
        clearTimeout(timer);
    }
}
