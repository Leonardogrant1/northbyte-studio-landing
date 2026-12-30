# Design: Affiliate-Payments (automatische Gutschriften)

**Datum:** 2026-12-30
**Status:** Freigegeben am 2026-12-30

Markierung: **[User]** = vom User entschieden. **[Vorschlag]** = Festlegung von Claude, im Gespräch gezeigt oder hier neu; bitte beim Lesen prüfen.

## Ziel

Affiliates bekommen jeden Monat automatisch eine Abrechnung mit PDF, wie bei Apple oder Shopify, ohne selbst eine Rechnung zu schreiben. Der Admin sieht unter „Payments“, wem er was schuldet. Langfristig soll auch die Überweisung automatisch laufen.

**Jetzt:** Abrechnungsdaten, monatlicher Lauf, PDF, Status, Ansichten für Admin und Affiliate, Benachrichtigungen, Provision nach Steuern.

**Nicht jetzt:**
- Überweisung per Bank-API und Weiterleitung des Gewinns auf ein zweites Konto (später, voraussichtlich Mercury oder Wise Business) **[User]**
- Mindestbetrag **[User]**
- Pauschal-Deals (`flat`); frühere Provisionen dieser Affiliates werden abgerechnet
- E-Rechnung (ZUGFeRD/XRechnung)
- Payments-Verwaltung für Admins in der Mobile-App

**Darf nicht passieren:** eine Zahlung wird doppelt abgerechnet; ein ausgestelltes Dokument ändert sich nachträglich; ein Affiliate sieht Daten eines anderen.

## Ansätze

- **A: Im eigenen System — gewählt [User].** Convex-Cron friert Zahlen ein, vergibt Nummern, speichert das PDF. Passt zu App und Admin, keine laufenden Kosten. Pflichtangaben und Aufbewahrung liegen bei uns.
- **B: Buchhaltungstool** (Lexware Office, sevDesk). Dokumente direkt in der Buchhaltung, aber monatliche Kosten und ungeprüfte API-Unterstützung für Gutschriften.
- **Verworfen: Berechnung beim Öffnen.** Spätere Refunds würden alte Gutschriften verändern.

## Regeln der Abrechnung

1. **Haltefrist [User]:** Am 1. März werden die Zahlungen aus Januar abgerechnet, am 1. April die aus Februar usw. Monatsgrenzen in `Europe/Berlin`.
2. **Start [User]:** Es zählen nur Zahlungen ab 1. Januar 2027. Erster Lauf: 1. März 2027. Alles davor, auch spätere Refunds dazu, regelt der User von Hand.
3. **Datum:** Es gilt das Zahlungsdatum: `convertedAt` bei `affiliate_referral`, `createdAt` bei `affiliate_renewal`. Nicht das Werbedatum wie in `computeStats`.
4. **Welche Zahlungen:** nur `PRODUCTION` (fehlend = PRODUCTION), Erstzahlungen mit gesetztem `hasConverted` (true oder false), Verlängerungen mit `commissionable`, jeweils mit Provision > 0. `convertedAt` ohne `hasConverted` (alter Weg über `handleUpdate`) zählt wie bisher nicht.
5. **Saldo-Regel (Kern):** Pro Zahlung gilt: *Zeile = heute geschuldete Provision − bereits auf ausgestellten Abrechnungen verbuchte Provision.* Geschuldet ist 0, wenn die Zahlung erstattet oder vom Admin gesperrt ist. Der Lauf betrachtet alle Zahlungen vom Startdatum bis zum Ende des Abrechnungsmonats. Daraus folgt:
   - noch nicht abgerechneter Sale: positive Zeile
   - Refund nach der Abrechnung: negative Zeile
   - zurückgenommener Refund: wieder positive Zeile
   - Sale nachträglich gesperrt (z. B. Betrug): negative Zeile, auch wenn schon bezahlt
   - mehrfacher Lauf: keine zusätzliche Zeile

   Für Refunds bereits verbuchter Zahlungen gilt keine Haltefrist.
