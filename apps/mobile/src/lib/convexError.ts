import type { Language } from "./translate";

/**
 * Lesbarer Text eines ConvexError, sonst null. `data` ist der Text selbst oder `{ message, messages?, fields }`: `message` ist
 * deutsch, Englisch steht in `messages` oder an den Feldern. Erkannt wird er am Namen, damit die Datei ohne Importe auskommt.
 */
export function convexErrorText(error: unknown, language: Language): string | null {
  if (!(error instanceof Error) || error.name !== "ConvexError") return null;
  const data = (error as Error & { data?: unknown }).data;
  const object = typeof data === "object" && data !== null ? (data as { message?: unknown; messages?: { en?: unknown }; fields?: unknown }) : null;
  let text: unknown = object ? object.message : data;
  if (language === "en") {
    const fields = Array.isArray(object?.fields) ? object.fields.map((f) => f?.message?.en) : [];
    text = object?.messages?.en ?? (fields.every((f) => typeof f === "string") ? fields.join(" ") : null);
  }
  return typeof text === "string" && text ? text : null;
}
