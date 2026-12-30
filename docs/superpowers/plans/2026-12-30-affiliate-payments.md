# Affiliate Payments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Jeden Monat entsteht pro Affiliate automatisch eine Gutschrift mit PDF und Status, sichtbar im Admin, im Affiliate-Web-Dashboard und in der App.

**Architecture:** Reine Rechenlogik (Zeitraum, Saldo, Steuern, Validierung) liegt in kleinen Dateien ohne Convex-Abhängigkeit. Eine Convex-Action läuft per Cron, holt den EZB-Kurs und ruft pro Affiliate eine Mutation auf, die Zeilen, Nummer und Kopien atomar einfriert. PDF, Push und E-Mail folgen danach und können einzeln wiederholt werden.

**Tech Stack:** Convex 1.4x, Next.js, Expo Router, nodemailer. Neu: `vitest`, `convex-test`, `@edge-runtime/vm` (dev), `pdf-lib`, `@pdf-lib/fontkit`.

**Spec:** `docs/superpowers/specs/2026-12-30-affiliate-payments-design.md`

## Global Constraints

- **Niemals `git commit` oder `git push`.** Der User macht alles mit Git selbst. Jede Task endet mit „Stopp: Änderungen zeigen“.
- Kein Deploy nach Prod durch den Agenten. Reihenfolge für den User: erst Convex, dann Web, dann App.
- Beträge intern als ganze Cent (`...Cents`). Monatsgrenzen in `Europe/Berlin`.
- Startdatum: Zahlungen ab `2027-01-01T00:00` Berlin (`2026-12-31T23:00:00Z`).
- EZB-Kurs ist USD je EUR, also `EUR = USD / Kurs`.
- Nummernformat: `<Präfix>-<Jahr>-<4 Stellen>`, z. B. `GS-2027-0001`, fortlaufend ohne Lücken.
- Ausgestellte Abrechnungen und ihre Zeilen werden nie geändert oder gelöscht; nur Status-, Zahlungs-, Storno- und PDF-Felder dürfen gesetzt werden.
- Bankdaten und Steuernummern: nur der Affiliate selbst und Admins. Nie loggen.
- Jede öffentliche Convex-Funktion prüft Rechte über `convex/lib/auth.ts`.
- Texte in Web auf Deutsch, in der App über `t(de, en)`. Kommentare auf Deutsch wie im Bestand.
- Tests: `cd packages/backend && npx vitest run`. Typen: `npx tsc --noEmit -p convex`, in `apps/web` und `apps/mobile` `npx tsc --noEmit`.

## Review Focus

1. Zahlung am 31.01. um 23:30 UTC: gehört in Berlin zum Februar (Task 3).
2. Cron und „Lauf erneut starten“ gleichzeitig: keine doppelte Zeile, keine doppelte Nummer (Task 6).
3. Name mit Zeichen außerhalb von Latin-1, z. B. „Łukasz Şahin“: PDF entsteht mit richtigen Zeichen (Task 8).
4. Affiliate ändert IBAN, während eine Abrechnung offen ist: Admin sieht die neue IBAN und wird gewarnt; die benutzte wird beim Bezahlen gespeichert (Tasks 5, 7).
5. Storno einer Abrechnung, deren Sale inzwischen auf einer späteren erstattet wurde: Saldo ist insgesamt 0 (Task 3).

## Dateien

```
packages/backend/
  vitest.config.ts, tests/*.test.ts
  convex/crons.ts
  convex/affiliate_billing/   validate.ts  queries.ts  mutations.ts
  convex/affiliate_statements/
    period.ts   Monatsgrenzen           calc.ts    Saldo-Regel, Summen
    tax.ts      Steuertabelle           fx.ts      EZB-Kurs
    issue.ts    Ausstellen (Mutation)   run.ts     Lauf (Action)
    admin.ts    Admin-Funktionen        mine.ts    Affiliate-Abfragen
    pdf.ts      PDF (Node-Action)       fonts.ts   eingebettete Schrift
    mail.ts     E-Mails (Node-Action)
apps/web/src/
  app/admin/(dashboard)/payments/page.tsx
  components/admin/payments/  StatementList, StatementDetail, IssuerForm
  components/affiliate/       BillingForm, PayoutList
apps/mobile/src/
  app/billing.tsx  app/payout/[id].tsx  components/PayoutList.tsx
```

---

### Task 1: Tests einrichten und Proceeds-Fix absichern

Der Fix selbst ist schon im Arbeitsverzeichnis (`stats.ts`, `schema.ts`, `affiliate_referral/mutations.ts`, `revenue-cat/route.ts`).

