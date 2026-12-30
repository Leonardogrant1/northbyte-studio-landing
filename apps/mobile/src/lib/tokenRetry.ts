// Holt das Token für Convex auch über längere Zeit ohne Verbindung. Ohne React und ohne Expo, damit es sich testen lässt.
//
// Warum: getToken von Clerk gibt nach neun Versuchen (gut zwei Minuten) auf, und ConvexProviderWithClerk macht aus jedem Fehler
// „kein Token“. Convex hält einen dann für abgemeldet und versucht es nie wieder.

const FIRST_PAUSE_MS = 2_000;
const MAX_PAUSE_MS = 30_000;
const FIRST_CHECK_MS = 2_000;
const CHECK_MS = 5_000;

export interface TokenOptions {
  template?: "convex";
  skipCache?: boolean;
}
export interface TokenSource {
  getToken: (options: TokenOptions) => Promise<string | null>;
  /** Aktuelle Sitzung, null oder undefined ohne Anmeldung. */
  sessionId: () => string | null | undefined;
  /** Ist gerade irgendein Server erreichbar? Wirft nie. */
  isOnline: () => Promise<boolean>;
}

/**
 * Hat Clerk geantwortet und abgelehnt (Sitzung beendet, Nutzer gesperrt, Vorlage fehlt)? Dieselbe Grenze zieht clerk-js selbst: 4xx außer 429.
 * Eine fehlende Verbindung kommt je nach Stelle als Error ohne `status`, ClerkRuntimeError "network_error" oder ClerkOfflineError.
 */
export function isRejection(error: unknown): boolean {
  const status = (error as { status?: unknown } | null | undefined)?.status;
  return typeof status === "number" && status >= 400 && status < 500 && status !== 429;
}

/**
 * Wartet, bis Clerk ein Token liefert oder ablehnt (null). Kein Token gibt es auch, wenn die Sitzung inzwischen eine andere ist.
 * Clerk wartet intern bis zu 50 Sekunden zwischen zwei Versuchen. Sobald die Verbindung zurück ist, wird deshalb sofort neu gefragt.
 */
export function getTokenWithRetry(source: TokenSource, options: TokenOptions): Promise<string | null> {
  const session = source.sessionId();
  return new Promise((resolve) => {
    let done = false;
    let running = 0;
    let pause = FIRST_PAUSE_MS;
    let wasOffline = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let checkTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = (token: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(retryTimer);
      clearTimeout(checkTimer);
      resolve(source.sessionId() === session ? token : null);
    };

    const attempt = () => {
      clearTimeout(retryTimer);
      running++;
      source.getToken(options).then(finish, (error: unknown) => {
        running--;
        if (done) return;
        if (isRejection(error) || source.sessionId() !== session) return finish(null);
        if (running > 0) return;
        retryTimer = setTimeout(attempt, pause);
        pause = Math.min(pause * 2, MAX_PAUSE_MS);
      });
    };

    const check = async () => {
      if (source.sessionId() !== session) return finish(null);
      const online = await source.isOnline();
      if (done) return;
      if (online && wasOffline) {
        pause = FIRST_PAUSE_MS;
        attempt();
      }
      wasOffline = !online;
      checkTimer = setTimeout(check, CHECK_MS);
    };

    checkTimer = setTimeout(check, FIRST_CHECK_MS);
    attempt();
  });
}
