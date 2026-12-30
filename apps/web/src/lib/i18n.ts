export type Language = "de" | "en";
export type Translate = (de: string, en: string) => string;

/** Beide Sprachen stehen direkt an der Stelle, an der der Text erscheint, wie in der App (apps/mobile/src/lib/i18n.ts). */
export const translate = (language: Language): Translate => (de, en) => (language === "de" ? de : en);

/** Deutsch, wenn die bevorzugte Sprache des Browsers Deutsch ist (egal welche Region), sonst Englisch. */
export const preferredLanguage = (languages: readonly string[]): Language => (/^de(-|$)/i.test(languages[0] ?? "") ? "de" : "en");

/** Dasselbe auf dem Server: Der Browser nennt seine bevorzugte Sprache auch in Accept-Language zuerst. */
export const languageFromHeader = (header: string | null): Language => preferredLanguage([(header ?? "").split(/[,;]/)[0].trim()]);
