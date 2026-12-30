import { ConvexError } from "convex/values";

/**
 * Lesbarer Text eines ConvexError; `err.message` enthält zusätzlich Request-ID und Stacktrace.
 * `data` ist entweder der Text selbst oder `{ message, fields }` bei Formularfehlern.
 * Sonst null, dann zeigt der Aufrufer seinen eigenen Text.
 */
export function convexErrorText(err: unknown): string | null {
    if (!(err instanceof ConvexError)) return null;
    const data: unknown = err.data;
    const text = typeof data === "object" && data !== null && "message" in data ? data.message : data;
    return typeof text === "string" && text ? text : null;
}
