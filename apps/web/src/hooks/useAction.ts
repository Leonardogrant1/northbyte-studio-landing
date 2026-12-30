import { useRef, useState } from "react";
import { convexErrorText } from "@/lib/convex/error-text";

const FAILED = "Das hat nicht geklappt. Bitte versuch es noch einmal.";

/** Eine Aktion mit Ladezustand und lesbarem Fehler. Läuft sie schon, passiert bei einem weiteren Klick nichts. */
export function useAction() {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const running = useRef(false);

    /** true, wenn es geklappt hat. */
    const run = async (work: () => Promise<unknown>): Promise<boolean> => {
        if (running.current) return false;
        running.current = true;
        setBusy(true);
        setError(null);
        try {
            await work();
            return true;
        } catch (err) {
            setError(convexErrorText(err) ?? FAILED);
            return false;
        } finally {
            running.current = false;
            setBusy(false);
        }
    };
    return { busy, error, run };
}