6. **Refund innerhalb der Haltefrist:** erscheint als Sale und Refund mit Summe 0, damit der Affiliate ihn sieht. Diese Zahlung gilt danach als verbucht.
7. **Summe ≤ 0:** Es entsteht kein Dokument. Nichts wird verbucht, der nächste Lauf nimmt dieselben Zahlungen automatisch wieder mit. Der Admin sieht den offenen Minusbetrag.
8. **Rundung:** Jede Zeile wird in USD und EUR auf Cent gerundet, die Summe ist die Summe der EUR-Zeilen.

### Währung [Vorschlag]

Provisionen sind in USD, ausgezahlt wird in EUR. Es gilt der letzte veröffentlichte EZB-Referenzkurs am Ausstellungstag; Kurs und Kursdatum stehen auf dem PDF. Korrekturzeilen verwenden den Kurs der ursprünglichen Abrechnung, damit sich Sale und Refund genau aufheben. Ist der Kurs nicht abrufbar, wird nicht ausgestellt, sondern stündlich neu versucht.

### Provision nach Steuern [User: für alle Affiliates]

Heute gilt `price × takehomePercentage × Satz`. RevenueCat führt `takehome_percentage` als veraltet; empfohlen ist `price × (1 − tax_percentage − commission_percentage)`.

- Webhook und Schema speichern zusätzlich `taxPercentage` und `storeCommissionPercentage` (beide optional) an Referral und Verlängerung.
- `commissionForPayment` nutzt die neue Formel, wenn beide Werte da sind, sonst die alte. Bestehende Zahlungen ändern sich nicht. Dashboard und Abrechnung nutzen dieselbe Funktion.
- `fixed` bleibt unverändert.
- Umsatz abzüglich Steuern und Gebühr (`proceeds`) in der Admin-Übersicht folgt derselben Formel.
- Beide Werte sind Schätzungen von RevenueCat; das PDF nennt sie „geschätzt“. Fehlen sie, zeigt die Aufschlüsselung nur „Abzüge gesamt“.
- **Reihenfolge:** Diese Änderung zuerst ausliefern. Januar-Zahlungen, die vorher eintreffen, werden nach der alten Formel abgerechnet.

## Status

```
Entwurf („Daten fehlen“) → Ausstehend ⇄ Bezahlt
                               ↓
                           Storniert
```

- **Entwurf:** Betrag positiv, aber Abrechnungsdaten fehlen oder es gibt keine freigegebene Steuerregel. Keine Nummer, kein PDF, nichts verbucht. Pro Affiliate und Aussteller höchstens ein Entwurf; der nächste Lauf erweitert seinen Zeitraum. Sobald die Daten vollständig sind, wird sofort neu berechnet und ausgestellt.
- **Ausstehend:** Nummer, Zeilen, Kurs, Aussteller, Empfänger und Steuertext sind eingefroren. Zeilen gelten als verbucht.
- **Bezahlt:** vom Admin gesetzt, mit Datum, optionaler Referenz und der dabei verwendeten Bankverbindung. Bei Fehlklick zurück auf „Ausstehend“.
- **Storniert:** nur aus „Ausstehend“. Das Original bleibt erhalten, zusätzlich entsteht ein Storno-Dokument mit eigener Nummer. Die Zeilen werden wieder frei, und eine neue Abrechnung wird sofort berechnet.

**Einzelne Sales sperren [Vorschlag]:** In der Detailansicht kann der Admin einen Sale mit Begründung sperren und wieder freigeben. Die übrigen Sales bleiben unberührt. Bei einer noch offenen Abrechnung sperrt er den Sale und storniert, die neue Abrechnung kommt dann ohne ihn. Bei einer bezahlten wird der Betrag mit der nächsten verrechnet.