**Files:** Create `packages/backend/vitest.config.ts`, `packages/backend/tests/stats.test.ts`; Modify `packages/backend/package.json` (Script `"test": "vitest run"`)

**Interfaces:** Produces `proceedsForPayment(payment): number`, `commissionForPayment(profile, payment): number`

- [ ] **Step 1:** `pnpm --filter @repo/backend add -D vitest convex-test @edge-runtime/vm`; Config mit `environment: "edge-runtime"` und `server.deps.inline: ["convex-test"]`.
- [ ] **Step 2: Tests schreiben**

```ts
const p20 = { commissionType: "percentage", commissionAmount: 20 };
const taxed = { price: 100, takehomePercentage: 0.85, taxPercentage: 0.1597, storeCommissionPercentage: 0.1261 };
test("Steuer und Gebühr", () => expect(proceedsForPayment(taxed)).toBeCloseTo(71.42));
test("Provision", () => expect(commissionForPayment(p20, taxed)).toBeCloseTo(14.284));
test("alte Zahlung", () => expect(proceedsForPayment({ price: 100, takehomePercentage: 0.85 })).toBeCloseTo(85));
test("nur ein Wert bekannt: alte Formel", () => expect(proceedsForPayment({ price: 100, takehomePercentage: 0.85, taxPercentage: 0.16 })).toBeCloseTo(85));
test("Steuer 0 zählt als bekannt", () => expect(proceedsForPayment({ price: 100, takehomePercentage: 0.7, taxPercentage: 0, storeCommissionPercentage: 0.15 })).toBeCloseTo(85));
```

- [ ] **Step 3:** Tests laufen lassen, erwartet: 5 PASS. Typprüfung Backend und Web ohne Fehler.
- [ ] **Step 4: Stopp für den User:** Diese Task möglichst vor dem 1. Januar deployen (erst Convex, dann Web). Danach bei der ersten echten Zahlung `taxPercentage` prüfen.

### Task 2: Deaktivierung beendet die Provision

**Files:** Modify `schema.ts` (`affiliate_referral.commissionable: v.optional(v.boolean())`, fehlend = ja), `affiliate_referral/mutations.ts`, `affiliate_profiles/stats.ts`, `notifications/dispatch.ts:101`, `apps/web/src/components/admin/AffiliateCard.tsx`; Test `tests/deactivation.test.ts`

**Interfaces:** Produces: `commissionForPayment` liefert 0, wenn `payment.commissionable === false`

- [ ] **Step 1: Tests mit `convex-test`** über `handleRevenueCatEvent` (Env `INTERNAL_API_SECRET` mit 32+ Zeichen setzen):
  - aktiv, `commissionOnRenewals: true`, Verlängerung → `commissionable === true`
  - `isActive: false`, Verlängerung → `commissionable === false`
  - `isActive: false`, Erstzahlung nach Trial → Referral `commissionable === false`, Provision 0
  - danach reaktiviert: alte Zahlungen bleiben `false`, die nächste Verlängerung ist `true`
- [ ] **Step 2:** Laufen lassen, erwartet: FAIL.
- [ ] **Step 3:** In `currentCommission` und `recordRenewal` `profile.isActive` einbeziehen. In `dispatch.ts` die Abbruchbedingung auf `event.isRenewal` beschränken, damit Admins Erstzahlungen weiter gemeldet bekommen. `isActive` wird nirgends automatisch gesetzt.
- [ ] **Step 4:** Beim Deaktivieren in `AffiliateCard` Bestätigung: „Danach bringen auch Verlängerungen bestehender Kunden keine Provision mehr. Bereits verdiente Provisionen bleiben erhalten.“
- [ ] **Step 5:** Tests PASS, Typen ok. Stopp: Änderungen zeigen.

### Task 3: Zeitraum und Saldo-Regel

**Files:** Create `affiliate_statements/period.ts`, `affiliate_statements/calc.ts`; Test `tests/period.test.ts`, `tests/calc.test.ts`

**Interfaces — Produces:**

