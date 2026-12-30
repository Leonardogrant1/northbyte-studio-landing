import { translate, type Language } from "./i18n";

/**
 * Unser Text zu einem Fehler von Clerk, sonst null, dann zeigt der Aufrufer seinen neutralen Text.
 * Falsches Passwort und unbekannter Account lauten gleich, damit niemand herausfindet, wer einen Account hat.
 * `step`: Beim Code der Registrierung heißt „schon angemeldet“, dass der Account besteht, die Einladung aber noch offen ist.
 * Neu laden zeigt dort nur das leere Formular; nach dem Anmelden nimmt ClaimInvite sie an.
 */
export function clerkErrorText(err: unknown, language: Language, step?: "signupCode"): string | null {
    const errors = typeof err === "object" && err !== null && "errors" in err ? err.errors : null;
    const first: { code?: unknown; meta?: { paramName?: unknown } } | null | undefined = Array.isArray(errors) ? errors[0] : null;
    const t = translate(language);
    switch (first?.code) {
        case "form_password_incorrect":
        case "form_identifier_not_found":
        case "form_password_or_identifier_incorrect":
            return t("E-Mail oder Passwort ist falsch.", "Email or password is incorrect.");
        case "form_code_incorrect":
            return t("Der Code ist falsch.", "The code is incorrect.");
        case "verification_expired":
            return t("Der Code ist abgelaufen. Bitte fange noch einmal an.", "The code has expired. Please start again.");
        case "verification_failed":
            return t("Der Code wurde zu oft falsch eingegeben. Bitte fange noch einmal an.", "The code was entered incorrectly too many times. Please start again.");
        case "form_password_length_too_short":
            return t("Das Passwort ist zu kurz.", "The password is too short.");
        case "form_password_size_in_bytes_exceeded":
            return t("Das Passwort ist zu lang.", "The password is too long.");
        case "form_password_pwned":
        case "form_password_compromised":
            return t("Dieses Passwort ist aus einem Datenleck bekannt und kann nicht verwendet werden.", "This password is known from a data leak and cannot be used.");
        case "form_password_not_strong_enough":
        case "form_password_validation_failed":
            return t("Das Passwort ist zu unsicher. Bitte wähle ein längeres.", "The password is not secure enough. Please choose a longer one.");
        case "form_identifier_exists":
            return t("Für diese E-Mail gibt es schon einen Account. Bitte melde dich an. Falls du noch keinen Zugang hast, wird deine Einladung dann angenommen.", "There is already an account with this email. Please log in. If you do not have access yet, your invitation will then be accepted.");
        case "form_email_address_blocked":
        case "not_allowed_access":
            return t("Mit dieser E-Mail geht es hier leider nicht weiter. Bitte wende dich an einen Admin.", "This email cannot be used here. Please contact an admin.");
        case "too_many_requests":
        case "user_locked":
            return t("Zu viele Versuche. Bitte warte etwas und versuche es dann noch einmal.", "Too many attempts. Please wait a while and then try again.");
        case "captcha_invalid":
        case "captcha_unavailable":
        case "captcha_missing_token":
            return t("Die Sicherheitsprüfung hat nicht geklappt. Bitte lade die Seite neu.", "The security check did not work. Please reload the page.");
        case "form_param_format_invalid":
            if (first.meta?.paramName === "code") return t("Der Code ist falsch.", "The code is incorrect.");
            if (first.meta?.paramName === "identifier" || first.meta?.paramName === "email_address") return t("Die E-Mail ist ungültig.", "The email is invalid.");
            return null;
        case "session_exists":
        case "verification_already_verified":
            return step === "signupCode"
                ? t("Dein Account ist schon angelegt. Bitte melde dich an, dann wird deine Einladung angenommen.", "Your account already exists. Please log in and your invitation will be accepted.")
                : t("Du bist schon angemeldet. Bitte lade die Seite neu.", "You are already signed in. Please reload the page.");
        default:
            return typeof first?.code === "string" && first.code.startsWith("form_password_")
                ? t("Das Passwort erfüllt die Anforderungen nicht.", "The password does not meet the requirements.")
                : null;
    }
}
