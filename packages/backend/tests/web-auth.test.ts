import { describe, expect, test } from "vitest";
// Die Web-App hat keinen eigenen Test-Runner, deshalb liegt der Test hier
import { clerkErrorText } from "../../../apps/web/src/lib/clerk-error";
import { ConvexError } from "convex/values";
import { claimView } from "../../../apps/web/src/lib/claim-invite";
import { leaveGuard, leaveQuestion, saveNotice } from "../../../apps/web/src/lib/leave-guard";
import { languageFromHeader, preferredLanguage } from "../../../apps/web/src/lib/i18n";

const error = (code: string, paramName?: string) => ({ errors: [{ code, message: "Clerk says no", meta: { paramName } }] });
const both = (code: string, paramName?: string) => [clerkErrorText(error(code, paramName), "de"), clerkErrorText(error(code, paramName), "en")];

describe("Fehler von Clerk", () => {
  test("falsches Passwort und unbekannter Account sind nicht zu unterscheiden", () => {
    const wrong = ["E-Mail oder Passwort ist falsch.", "Email or password is incorrect."];
    for (const code of ["form_password_incorrect", "form_identifier_not_found", "form_password_or_identifier_incorrect"]) expect(both(code)).toEqual(wrong);
    expect(both("form_param_format_invalid", "identifier")).toEqual(both("form_param_format_invalid", "email_address"));
  });
  test("Code falsch oder abgelaufen", () => {
    expect(both("form_code_incorrect")).toEqual(["Der Code ist falsch.", "The code is incorrect."]);
    expect(both("form_param_format_invalid", "code")).toEqual(both("form_code_incorrect"));
    expect(both("verification_expired")[1]).toContain("expired");
  });
  test("Passwort, vergebene E-Mail, zu viele Versuche", () => {
    expect(both("form_password_length_too_short")).toEqual(["Das Passwort ist zu kurz.", "The password is too short."]);
    expect(both("form_password_pwned")[0]).toContain("Datenleck");
    expect(both("form_identifier_exists")[1]).toBe("There is already an account with this email. Please log in. If you do not have access yet, your invitation will then be accepted.");
    for (const code of ["too_many_requests", "user_locked"]) expect(both(code)).toEqual(["Zu viele Versuche. Bitte warte etwas und versuche es dann noch einmal.", "Too many attempts. Please wait a while and then try again."]);
  });
  test("jeder bekannte Code hat zwei verschiedene Texte, nie den von Clerk", () => {
    for (const code of ["form_password_pwned", "form_password_compromised", "form_password_not_strong_enough", "form_password_size_in_bytes_exceeded", "not_allowed_access", "captcha_invalid", "verification_failed"]) {
      const [de, en] = both(code);
      expect(de).toBeTruthy();
      expect(en).toBeTruthy();
      expect(de).not.toBe(en);
    }
  });
  test("schon angemeldet: neu laden hilft, nur nicht beim Code der Registrierung", () => {
    for (const code of ["session_exists", "verification_already_verified"]) {
      expect(both(code)).toEqual(["Du bist schon angemeldet. Bitte lade die Seite neu.", "You are already signed in. Please reload the page."]);
      expect(clerkErrorText(error(code), "de", "signupCode")).toBe("Dein Account ist schon angelegt. Bitte melde dich an, dann wird deine Einladung angenommen.");
      expect(clerkErrorText(error(code), "en", "signupCode")).toBe("Your account already exists. Please log in and your invitation will be accepted.");
    }
    expect(clerkErrorText(error("form_code_incorrect"), "en", "signupCode")).toBe("The code is incorrect.");
  });
  test("jeder andere Passwortfehler: allgemeiner Text", () => {
    for (const code of ["form_password_no_uppercase", "form_password_length_too_long"]) {
      expect(both(code)).toEqual(["Das Passwort erfüllt die Anforderungen nicht.", "The password does not meet the requirements."]);
    }
    expect(both("form_password_incorrect")[1]).toBe("Email or password is incorrect.");
  });
  test("alles andere: null, dann zeigt die Seite ihren neutralen Text", () => {
    for (const err of [error("neu_und_unbekannt"), error("constructor"), error("form_param_format_invalid", "first_name"), { errors: [] }, { errors: null }, { errors: [null] }, new Error("offline"), "x", null, undefined]) {
      expect(clerkErrorText(err, "en")).toBeNull();
    }
  });
});

test("Sprache aus Accept-Language wie im Browser", () => {
  for (const [header, languages] of [["de-AT,de;q=0.9,en;q=0.8", ["de-AT", "de", "en"]], ["en-GB,en;q=0.9,de;q=0.8", ["en-GB", "en", "de"]], ["de;q=1", ["de"]], [" DE ", ["DE"]]] as const) {
    expect(languageFromHeader(header)).toBe(preferredLanguage(languages));
  }
  for (const header of [null, "", "*"]) expect(languageFromHeader(header)).toBe("en");
});

test("Rückfrage beim Schließen: nach bestätigtem Abmelden aus, nach misslungenem wieder an", () => {
  const answers = [false, true, true];
  const guard = leaveGuard(() => answers.shift()!);
  expect(guard.asksOnClose()).toBe(true);
  expect(guard.mayLeave(true)).toBe(false);
  expect(guard.asksOnClose()).toBe(true);
  expect(guard.mayLeave(true)).toBe(true);
  expect(guard.asksOnClose()).toBe(false);
  guard.stayed();
  expect(guard.asksOnClose()).toBe(true);
  // Ein bestätigter Link lädt die Seite nicht neu, z.B. zur selben Seite: die Frage bleibt an
  expect(guard.mayLeave(false)).toBe(true);
  expect(guard.asksOnClose()).toBe(true);
});