```ts
// period.ts
export const START_MS: number; // Date.UTC(2026, 11, 31, 23)
export function duePeriod(nowMs: number): { year: number; month: number; startMs: number; endMs: number }; // vorletzter Monat, endMs exklusiv

// calc.ts
export type PaymentFact = {
  key: string; isRenewal: boolean; appId: string; paidAt: number;
  price: number; taxPercentage?: number; storeCommissionPercentage?: number;
  proceedsUsd: number; rateType: "percentage" | "fixed"; rateAmount: number;
  commissionUsdCents: number; refunded: boolean; blocked: boolean;
};
export type SettledItem = { paymentKey: string; usdCents: number; eurCents: number; fxRate: number; vatRate: number; taxNoteKey: string; issuedAt: number };
export type LineKind = "sale" | "refund" | "reversal" | "blocked";
export type Line = { paymentKey: string; kind: LineKind; usdCents: number; eurCents: number; fxRate: number; vatRate: number; taxNoteKey: string };
export function computeLines(payments: PaymentFact[], settled: SettledItem[], opts: { endMs: number; fxRate: number; vatRate: number; taxNoteKey: string }): Line[];
export function totals(lines: Line[]): { usdCents: number; netEurCents: number; vat: { rate: number; netCents: number; vatCents: number }[]; grossEurCents: number };
```

Algorithmus von `computeLines`, je Zahlung:
1. **Noch nie verbucht:** außerhalb `[START_MS, endMs)` oder gesperrt → keine Zeile. Erstattet → `sale` und `refund`, Summe 0. Sonst `sale` mit aktuellem Kurs und Steuersatz.
2. **Schon verbucht:** Originalbetrag = Betrag (absolut) des frühesten verbuchten Eintrags. Geschuldet = Original, bei Refund oder Sperre 0. Die Differenz zur verbuchten Summe ist immer ein Vielfaches des Originals; je Vielfaches eine eigene Zeile über ±Original (nie eine größere, sonst wird der Originalbetrag später falsch gelesen), mit Kurs, USt.-Satz und Hinweis des frühesten Eintrags. Negativ: `blocked` bei Sperre, `refund` bei Erstattung, sonst `reversal`. Positiv: `reversal`. Differenz 0: keine Zeile. `endMs` gilt hier nicht.

- [ ] **Step 1: `period.test.ts`**

```ts
const at = (s: string) => Date.parse(s);
test("1. März rechnet Januar ab", () => expect(duePeriod(at("2027-03-01T05:00Z"))).toEqual({ year: 2027, month: 1, startMs: at("2026-12-31T23:00Z"), endMs: at("2027-01-31T23:00Z") }));
test("Sommerzeit", () => expect(duePeriod(at("2027-05-01T05:00Z")).endMs).toBe(at("2027-03-31T22:00Z")));
test("Jahreswechsel", () => expect(duePeriod(at("2028-01-01T05:00Z"))).toMatchObject({ year: 2027, month: 11 }));
```

- [ ] **Step 2: `calc.test.ts`** mit Kurs 1.25 und Provision 1428 USD-Cent (= 1142 EUR-Cent):
  - neuer Sale → eine Zeile `sale`, 1428 / 1142
  - `paidAt` = `2027-01-31T23:30Z` → keine Zeile im Januar-Lauf; vor `START_MS` → keine Zeile
  - Refund vor der Abrechnung → `sale` +1142, `refund` −1142
  - verbucht, unverändert → `[]`
  - verbucht, dann Refund, Lauf mit Kurs 1.10 → `refund` −1142 mit `fxRate: 1.25`
  - danach Refund zurückgenommen → `reversal` +1142
  - verbucht, dann gesperrt → `blocked` −1142; gesperrt vor der Abrechnung → `[]`
  - Provisionssatz nach der Abrechnung geändert → `[]`
  - ursprünglicher Sale storniert, nur `refund` −1142 noch verbucht, Zahlung erstattet → `reversal` +1142
  - A: Sale, B: Refund, Refund zurückgenommen, A storniert → zwei `reversal` +1142 (Dokument D); danach B storniert, nur D verbucht → `reversal` −1142
  - `totals` bei 19 %: netto 1142, USt. 217, brutto 1359; gemischte Sätze werden getrennt summiert
- [ ] **Step 3:** FAIL prüfen, umsetzen, PASS prüfen. Stopp: Änderungen zeigen.

### Task 4: Steuertabelle, Validierung und Kurs

**Files:** Create `affiliate_statements/tax.ts`, `affiliate_statements/fx.ts`, `affiliate_billing/validate.ts`; Test `tests/tax.test.ts`, `tests/billing.test.ts`, `tests/fx.test.ts`

**Interfaces — Produces:**

