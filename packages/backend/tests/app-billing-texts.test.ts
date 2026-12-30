// @vitest-environment node
import { describe, expect, test } from "vitest";
import { createElement } from "../../../apps/web/node_modules/react";
import { renderToStaticMarkup } from "../../../apps/web/node_modules/react-dom/server";
import { billingTexts, CONSENT_TEXT } from "../../../apps/mobile/src/lib/billingForm";
import { formatDay } from "../../../apps/mobile/src/lib/statements";
import { BillingForm, type BillingConsent } from "../../../apps/web/src/components/affiliate/BillingForm";
import { NO_ERRORS, taxStatusOptions, toBillingValues, type BillingValues } from "../../../apps/web/src/lib/billing-form";

// Die Texte stehen im Web direkt im Formular. Deshalb wird es hier in allen Zuständen gerendert und mit den Texten der App verglichen.
const LANGUAGES = ["de", "en"] as const;
const at = Date.UTC(2027, 0, 12, 12);
const none = () => {};
const decode = (text: string) => text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

function webTexts(language: "de" | "en") {
  const states: { values: Partial<BillingValues>; consent?: BillingConsent; saving?: boolean; offline?: boolean; conflict?: boolean }[] = [
    ...(["", "regular", "small_business", "foreign_business", "private"] as const).flatMap((taxStatus) =>
      ["AT", "US"].flatMap((country) => (["iban", "paypal"] as const).map((payoutMethod) => ({ values: { taxStatus, country, payoutMethod, noVatId: true } })))),
    { values: {}, consent: { kind: "given", at } }, { values: {}, saving: true }, { values: {}, saving: true, offline: true }, { values: {}, offline: true }, { values: {}, conflict: true },
  ];
  const html = states.map(({ values, conflict, saving = false, ...state }) =>
    renderToStaticMarkup(createElement(BillingForm, {
      values: { ...toBillingValues(null), ...values }, errors: NO_ERRORS, onChange: none, onSubmit: none, onCancel: none, language, saving,
      consent: { kind: "checkbox", checked: false, onChange: none }, conflict: conflict ? { message: "", onReload: none } : null, ...state,
    }))).join("").replace(/<option value="[^"]+".*?<\/option>/g, "");
  return new Set([...html.matchAll(/>([^<]+)</g)].map((m) => decode(m[1]).trim().replace(/^\((.*)\)$/, "$1")).filter((text) => /\p{L}{2}/u.test(text)));
}

describe("Texte des Formulars wie im Web", () => {
  for (const language of LANGUAGES) {
    test(language, () => {
      const web = webTexts(language);
      // Bewusst anders: In der App kann man die Seite verlassen, nur die App muss offen bleiben
      const offlineSaving = [...web].filter((text) => /Seite so lange|this page open/.test(text));
      expect(offlineSaving).toHaveLength(1);
      web.delete(offlineSaving[0]);

      const { savingOffline, ...shared } = billingTexts(language);
      expect(savingOffline).toMatch(language === "de" ? /App so lange/ : /app open/);
      const app = new Set<string>([
        ...[false, true].flatMap((domestic) => Object.values(shared).map((text) => (typeof text === "function" ? text(domestic) : text))),
        ...taxStatusOptions(language).flatMap((o) => [o.label, o.description]), CONSENT_TEXT[language], "PayPal", "IBAN", "BIC",
      ]);
      app.delete(shared.consentGiven);
      app.add(`${shared.consentGiven} ${formatDay(at, language)}`);
      expect([...app].sort()).toEqual([...web].sort());
    });
  }
});
