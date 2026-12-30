// Eine einzige Prüfung für Formular (validate.ts) und Versand (affiliate_statements/mail*.ts), ohne Importe.
// Unsichtbare Zeichen stehen als Bereiche da, weil die Mobile-App \p{…} in regulären Ausdrücken nicht sicher kennt.
const NOT_ALLOWED = "\\s\\u0000-\\u001f\\u007f-\\u009f\\u00ad\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u2069\\ufeff@,;:<>()\\[\\]\\\\\"";
const ADDRESS = new RegExp(`^[^${NOT_ALLOWED}]+@[^${NOT_ALLOWED}]+\\.[^${NOT_ALLOWED}.]{2,}$`);

/** Genau eine Adresse: keine Liste, kein Anzeigename, keine Zeilenumbrüche. */
export const isMailAddress = (text: string): boolean => ADDRESS.test(text);

/** Dieselbe Adresse, unabhängig von Groß- und Kleinschreibung. */
export const sameAddress = (a: string | undefined, b: string | undefined): boolean =>
  a?.trim().toLowerCase() === b?.trim().toLowerCase();