```ts
export type TaxStatus = "regular" | "small_business" | "foreign_business" | "private";
export type TaxResult =
  | { ok: true; documentType: "credit_note" | "commission_statement"; vatRate: number; noteKey: string }
  | { ok: false; reason: "issuer_rule_missing" | "eu_without_vat_id" | "invalid_country" };
export function resolveTax(issuerCountry: string, a: { taxStatus: TaxStatus; country: string; vatId?: string }): TaxResult;
export const TAX_NOTES: Record<string, { de: string; en: string }>;

export type BillingInput = {
  name: string; street: string; zip: string; city: string; country: string; // ISO-2
  taxStatus: TaxStatus; taxNumber?: string; vatId?: string; noVatId?: boolean;
  payoutMethod: "iban" | "paypal"; accountHolder?: string; iban?: string; bic?: string; paypalEmail?: string;
  contactEmail?: string;
};
export function normalizeBilling(input: BillingInput): BillingInput; // trimmen, IBAN/USt-IdNr. ohne Leerzeichen und groß
export function validateBilling(input: BillingInput): { field: keyof BillingInput; message: { de: string; en: string } }[];

export function parseEcbXml(xml: string): { rate: number; date: string }; // wirft bei fehlendem USD-Kurs
export async function fetchEcbRate(): Promise<{ rate: number; date: string }>; // https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml
```

- [ ] **Step 1: Tests**
  - Steuern bei Aussteller `DE`: `regular` → `credit_note`, 0.19; `small_business` → 0, Hinweis enthält „§ 19 UStG“; `foreign_business` AT mit USt-IdNr. → 0, Hinweis „Steuerschuldnerschaft des Leistungsempfängers“; AT ohne → `eu_without_vat_id`; `foreign_business` CH → 0 mit eigenem Hinweis; `private` → `commission_statement`, 0
  - Aussteller `US`, jeder Status → `issuer_rule_missing`
  - IBAN `DE89 3704 0044 0532 0130 00` gültig, `DE89370400440532013001` ungültig
  - `regular` mit Land AT → Fehler auf `country`; `regular` ohne Steuernummer und USt-IdNr. → Fehler auf `taxNumber`; `foreign_business` mit Land DE → Fehler; AT mit `noVatId: true` → kein Fehler
  - `parseEcbXml` mit `<Cube time='2027-03-01'><Cube currency='USD' rate='1.2500'/></Cube>` → `{ rate: 1.25, date: "2027-03-01" }`; ohne USD wirft es
- [ ] **Step 2:** FAIL, umsetzen, PASS. Alle Hinweistexte in `TAX_NOTES` mit Kommentar „vor dem ersten Lauf vom Steuerberater zu bestätigen“. Stopp: Änderungen zeigen.

### Task 5: Schema, Abrechnungsdaten, Aussteller, Löschschutz

**Files:** Modify `schema.ts`, `affiliate_profiles/delete.ts`; Create `affiliate_billing/queries.ts`, `affiliate_billing/mutations.ts`; Test `tests/billing-functions.test.ts`

**Interfaces — Produces Tabellen:**

| Tabelle | Felder | Indizes |
|---|---|---|
| `affiliate_billing` | `affiliateId`, alle Felder aus `BillingInput`, `consentAt?`, `consentBy?` (users), `consentNote?`, `updatedAt` | `by_affiliate` |
| `billing_issuer` | `name, street, zip, city, country, taxNumber?, vatId?, numberPrefix, validFromMs` | `by_valid_from` |
| `affiliate_statement` | `affiliateId, issuerId, kind ("statement"\|"cancellation"), status ("draft"\|"pending"\|"paid"\|"cancelled"), draftReason?, periodYear, periodMonth, number?, documentType?, issuer?, recipient?` (Kopien), `usdCents, netEurCents, vat[], grossEurCents, fxRate, fxDate, issuedAt?, pdfStorageId?, pdfError?, paidAt?, paidMethod?, paidReference?, paidAccount?, cancelledAt?, cancels?, createdAt` | `by_affiliate`, `by_status`, `by_period` |
| `affiliate_statement_item` | `statementId, affiliateId, paymentId` (Referral oder Verlängerung), alle Felder aus `Line`, dazu `appId, paidAt, isRenewal, price, taxPercentage?, storeCommissionPercentage?, proceedsUsd, rateType, rateAmount` | `by_statement`, `by_affiliate` |
| `affiliate_statement_counter` | `prefix, year, value` | `by_prefix_year` |

Dazu an `affiliate_referral` und `affiliate_renewal`: `blocked: v.optional(v.object({ at, by, reason }))`; an `affiliate_profiles`: `openBalanceEurCents: v.optional(v.number())`.

**Interfaces — Produces Funktionen:** `getMine()`, `getForProfile({ profileId })` (Admin), `saveMine({ billing, consent })`, `saveForProfile({ profileId, billing, consentNote? })` (Admin), `listIssuers()`, `saveIssuer({ issuerId?, ... })` (Admin). Intern: `isBillingComplete(row | null): boolean` (Validierung ohne Fehler und `consentAt` gesetzt), `issuerForPayment(issuers, paidAtMs)`: spätester `validFromMs` ≤ `paidAtMs`.

