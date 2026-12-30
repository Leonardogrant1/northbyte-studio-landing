export type Language = "de" | "en";

/** Ohne Expo-Importe, damit die reine Logik auch außerhalb der App testbar ist. */
export const translate = (language: Language) => (de: string, en: string) => (language === "de" ? de : en);
