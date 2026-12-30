import { ConvexError } from "convex/values";
import type { Language } from "../i18n";

/**
 * Lesbarer Text eines ConvexError; `err.message` enthält zusätzlich Request-ID und Stacktrace.
 * `data` ist der Text selbst oder `{ message, messages?, fields }`. `message` ist deutsch, Englisch steht in `messages`
 * oder an den Feldern. Sonst null, dann zeigt der Aufrufer seinen eigenen Text.
 */
export function convexErrorText(err: unknown, language: Language = "de"): string | null {
    if (!(err instanceof ConvexError)) return null;
    const data: unknown = err.data;
    const object = typeof data === "object" && data !== null ? (data as { message?: unknown; messages?: { en?: unknown }; fields?: unknown }) : null;
    let text: unknown = object && "message" in object ? object.message : data;
    if (language === "en") {
        const fields = Array.isArray(object?.fields) ? object.fields.map((f) => f?.message?.en) : [];
        text = object?.messages?.en ?? (fields.every((f) => typeof f === "string") ? fields.join(" ") : null);
    }
    return typeof text === "string" && text ? text : null;
}