- [ ] **Step 1: Tests**
  - Affiliate A bekommt mit `getMine` nur seine Daten; `getForProfile` als Affiliate, Support und Creator wirft
  - ungültige IBAN → `ConvexError` mit Feldmeldung, nichts gespeichert
  - Zustimmung durch Admin speichert `consentBy` und Notiz; Zustimmung bleibt bei späteren Änderungen erhalten
  - zweiter Aussteller mit gleichem Präfix wird abgelehnt; `validFromMs` muss ein Monatsanfang in Berlin sein; ein Aussteller mit ausgestellten Dokumenten kann nicht mehr geändert werden, nur ein neuer angelegt
  - Löschen eines Profils mit Status `pending`, `paid` oder `cancelled` wirft „Für diesen Affiliate gibt es Abrechnungen. Bitte deaktivieren statt löschen.“, auch über das Löschen des Users; ohne Abrechnungen klappt es und entfernt Abrechnungsdaten und Entwürfe mit
- [ ] **Step 2:** FAIL, umsetzen, PASS. Speichern plant `run.issueForAffiliate` erst ab Task 6, wenn ein Entwurf existiert. Stopp: Änderungen zeigen.

### Task 6: Ausstellen, Lauf und Cron

**Files:** Create `affiliate_statements/issue.ts`, `affiliate_statements/run.ts`, `convex/crons.ts`; Modify `affiliate_billing/mutations.ts`; Test `tests/issue.test.ts`

**Interfaces — Produces:**

```ts
export const issueForProfile: internalMutation // { profileId, endMs, year, month, fxRate, fxDate } → { issued: Id<"affiliate_statement">[]; drafts: number; grossEurCents: number }
export const monthlyRun: internalAction        // {} — Cron und Admin-Knopf
export const issueForAffiliate: internalAction // { profileId } — nach Speichern der Daten oder Storno
```

Ablauf `issueForProfile`: Zahlungen laden (nur `PRODUCTION`, Erstzahlungen mit `hasConverted !== undefined`, Verlängerungen mit `commissionable`, Provision > 0, USD-Cent gerundet) → verbuchte Zeilen aus Abrechnungen mit `kind: "statement"` und Status `pending` oder `paid` → Zahlungen nach Aussteller aufteilen (verbuchte: Aussteller des frühesten Eintrags) → je Aussteller `computeLines` und `totals`:
- Netto ≤ 0: kein Dokument, bestehenden Entwurf löschen, negativen Betrag in `openBalanceEurCents`
- Daten unvollständig, kein Aussteller oder `resolveTax` nicht ok: Entwurf anlegen oder ersetzen, `draftReason` setzen
- sonst: Entwurf löschen, Nummer ziehen, Abrechnung und Zeilen schreiben, `pdf.generate` planen (ab Task 8)

- [ ] **Step 1: Tests**
  - Sale im Januar, Daten vollständig → `pending`, `GS-2027-0001`, Kopien und Zeile vorhanden
  - derselbe Aufruf zweimal → weiterhin eine Abrechnung und Zähler 1; zwei parallele Aufrufe (`Promise.all`) → ebenso
  - Daten fehlen → ein Entwurf ohne Nummer und Zeilen; nächster Monat → weiterhin ein Entwurf mit höherer Summe; Daten ergänzen → Entwurf weg, eine Abrechnung
  - nur Refund offen → kein Dokument, `openBalanceEurCents` −1142; nächster Monat mit neuem Sale verrechnet
  - Sandbox-Zahlung, `flat` und `convertedAt` ohne `hasConverted` → nichts
  - Adresse nach dem Ausstellen geändert → Kopie unverändert
  - Ausstellerwechsel ab Februar: Januar- und Februar-Sale → zwei Dokumente mit eigenen Nummernkreisen; Refund des Januar-Sales → beim alten Aussteller
  - verbuchte Zahlung wird nachträglich `commissionable: false` oder verliert ihre Provision → bleibt trotzdem im Lauf, ein Refund wird verrechnet (Filter gelten nur für noch nie verbuchte Zahlungen)
  - Status nach Ausstellung von `regular` auf `small_business`, dann Refund → Korrekturzeile mit `vatRate: 0.19`
