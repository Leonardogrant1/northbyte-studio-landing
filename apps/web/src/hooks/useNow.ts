import { useEffect, useState } from "react";

const HOUR = 3_600_000;

/**
 * Aktuelle Zeit für Texte, die vom Tag abhängen. Neu zu jeder vollen Stunde, darunter sind Mitternacht in Berlin
 * und der Monatslauf, und wenn der Tab wieder sichtbar wird: Im Hintergrund laufen Timer verspätet.
 */
export function useNow(): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const update = () => setNow(Date.now());
        const timer = setTimeout(update, HOUR - (Date.now() % HOUR) + 100);
        const onVisible = () => {
            if (document.visibilityState === "visible") update();
        };
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            clearTimeout(timer);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [now]);
    return now;
}
