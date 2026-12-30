import { useEffect, useState } from "react";
import { useConvexConnectionState } from "convex/react";

/** Verbindung zum Backend fehlt. Kurze Aussetzer und der Aufbau beim Laden zählen nicht. */
export function useOffline(): boolean {
    const { isWebSocketConnected } = useConvexConnectionState();
    const [offline, setOffline] = useState(false);

    useEffect(() => {
        if (isWebSocketConnected) {
            setOffline(false);
            return;
        }
        const timer = setTimeout(() => setOffline(true), 3000);
        return () => clearTimeout(timer);
    }, [isWebSocketConnected]);

    return offline;
}
