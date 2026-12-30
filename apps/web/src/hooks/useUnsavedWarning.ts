import { useEffect } from "react";
import { leaveGuard, type SaveNotice } from "@/lib/leave-guard";

const STAYED = "leave-page-failed";

/** Nach einem Knopf mit `data-leaves-page`, wenn das Verlassen nicht geklappt hat. Danach fragt der Tab wieder. */
export const leavingFailed = () => window.dispatchEvent(new Event(STAYED));

/**
 * Stellt `question`, bevor jemand die Seite verlässt, bei null nicht: beim Schließen oder Neuladen des Tabs, bei Links auf der Seite
 * und bei Knöpfen mit `data-leaves-page` (Abmelden).
 * `notice` erfährt, ob jemand wirklich geht und ob das misslungen ist.
 * Der Zurück-Knopf des Browsers lässt sich im App Router nicht zuverlässig aufhalten.
 */
export function useUnsavedWarning(question: string | null, notice?: SaveNotice) {
    useEffect(() => {
        if (question === null) return;
        const guard = leaveGuard(() => window.confirm(question));
        const onUnload = (e: BeforeUnloadEvent) => {
            if (guard.asksOnClose()) e.preventDefault();
        };
        const onClick = (e: MouseEvent) => {
            const link = e.target instanceof Element ? e.target.closest("a[href], [data-leaves-page]") : null;
            const staysOpen = e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || link?.getAttribute("target") === "_blank";
            if (!link || staysOpen) return;
            if (guard.mayLeave(link.hasAttribute("data-leaves-page"))) {
                // Ein Link auf dieselbe Seite lässt das Formular stehen
                if (!(link instanceof HTMLAnchorElement) || link.origin + link.pathname !== location.origin + location.pathname) notice?.left();
                return;
            }
            e.preventDefault();
            e.stopPropagation();
        };
        const onStayed = () => {
            guard.stayed();
            notice?.stayed();
        };
        window.addEventListener("beforeunload", onUnload);
        window.addEventListener(STAYED, onStayed);
        // In der Capture-Phase am Fenster, also vor den Links von Next
        window.addEventListener("click", onClick, true);
        return () => {
            window.removeEventListener("beforeunload", onUnload);
            window.removeEventListener(STAYED, onStayed);
            window.removeEventListener("click", onClick, true);
        };
    }, [question, notice]);
}
