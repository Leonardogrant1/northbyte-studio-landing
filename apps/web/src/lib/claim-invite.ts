import { convexErrorText } from "./convex/error-text";
import { translate, type Language } from "./i18n";

export type ClaimFailure = { inviteId: string; error: unknown };

export type ClaimView =
    /** `isClaiming`: Es gibt eine Einladung, sie wird gerade angenommen. */
    | { state: "loading"; isClaiming: boolean }
    | { state: "none" }
    | { state: "failed"; text: string; canRetry: boolean };

/** Was jemand ohne Rolle sieht. `invite` ist wie bei useQuery undefined, solange es lädt, und null, wenn es keine gibt. */
export function claimView({ isLoaded, email, invite, failure, language }: {
    isLoaded: boolean;
    email: string | undefined;
    invite: { _id: string } | null | undefined;
    failure: ClaimFailure | null;
    language: Language;
}): ClaimView {
    if (!isLoaded) return { state: "loading", isClaiming: false };
    if (!email || invite === null) return { state: "none" };
    if (!invite) return { state: "loading", isClaiming: false };
    if (failure?.inviteId !== invite._id) return { state: "loading", isClaiming: true };
    // Ein Text vom Server ist eine Absage, dabei bleibt es auch beim nächsten Mal
    const refused = convexErrorText(failure.error, language);
    if (refused) return { state: "failed", text: refused, canRetry: false };
    return {
        state: "failed",
        text: translate(language)("Deine Einladung konnte nicht angenommen werden. Bitte versuche es noch einmal.", "Your invitation could not be accepted. Please try again."),
        canRetry: true,
    };
}