## Daten (Convex)

**`affiliate_billing`** (eine Zeile pro Profil) **[User: eigene Tabelle]**
Name/Firma, Adresse, Land, Steuerstatus (`regular` | `small_business` | `foreign_business` | `private`), Steuernummer, USt-IdNr., Kontoinhaber, IBAN, BIC, alternativ PayPal-E-Mail, Kontakt-E-Mail, Zustimmung zum Gutschriftverfahren (Zeitpunkt, wer sie eingetragen hat, optionale Notiz), `updatedAt`.

Pflicht: Name, Adresse, Land, Steuerstatus, ein Zahlungsweg, Zustimmung. `regular` und `small_business`: Steuernummer oder USt-IdNr. und Land Deutschland. `foreign_business`: Land außerhalb Deutschlands, in der EU zusätzlich USt-IdNr. oder die Angabe „habe keine“. IBAN mit Prüfsumme; die USt-IdNr. wird nur auf das Format geprüft.

Der Admin darf eine anderswo erteilte Zustimmung mit Notiz eintragen. Profile ohne Login, die auf Provision umgestellt wurden, erhalten das PDF an die Kontakt-E-Mail.

**`billing_issuer`**: Name, Adresse, Land, Steuernummer, USt-IdNr., Nummernpräfix, „gilt ab“ (Monat). Für jeden Monat ist genau ein Aussteller zuständig.

**`affiliate_statement`**: Profil, Status, Zeitraum, Nummer, Dokumenttyp, Aussteller- und Empfängerkopie, Summen (USD, EUR netto, USt., brutto), Kurs, Kursdatum, Steuertext, PDF-Verweis, Zeitpunkte, Zahlungsangaben, Verweis auf Storno.

**`affiliate_statement_item`**: Abrechnung, Verweis auf die Zahlung, Art (Sale, Refund, Rücknahme), App, Datum, neuer Kunde/Verlängerung, Preis, Steuern, Store-Gebühr, Netto, Satz, Provision USD/EUR, Kurs, USt.-Satz und Steuertext. Index auf die Zahlung.

**Sperre** an der Zahlung (Referral oder Verlängerung): Zeitpunkt, Admin, Begründung.

**Nummernzähler** pro Präfix und Jahr. Die Nummer wird in derselben Mutation vergeben, die die Abrechnung ausstellt, damit keine Lücken entstehen. Format: `GS-2027-0001`.

## Aussteller und Steuern

Der User gründet bald eine LLC **[User]**. Mit dem Aussteller ändern sich Nummernkreis, Pflichtangaben und Steuerregeln. Ein neuer Aussteller wird deshalb im Admin mit „gilt ab“ angelegt; alte Dokumente behalten ihre Kopie.

**Wechsel [Vorschlag]:** Entscheidend ist der Monat der Zahlung, nicht der des Laufs. Zahlungen vor dem Wechsel rechnet weiter der alte Aussteller ab, ebenso Korrekturen und Stornos zu seinen Dokumenten. Rund um den Wechsel kann ein Affiliate deshalb zwei Abrechnungen bekommen; Saldo und Minusbeträge laufen je Aussteller getrennt.

Die Steuerregeln stehen als Tabelle im Code, nach Land des Ausstellers und Status des Affiliates:

| Aussteller | Affiliate | Dokument | USt. |
|---|---|---|---|
| DE | `regular` | Gutschrift | 19 % zusätzlich zur Provision |
| DE | `small_business` | Gutschrift | keine, Hinweis § 19 UStG |
| DE | `foreign_business`, EU | Gutschrift | keine, „Steuerschuldnerschaft des Leistungsempfängers“ |
| DE | `foreign_business`, EU ohne USt-IdNr. | offen | offen, bleibt Entwurf |
| DE | `foreign_business`, Drittland | Gutschrift | keine, eigener Hinweis |
| DE | `private` | Provisionsabrechnung | keine |
| LLC (US) | alle | offen | offen, erst nach Klärung |

