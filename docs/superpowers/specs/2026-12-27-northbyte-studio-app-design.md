# NorthByte Studio App – Konzept

## Warum
- Leonardo bekommt nicht mit, wenn Bugs, Feature-Wünsche oder Tickets eingehen.
- Affiliates sollen motiviert werden: Push bei jedem neuen Verdienst, wie bei RevenueCat.
- Kommunikation und später Auszahlungsbelege sollen im eigenen System liegen statt in Discord.

## Umfang

**Version 1**
- Login mit bestehendem Account (E-Mail + Passwort, bei Bedarf Authenticator-Code). Kein Onboarding, keine Registrierung.
- Ansichten je Rolle:
  - Affiliate: Verdienst, Statistik mit Zeitraum, Code kopieren, letzte Zahlungen.
  - Admin: Affiliate-Übersicht, Bugs, Features (ansehen, Status ändern), Tickets (lesen, antworten, schließen).
  - Support: Tickets der zugewiesenen Apps.
  - Creator: eigenes Dashboard, nur lesend.
- Push je Rolle, jede Art einzeln abschaltbar. Antippen öffnet den passenden Bildschirm.

**Version 2 – Channels:** allgemein, pro App, pro Rolle. Nur Admins schreiben, alle anderen reagieren mit Emojis. Push pro Channel stummschaltbar.

**Version 3 – Auszahlungen:** Belege in der App. Eigenes Konzept nach Rücksprache mit dem Steuerberater.

**Nicht enthalten:** Schreiben durch Affiliates, Registrierung in der App, Apps/Medien/Posts verwalten (bleibt im Web).

## Ansätze
1. **Expo-App im selben Repo (`apps/mobile`)** – gewählt. Nutzt Backend-Typen und Rechte direkt, Setup von JEMP bekannt.
2. Eigenes Repo – sauber getrennt, aber Backend-Typen müssten synchron gehalten werden.
3. Web-App auf dem Homescreen – kein Store, aber Push auf dem iPhone unzuverlässiger und weniger App-Gefühl.

## Push

| Ereignis | Admin | Affiliate | Support |
|---|---|---|---|
| Neuer Bug / Feature-Wunsch | ✓ | | |
| Neues Ticket, Nutzer-Antwort | ✓ | | ✓ (zugewiesene Apps) |
| Zahlung mit Provision | ✓ | ✓ (eigene, mit Betrag) | |
| Neuer Trial, Erstattung | | ✓ (eigene) | |

- Eine zentrale interne Convex-Funktion bekommt Ereignis und Bezug, bestimmt Empfänger über Rolle und Zuordnung, prüft Einstellungen und verschickt über den Expo Push Service.
- Ausgelöst per `ctx.scheduler.runAfter(0, …)` in den vorhandenen Mutationen. Schlägt Push fehl, bleibt der Vorgang gespeichert.
- Neue Tabellen: `push_tokens` (Gerät je Nutzer) und `notification_settings` (nur Abweichungen, Standard ist an).
- Abmelden entfernt das Gerät, ungültige Tokens werden gelöscht, beim Löschen eines Users beides mit.
- Push-Texte enthalten keine E-Mail-Adressen und keine Beschreibungen.
- Sandbox-Zahlungen lösen in Prod keinen Push aus.
- `bugs.create` und `features.create` sind öffentlich: Pro App höchstens ein Push pro Minute, damit Spam nicht durchschlägt.
- Provision im Push nutzt dieselbe Berechnung wie die Statistik.

## Rechte
Alle Abfragen prüfen die Rolle im Backend, die App blendet nur aus. Affiliates sehen weder Umsatz noch Netto oder Daten anderer Affiliates.

## Verteilung
- Start: TestFlight und interner Test bei Google Play. Später nicht gelistete App im App Store.
- App-ID-Vorschlag: `studio.northbyte.app`.
- Apple braucht für externe Tester einen Demo-Login (Affiliate mit Beispieldaten).

## Von Leonardo
- Expo-Projekt anlegen (`eas init`), Apple- und Google-Zugang beim ersten Build bestätigen.
- In Clerk prüfen, ob native Apps erlaubt sind (Native API).
- Android-Push: Firebase-Projekt mit Zugangsdaten.

## Entscheidungen von Claude, bitte prüfen
- Design dunkel wie das Admin-Panel, Texte auf Deutsch.
- Entwicklung gegen Convex Dev, Store-Builds gegen Prod.
- Pauschal-Affiliates ohne Login bekommen keinen Zugang; dafür müsste es erst einen Account geben.
- Admins bekommen Affiliate-Zahlungen standardmäßig, können sie aber abschalten.

## Fertig, wenn
- Jede Rolle sich anmelden kann und nur ihre Daten sieht.
- Ein Testkauf in Dev beim Affiliate einen Push mit richtigem Betrag auslöst.
- Ein neuer Bug, Feature-Wunsch und ein Ticket beim Admin ankommen und sich per Antippen öffnen.
- Abgeschaltete Arten nicht mehr ankommen.
