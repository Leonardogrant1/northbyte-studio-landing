import { getLocales } from "expo-localization";

export type Language = "de" | "en";

/** Deutsch auf deutschen Geräten (bzw. wenn für die App so eingestellt), sonst Englisch. */
export const language: Language = getLocales()[0]?.languageCode === "de" ? "de" : "en";

/** Beide Sprachen stehen direkt an der Stelle, an der der Text erscheint. */
export const t = (de: string, en: string) => (language === "de" ? de : en);