Korrekturzeilen übernehmen USt.-Satz und Steuertext der ursprünglichen Zeile, auch wenn sich der Steuerstatus inzwischen geändert hat. Das PDF weist die Summen je USt.-Satz aus.

Ohne passende Regel bleibt eine Abrechnung Entwurf, und der Admin sieht den Grund. So kann nach dem Wechsel zur LLC kein Dokument mit falschem Steuertext entstehen.

**Vor dem ersten echten Lauf vom Steuerberater zu bestätigen:** die Tabelle und die Texte, Behandlung von „Privatpersonen“ und EU-Unternehmen ohne USt-IdNr., Korrekturzeilen für frühere Monate, Pflicht zur E-Rechnung, Regeln für die LLC.

## Ablauf

1. Cron am 1. jedes Monats morgens. Pro Affiliate ein eigener Schritt, damit ein Fehler die anderen nicht stoppt. Beliebig oft wiederholbar; im Admin gibt es „Lauf erneut starten“.
2. Kurs holen, dann in einer Mutation: Zeilen berechnen, Nummer vergeben, einfrieren.
3. PDF erzeugen und in Convex File Storage ablegen. Schlägt das fehl, wird nur das PDF erneut erzeugt, die Nummer bleibt.
4. Danach benachrichtigen.

Das PDF kommt **nicht** in den öffentlichen R2-Bucket (`media.northbyte.studio`). Seinen Link liefert nur eine Funktion, die Login und Eigentümer prüft. Bankdaten erscheinen im PDF gekürzt (letzte 4 Stellen).

„Als bezahlt markieren“ ist eine einzige Backend-Funktion mit einem Feld für den Zahlungsweg (`manual`). Eine Bankanbindung ruft später dieselbe Funktion auf.

## Oberflächen

### Admin: neue Seite „Payments“ (Web, nur Admins)

```
Januar 2027 · 3 offen · 214,60 €              [Lauf erneut starten]
  Lena   71,20 €   Ausstehend     [Als bezahlt markieren]
  Tom    98,40 €   Daten fehlen   [Erinnern]
  Mia    45,00 €   Bezahlt am 3.3.
```

Detailansicht: alle Zeilen, Summen, Kurs, Bankverbindung zum Kopieren, PDF, Stornieren, einzelne Sales sperren. Der Admin kann Abrechnungsdaten jedes Affiliates bearbeiten und den Aussteller verwalten.

### Affiliate: Mobile-App **[User]** und Web-Dashboard **[Vorschlag]**

- **Abrechnungsdaten** (App: Einstellungen): Formular, das je nach Steuerstatus nur die nötigen Felder zeigt.
- **Auszahlungen** (App: Startseite): Liste mit Monat, Betrag, Status, PDF.
- Fehlen Daten: „Ergänze deine Abrechnungsdaten, damit wir dich auszahlen können“.
- Auch im Web, damit Affiliates ihre Daten ohne neues App-Release eintragen können.

### Aufschlüsselung **[User: volle Aufschlüsselung]**

Das PDF ist eine Datei mit zwei Teilen **[User]**: Seite 1 ist die Gutschrift mit Zusammenfassung (Verkäufe, Verlängerungen, Erstattungen, Steuern, Store-Gebühren, Netto, Provision), ab Seite 2 folgt „Anlage: Einzelaufstellung“ mit jeder Transaktion.

```
Umsatz − Steuern (geschätzt) − Store-Gebühr (geschätzt) = Netto → 20 % Provision
```

Bei `fixed` nur Anzahl und Provision, ohne Umsatz. Die übrigen Dashboard-Abfragen (`getMyStats`, `getMyPayments`) verbergen den Umsatz weiterhin.

### Benachrichtigungen