- [ ] **Step 2:** FAIL, umsetzen, PASS.
- [ ] **Step 3:** `monthlyRun`: Kurs holen; bei Fehler `runAfter(3_600_000, …)` und Ende. Danach Affiliates nacheinander mit eigenem `try/catch`; am Ende Ergebnis `{ issued, drafts, failed, grossEurCents }` für die Admin-Meldung. Cron: `crons.cron("affiliate statements", "0 5 1 * *", internal.affiliate_statements.run.monthlyRun, {})`.
- [ ] **Hinweise:** Eine Zahlung kann auf einer Abrechnung mehrere gleiche Korrekturzeilen haben: nie zusammenfassen oder als eindeutig erzwingen. Wirft `computeLines`, wird für den Affiliate nichts ausgestellt, und der Admin sieht den Fehler. `duePeriod` einmal in der Dev-Umgebung aufrufen (`Intl` mit Zeitzone in der Convex-Runtime).
- [ ] **Step 4:** Test: ein Profil wirft, die anderen werden trotzdem ausgestellt und `failed` ist 1. Stopp: Änderungen zeigen.

### Task 7: Status, Storno, Sperren und Abfragen

**Files:** Create `affiliate_statements/admin.ts`, `affiliate_statements/mine.ts`; Test `tests/status.test.ts`

**Interfaces — Produces:**

```ts
// admin.ts (alle requireAdmin)
list({ year, month }) / listOpen() / get({ statementId }) / rerun() / retryPdf({ statementId }) / remind({ profileId })
markPaid({ statementId, reference? }) → nutzt settlePayment(ctx, { statementId, method: "manual", reference })
markUnpaid({ statementId }) ; cancel({ statementId })
setBlocked({ paymentId, blocked, reason? })
// mine.ts (nur eigenes Profil)
list() ; get({ statementId }) ; getPdfUrl({ statementId }) // Eigentümer oder Admin, sonst null
```

- [ ] **Step 1: Tests**
  - `draft → paid`, `paid → cancelled`, `cancelled → paid` werfen; `pending → paid → pending` klappt
  - `markPaid` speichert die aktuelle Bankverbindung in `paidAccount`, auch wenn die IBAN nach dem Ausstellen geändert wurde
  - `cancel`: Original `cancelled`, neues Dokument `kind: "cancellation"` mit nächster Nummer, negierten Summen und Verweis; danach entsteht eine neue Abrechnung über dieselben Zahlungen
  - Sale sperren, dann stornieren → neue Abrechnung ohne ihn; Sale einer bezahlten Abrechnung sperren → nächster Lauf mit `blocked` −1142; Sperre ohne Begründung wirft
  - fremder Affiliate: `get` und `getPdfUrl` liefern `null`; Support bekommt bei allen Admin-Funktionen einen Fehler
  - `mine.get` bei `fixed` enthält weder `price` noch `proceedsUsd`; Entwürfe enthalten keinen Sperrgrund
- [ ] **Step 2:** FAIL, umsetzen, PASS. Stopp: Änderungen zeigen.

### Task 8: PDF

**Files:** Create `affiliate_statements/pdf.ts` (`"use node"`), `affiliate_statements/fonts.ts`; Test `tests/pdf.test.ts` (mit `// @vitest-environment node`)

**Interfaces — Produces:** `renderStatement(data: StatementPdfData): Promise<Uint8Array>` und `generate: internalAction({ statementId, attempt? })`

- [ ] **Step 1:** `pdf-lib` und `@pdf-lib/fontkit` installieren. Noto Sans Regular und Bold (OFL-Lizenz), auf Latin, Latin Extended und € reduziert, als Base64 in `fonts.ts`. Nicht die Standardschriften von `pdf-lib` nutzen, sie können z. B. „Ł“ nicht.
- [ ] **Step 2: Inhalt:** Titel nach Dokumenttyp („Gutschrift“, „Provisionsabrechnung“, „Stornierung zu GS-…“), Aussteller und Empfänger mit Steuernummern, Nummer, Ausstellungsdatum, Abrechnungsmonat; Tabelle je Zeile (Datum, App, Art, Umsatz, Steuern (geschätzt), Store-Gebühr (geschätzt), Netto, Satz, Provision USD, EUR); Summen je USt.-Satz, Gesamtbetrag, Kurs mit Datum, Steuerhinweis, Konto mit letzten 4 Stellen. Ohne Steuerdaten nur „Abzüge gesamt“, bei `fixed` keine Umsatzspalten. Deutsch für DE/AT/CH, sonst Englisch.
- [ ] **Step 3: Tests:** beginnt mit `%PDF`; „Łukasz Şahin“ wirft nicht; 200 Zeilen ergeben mehr als eine Seite. Danach je ein Beispiel für `regular`, `small_business`, `private`, `fixed` und Storno ins Scratchpad rendern und **ansehen**: nichts abgeschnitten, Summen richtig, volle IBAN nirgends.
- [ ] **Step 4:** `generate` speichert über `ctx.storage.store` und setzt `pdfStorageId`. Existiert schon ein PDF: nichts tun. Fehler: bis zu 3 Versuche im Abstand von 5 Minuten, dann `pdfError` und Admin-Push. Stopp: Beispiele zeigen.