describe("Offene Einladung nach dem Anmelden: was die Seite zeigt", () => {
  const base = { isLoaded: true, email: "lena@x.de", invite: { _id: "i1" }, failure: null, language: "en" as const };
  const refused = new ConvexError({ message: "Nein.", messages: { de: "Nein.", en: "No." }, fields: [] });
  test("lädt oder läuft: nie Kein Zugang", () => {
    expect(claimView({ ...base, isLoaded: false, email: undefined, invite: undefined })).toEqual({ state: "loading", isClaiming: false });
    expect(claimView({ ...base, invite: undefined })).toEqual({ state: "loading", isClaiming: false });
    expect(claimView(base)).toEqual({ state: "loading", isClaiming: true });
  });
  test("keine Einladung oder keine Adresse: Kein Zugang", () => {
    expect(claimView({ ...base, invite: null }).state).toBe("none");
    expect(claimView({ ...base, email: undefined, invite: undefined }).state).toBe("none");
    // Zurückgezogen, während der Fehler zu sehen war
    expect(claimView({ ...base, invite: null, failure: { inviteId: "i1", error: refused } }).state).toBe("none");
  });
  test("abgelehnt: Grund ohne neuen Versuch; sonstiger Fehler: neuer Versuch", () => {
    expect(claimView({ ...base, failure: { inviteId: "i1", error: refused } })).toEqual({ state: "failed", text: "No.", canRetry: false });
    expect(claimView({ ...base, language: "de", failure: { inviteId: "i1", error: refused } })).toMatchObject({ text: "Nein." });
    expect(claimView({ ...base, failure: { inviteId: "i1", error: new Error("Server Error") } })).toEqual({ state: "failed", text: "Your invitation could not be accepted. Please try again.", canRetry: true });
  });
  test("Fehler einer früheren Einladung gilt nicht für eine neue", () => {
    expect(claimView({ ...base, invite: { _id: "i2" }, failure: { inviteId: "i1", error: refused } })).toMatchObject({ state: "loading" });
  });
});

describe("Frage beim Verlassen der Abrechnungsdaten", () => {
  const ask = (state: Partial<{ dirty: boolean; saving: boolean; offline: boolean }>, language: "de" | "en" = "de") =>
    leaveQuestion({ dirty: false, saving: false, offline: false, ...state }, language);
  test("nichts zu verlieren: keine Frage", () => {
    expect(ask({})).toBeNull();
    expect(ask({ offline: true })).toBeNull();
  });
  test("ungespeicherte Eingaben: wie bisher, auch ohne Verbindung", () => {
    for (const offline of [false, true]) {
      expect(ask({ dirty: true, offline })).toBe("Deine Eingaben sind noch nicht gespeichert. Seite trotzdem verlassen?");
      expect(ask({ dirty: true, offline }, "en")).toBe("Your input has not been saved yet. Leave this page anyway?");
    }
  });
  test("Speichern läuft: Verlassen hält es nicht auf, auch ohne geänderte Eingaben", () => {
    for (const dirty of [true, false]) {
      expect(ask({ dirty, saving: true })).toBe("Deine Daten werden gerade gespeichert. Das Verlassen der Seite hält das nicht auf. Trotzdem verlassen?");
      expect(ask({ dirty, saving: true }, "en")).toBe("Your details are being saved. Leaving this page does not stop that. Leave anyway?");
    }
  });
  test("Verbindung beim Speichern weg: keine Zusage in die eine oder andere Richtung", () => {
    expect(ask({ dirty: true, saving: true, offline: true })).toBe("Keine Verbindung. Ob deine Daten gespeichert werden, ist noch offen. Seite trotzdem verlassen?");
    expect(ask({ dirty: true, saving: true, offline: true }, "en")).toBe("No connection. It is not certain yet whether your details will be saved. Leave this page anyway?");
  });
  test("während des Speicherns nie die Rede von verwerfen oder nicht gespeichert", () => {
    for (const language of ["de", "en"] as const) for (const offline of [false, true]) {
      expect(ask({ dirty: true, saving: true, offline }, language)).not.toMatch(/verwerf|nicht gespeichert|discard|not (been )?saved|not saved/i);
    }
  });
});

describe("Ergebnis des Speicherns, wenn jemand geht", () => {
  const saving = () => { const notice = saveNotice(); notice.opened(); notice.saveStarted(); return notice; };
  test("geblieben: die Meldung steht im Formular, nicht noch einmal außerhalb", () => {
    expect(saving().needsToast()).toBe(false);
  });
  test("endet nach dem Ja, bevor die Seite wechselt: Meldung außerhalb, obwohl das Formular noch da ist", () => {
    const notice = saving();
    notice.left();
    expect(notice.isOpen()).toBe(true);
    expect(notice.needsToast()).toBe(true);
  });
  test("Formular schon weg: Meldung außerhalb", () => {
    const notice = saving();
    notice.closed();
    expect(notice.isOpen()).toBe(false);
    expect(notice.needsToast()).toBe(true);
  });
  test("Gehen misslungen oder neues Speichern: wieder nur im Formular", () => {
    for (const reset of ["stayed", "saveStarted"] as const) {
      const notice = saving();
      notice.left();
      notice[reset]();
      expect(notice.needsToast()).toBe(false);
    }
  });
});
