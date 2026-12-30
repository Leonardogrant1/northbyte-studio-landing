import { translate, type Language } from "./i18n";

/** Zustand der Rückfrage vor dem Verlassen (useUnsavedWarning). `ask` zeigt die Frage und liefert die Antwort. */
export function leaveGuard(ask: () => boolean) {
    // Abmelden kann die Seite neu laden; nach dem Ja fragt der Browser dann nicht ein zweites Mal
    let reloads = false;
    return {
        /** `mayReload`: Die Aktion lädt die Seite vielleicht neu. */
        mayLeave(mayReload: boolean): boolean {
            const yes = ask();
            reloads = yes && mayReload;
            return yes;
        },
        /** Die bestätigte Aktion hat nicht geklappt. */
        stayed() {
            reloads = false;
        },
        asksOnClose: () => !reloads,
    };
}

/**
 * Wo das Ergebnis des Speicherns stehen muss. Die Antwort des Servers wartet oft schon hinter der Frage: Nach einem Ja ist
 * das Formular dann noch da, verschwindet aber gleich, deshalb zählt auch das bestätigte Verlassen.
 */
export function saveNotice() {
    let open = true;
    let leaving = false;
    return {
        opened() {
            open = true;
        },
        closed() {
            open = false;
        },
        saveStarted() {
            leaving = false;
        },
        left() {
            leaving = true;
        },
        stayed() {
            leaving = false;
        },
        isOpen: () => open,
        needsToast: () => !open || leaving,
    };
}
export type SaveNotice = ReturnType<typeof saveNotice>;

/**
 * Frage beim Verlassen der Abrechnungsdaten, null ohne Grund zu fragen. Läuft das Speichern schon, lässt es sich nicht
 * mehr verwerfen. Ohne Verbindung ist offen, ob es ankommt: Abmelden oder Schließen kann es dann noch verhindern.
 */
export function leaveQuestion({ dirty, saving, offline }: { dirty: boolean; saving: boolean; offline: boolean }, language: Language): string | null {
    const t = translate(language);
    if (saving && offline) return t("Keine Verbindung. Ob deine Daten gespeichert werden, ist noch offen. Seite trotzdem verlassen?", "No connection. It is not certain yet whether your details will be saved. Leave this page anyway?");
    if (saving) return t("Deine Daten werden gerade gespeichert. Das Verlassen der Seite hält das nicht auf. Trotzdem verlassen?", "Your details are being saved. Leaving this page does not stop that. Leave anyway?");
    if (dirty) return t("Deine Eingaben sind noch nicht gespeichert. Seite trotzdem verlassen?", "Your input has not been saved yet. Leave this page anyway?");
    return null;
}