### Task 9: Push und E-Mail

**Files:** Create `affiliate_statements/mail.ts`; Modify `notifications/kinds.ts`, `notifications/dispatch.ts`, `apps/mobile/src/app/(menu)/settings.tsx` (`KIND_LABELS`); Aufrufe in Tasks 5–8; Test `tests/statement-notifications.test.ts`

**Interfaces — Produces:** neue Art `affiliate_statement` („Abrechnungen“, Rollen `admin`, `affiliate`); Event `{ type: "affiliate_statement", what: "issued" | "paid" | "cancelled" | "data_missing" | "bank_changed" | "run_done" | "run_failed" | "pdf_failed", profileId?, statementId?, summary? }`; `mail.send: internalAction({ what, profileId, statementId? })`

- [ ] **Step 1: Tests:** `issued` geht nur an den betroffenen Affiliate; `run_done` nur an Admins mit Anzahl und Summe; `bank_changed` nur bei geänderter bestehender IBAN oder PayPal-Adresse, an den Affiliate immer, an Admins nur mit offener Abrechnung; `data_missing` höchstens einmal pro Tag und Affiliate (`notification_throttle`); keine IBAN in irgendeinem Text.
- [ ] **Step 2:** Umsetzen. `issued` erst nach fertigem PDF. E-Mail an `contactEmail`, sonst an die Adresse des Users; Profile ohne Login bekommen das PDF als Anhang. Namen im HTML escapen. E-Mail-Fehler ändern nie den Status.
- [ ] **Step 3:** Prüfen, was ältere App-Versionen in den Einstellungen bei der unbekannten Art anzeigen; bei leerer Zeile Label vom Server als Fallback nutzen. Tests PASS. Stopp: Änderungen zeigen.

### Task 10: Admin-Seite „Payments“

**Files:** Create `apps/web/src/app/admin/(dashboard)/payments/page.tsx`, `components/admin/payments/*`; Modify `AdminSidebar.tsx:137` (Eintrag „Payments“ nach „Affiliates“), `RoleGuard.tsx` (`/admin/payments` in `ADMIN_ONLY_PREFIXES`)

**Interfaces:** Consumes `affiliate_statements/admin.ts`, `affiliate_billing/*`

- [ ] **Step 1:** Liste wie in der Spec: Monatswahl, Zahl und Summe der offenen, Zeile mit Name, Betrag, Status und Aktion („Als bezahlt markieren“ oder „Erinnern“). Offene aus früheren Monaten stehen immer oben. Minusbeträge erscheinen als „−11,42 € offen, wird verrechnet“. Entwürfe nennen den Grund: „Daten fehlen“, „Steuerregel fehlt“, „Kein Aussteller“, „Land prüfen“ oder „USt-IdNr. klären“.
- [ ] **Step 2:** Detail: Zeilen, Summen, Kurs, aktuelle Bankverbindung mit Kopieren-Knopf, PDF, PDF-Fehler mit „Erneut erzeugen“, Sales sperren mit Begründung, Stornieren mit Bestätigung, Abrechnungsdaten bearbeiten.
- [ ] **Step 3:** Aussteller verwalten und „Lauf erneut starten“. Ohne Aussteller zeigt die Seite einen Hinweis mit Formular.
- [ ] **Step 4:** Im Browser gegen Dev prüfen: leer, Entwurf, ausstehend, bezahlt, storniert, schmale Breite. Typen ok. Stopp: Screenshots zeigen.

### Task 11: Affiliate-Web-Dashboard

**Files:** Create `components/affiliate/BillingForm.tsx`, `components/affiliate/PayoutList.tsx`; Modify `apps/web/src/app/admin/(dashboard)/affiliate/page.tsx`