- Affiliate, Push und E-Mail: neue Abrechnung, bezahlt, storniert, Daten fehlen, Bankverbindung geändert.
- Admin, Push: Lauf fertig mit Anzahl und Summe; Lauf oder PDF fehlgeschlagen; Bankverbindung eines Affiliates mit offener Abrechnung geändert.
- Pushes laufen über das bestehende System in `notifications/`, E-Mails über nodemailer wie in `user_invites/actions.ts`.
- PDF und E-Mail: Deutsch für DE/AT/CH, sonst Englisch.

## Schutz und Löschen

- Abrechnungsdaten: nur der Affiliate selbst und Admins. Support und Creator haben keinen Zugriff.
- `deleteAffiliateProfile` löscht heute Referrals und Verlängerungen mit. Gibt es ausgestellte Abrechnungen, wird das Löschen künftig mit einer verständlichen Meldung verweigert; stattdessen deaktivieren. Das gilt für alle Wege, die diese Funktion aufrufen, auch das Löschen des Users.
- **Deaktivierung [User]:** nur durch den Admin, nie automatisch. Solange ein Affiliate aktiv ist, läuft die Provision auf Verlängerungen ohne zeitliches Ende (einem Affiliate ausdrücklich so zugesagt).
- Zahlungen nach der Deaktivierung bringen keine Provision, frühere werden normal abgerechnet. Ob eine Zahlung zählt, wird beim Eintreffen an ihr festgehalten (bei Verlängerungen `commissionable`, bei Erstzahlungen ein entsprechendes Feld); späteres Reaktivieren ändert Altes nicht.
- Vor dem Deaktivieren weist ein Dialog darauf hin, dass damit auch Verlängerungen keine Provision mehr bringen.

## Vertrag

§ 4 in `affiliate-vertrag.html` wird angepasst: NorthByte stellt die Gutschrift aus, der Affiliate stimmt dem Verfahren zu, ein Monat Haltefrist, Auszahlung in EUR. Bestehende Affiliates stimmen im Formular der Abrechnungsdaten zu. § 3 wird an den Code angeglichen: Abzug von Steuern ausdrücklich nennen, Provision auf Verlängerungen als Option, Ende der Provision mit der Deaktivierung. Der Text muss rechtlich geprüft werden.

## Prüfung

Das Projekt hat keine automatischen Tests. Für die reine Rechenlogik (Saldo-Regel, Rundung, Monatsgrenzen, Steuerregeln, Provision) werden sie eingeführt. Mindestens: Refund vor und nach der Abrechnung, zurückgenommener Refund, doppelter Lauf, Summe ≤ 0, Storno, gesperrter Sale vor und nach der Bezahlung, geänderter Steuerstatus, Ausstellerwechsel, fehlende Steuerdaten. Vor dem 1. März ein Probelauf in der Entwicklungsumgebung mit Beispieldaten.

## Dem Umsetzenden überlassen

PDF-Bibliothek (muss in Convex-Node-Actions laufen), Test-Runner, Quelle für den EZB-Kurs, genaue Feldnamen, Gestaltung innerhalb des bestehenden Designs, genaue Uhrzeit des Laufs.

## Sprache **[User]**

Deutsch und Englisch. PDF und E-Mails richten sich nach dem Land des Affiliates (DE, AT, CH deutsch, sonst englisch), App und Push nach der Sprache des Geräts, das Web-Dashboard für Affiliates nach der Browsersprache (deutsch, sonst englisch). Die Admin-Seiten bleiben deutsch.

## Seiten für Affiliates **[User]**

Drei Seiten statt einer: „Dashboard“ (Statistik, Promo-Code), „Dokumente“ (Postfach mit Gutschriften und Stornierungen, Zähler für ungeöffnete) und „Einstellungen“ (Abrechnungsdaten, Punkt bei fehlenden Daten). E-Mails verlinken direkt auf die passende Seite. Die App bekommt dieselbe Aufteilung.
