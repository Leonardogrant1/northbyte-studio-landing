/**
 * Server-Secret (INTERNAL_API_SECRET, dasselbe wie in der Convex-Env) für Convex-Funktionen, die nur von Server-Code aufgerufen
 * werden dürfen (siehe packages/backend/convex/lib/auth.ts). Nur in
 * API-Routen / Server-Code verwenden — nie in Client-Komponenten.
 */
export function convexServerSecret(): string {
    const secret = process.env.INTERNAL_API_SECRET;
    if (!secret) throw new Error("INTERNAL_API_SECRET is not configured");
    return secret;
}