- [ ] **Step 1:** `BillingForm` zeigt je Steuerstatus nur nötige Felder, Fehler direkt am Feld (dieselbe `validateBilling` wie das Backend) und die Zustimmung als Pflicht-Checkbox: „Ich bin einverstanden, dass NorthByte Studio die Abrechnungen über meine Provisionen als Gutschrift ausstellt.“ Task 10 nutzt das Formular mit.
- [ ] **Step 2:** `PayoutList` mit Monat, Betrag, Status, PDF und aufklappbarer Aufschlüsselung. Hinweis „Ergänze deine Abrechnungsdaten, damit wir dich auszahlen können“ nur bei fehlenden Daten und nicht bei reinen `flat`-Profilen.
- [ ] **Step 3:** Als Affiliate im Browser prüfen. Stopp: Screenshots zeigen.

### Task 12: Mobile-App

**Files:** Create `apps/mobile/src/app/billing.tsx`, `apps/mobile/src/app/payout/[id].tsx`, `components/PayoutList.tsx`; Modify `components/AffiliateHome.tsx`, `app/(menu)/settings.tsx`, `app/_layout.tsx`

Die Dateien `_layout.tsx` und mehrere Affiliate-Komponenten haben schon nicht committete Änderungen des Users: nur ergänzen, nichts zurücksetzen.

- [ ] **Step 1:** Einstellungen → „Abrechnungsdaten“ (nur Affiliates) mit denselben Feldern und Regeln wie im Web, passende Tastaturen, Felder bleiben über der Tastatur sichtbar, Eingaben bleiben bei Fehlern erhalten.
- [ ] **Step 2:** Startseite → „Auszahlungen“ mit den letzten 3 und „Alle anzeigen“; Detail mit Aufschlüsselung; PDF über `expo-web-browser`. Push `issued`, `paid`, `cancelled` öffnet `/payout/<id>`, `data_missing` öffnet `/billing`.
- [ ] **Step 3:** Auf iOS-Simulator und Android prüfen, Deutsch und Englisch. Typen ok. Stopp: Screenshots zeigen.

### Task 13: Vertrag und Probelauf

**Files:** Modify `affiliate-vertrag.html` (§ 3, § 4)

- [ ] **Step 1:** § 3: Proceeds nach Mehrwertsteuer und Store-Gebühr, Verlängerungen als Option, Ende mit der Deaktivierung. § 4: Gutschriftverfahren mit Zustimmung und Widerspruchsrecht, ein Monat Haltefrist, Auszahlung in EUR, Verrechnung späterer Refunds; Mindestauszahlung entfernen.
- [ ] **Step 2: Probelauf auf der Dev-Umgebung** mit Testempfängern: Sales, Refund vor und nach Abrechnung, fehlende Daten, Storno. Summen mit einer Handrechnung vergleichen, PDF und E-Mails ansehen. Dafür `issueForProfile` mit festen Werten für Januar 2027 aufrufen.
- [ ] **Step 3: Übergabe an den User, vor dem 1. März 2027:**
  - Steuerberater hat Tabelle, Texte, Korrekturzeilen, E-Rechnung und LLC-Regeln bestätigt
  - Vertragstext rechtlich geprüft, Affiliates über die neue Berechnung informiert
  - Aussteller in Prod eingetragen
  - Convex, Web und App in dieser Reihenfolge veröffentlicht

### Task 14: Verlängerungen schon in der Einladung einstellen

Nachträglich vom User gewünscht (2026-12-30). Wird direkt nach Task 5 umgesetzt, weil eine Einladung noch offen ist.

**Files:** Modify `schema.ts` (`user_invites.commissionOnRenewals: v.optional(v.boolean())`), `user_invites/actions.ts`, `user_invites/mutations.ts`, `users/mutations.ts`, `apps/web/src/app/admin/(dashboard)/users/page.tsx`; Test `tests/invites.test.ts`

**Interfaces:** Produces `user_invites.mutations.setCommissionOnRenewals({ inviteId, commissionOnRenewals })` (Admin, nur offene Affiliate-Einladungen); `create` und `createAndSend` nehmen `commissionOnRenewals?: boolean` an.

- [ ] **Step 1: Tests**
  - Einladung mit `true` angenommen → Profil mit `commissionOnRenewals: true`; ohne Angabe → wie bisher nur erste Zahlung
  - offene Einladung nachträglich auf `true` gestellt, dann angenommen → Profil `true`
  - angenommene Einladung, andere Rolle oder Aufruf ohne Admin → Fehler, nichts geändert
- [ ] **Step 2:** FAIL, umsetzen, PASS.
- [ ] **Step 3:** Im Einladungsformular bei Rolle Affiliate den vorhandenen `RenewalToggle` zeigen (Standard: aus). In der Liste offener Einladungen den Wert anzeigen und umschaltbar machen, ohne neue Einladung und ohne neue E-Mail.
- [ ] **Step 4:** Typen in Backend und Web ok. Stopp: Änderungen zeigen.
