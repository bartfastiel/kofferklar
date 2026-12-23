# Optimierung Dezember 2026

Zweig `optimierung-2026-12`, von `origin/main` (254b298) aus. Nicht gepusht, nicht ausgerollt. Alte Zweige
(`optimierung`, `opt/*`) sind unverändert; ihre uncommittete Arbeit liegt dort als WIP-Commit.

## Erledigt

| Punkt | Befund am heutigen Code | Test |
| --- | --- | --- |
| Neuaufbau nach dem Abhaken | Die Liste selbst war schon behoben (das Original vergleicht den Inhalt). Die Kopfzeile wurde weiter bei jedem Abgleich neu gebaut und verlor den Fokus | `tests/e2e/sync.spec.ts` |
| Änderung von anderen | Ganze Seite neu: Fokus, aufgeklappte Abschnitte und Suchtext weg | `tests/e2e/sync.spec.ts` |
| Abmelden | Löschte das Gerät, auch wenn eine Änderung während eines laufenden Abgleichs noch nicht gesendet war | `tests/e2e/logout.spec.ts` |
| Schnelles Abhaken | Ein Haken während des Neuladens oder aus einem zweiten Fenster konnte überschrieben werden | `tests/unit/state.test.ts` |
| Beschädigte Datensätze | Server nahm sie an, sie legten die Liste auf allen Geräten lahm; ein zu großer blockierte den ganzen Abgleich (`opt/security`, `opt/perf`) | `server/test/security.test.ts`, `tests/unit/store.test.ts` |
| Bekannte Namen | „Nur diesmal“ legte Doppelte an; gewählte Priorität, Kategorie und Menge gingen verloren; neuer Gegenstand mit vorhandenem Namen | `tests/unit/learn.test.ts`, `tests/e2e/names.spec.ts` |
| Neues Gerät | Zeigte vor dem ersten Abgleich eine leere Liste; Import ohne Abgleich hätte alles verdoppelt (`opt/frame`) | `tests/e2e/frame.spec.ts` |
| Konfigurator | Antworten gingen beim Neuladen verloren; „Arbeiten“ blieb nach Wechsel von Dienstreise auf Urlaub gewählt; Doppeltipp legte zwei Reisen an (`opt/wizard`, ohne die sichtbaren Zusätze) | `tests/unit/wizard.test.ts`, `tests/e2e/wizard.spec.ts` |
| Textformat | Notiz mit Zeilenumbruch wurde beim Export zu eigenen Gegenständen | `tests/unit/plan.test.ts` |
| Barrierefreiheit | Alle Seiten hell und dunkel geprüft, ein Fund (Angaben-Link) behoben | `tests/e2e/pages.spec.ts` |
| Tempo | Speichern liest nicht mehr die ganze Datenbank neu ein (mit „Schnelles Abhaken“ erledigt) | `tests/unit/state.test.ts` |
| Manifest | Feste Kennung und Verknüpfung „Neue Reise“ (`opt/perf`) | keiner, nur Syntax geprüft |

Stand: 49 Unit- und Servertests und 18 E2E-Tests laufen, dazu ein E2E-Test für den Wechsel von der bisherigen Version
(nur mit `OLD_DIST`, siehe unten).

## Nachtrag 23.12.: mehrere Benutzer (Zweig `optimierung-mehrbenutzer`, auf `main` a98f640)

| Punkt | Befund | Test |
| --- | --- | --- |
| Personen und Formprüfung | Die Formprüfung dieses Zweigs kannte Personen nicht und hätte sie abgewiesen; jetzt geprüft und angenommen | `server/test/security.test.ts` |
| Wer kommt mit | Zwei Geräte ändern gleichzeitig die Mitreisenden: eine Änderung ging verloren | `tests/unit/merge-people.test.ts` |
| Antworten einer Reise | Verschiedene Antworten gleichzeitig geändert: nur die spätere blieb | `tests/unit/merge-answers.test.ts` |
| Löschen | Rückgängig für Gegenstände, Reisen, Listen und Personen | `tests/e2e/undo.spec.ts` (ohne Personen) |
| Formulare | „Etwas fehlt?“ und „Bearbeiten“ behalten Eingaben als Entwurf | `tests/e2e/drafts.spec.ts` |
| Navigation | Aus „Personen verwalten“ zurück in die Liste; Seitentitel je Seite | `tests/e2e/drafts.spec.ts` |
| Personen | Umbenennen verschluckt keinen Tipp mehr, doppelte Namen abgelehnt, Hinweise ohne Verbindung | keiner |

Noch offen:

- Zwei Personen bearbeiten denselben Gegenstand gleichzeitig: Die spätere Fassung ersetzt die frühere ganz.
  Plan: `touched` je Feld wie bei Reisen.
- Wer entfernt wird, kann noch nicht gesendete Änderungen nicht mehr abgeben.
- Dinge, die nur einer gelöschten Person gehören, fehlen auf Listen mit Mitreisenden.
- Kommen erst später Personen dazu, wirken Haken bei Dingen je Person wie nicht gesetzt.

## Nicht übernommen

- CI aus `optimierung` (fc48445): Das Original hat inzwischen eine eigene.
- Getrennte Einträge für das Symbol aus `opt/perf`: Das Symbol bleibt, wie es ist.
- `opt/items`, `opt/trip`: enthalten keine eigenen Änderungen.

## Offen

- Siehe Nachtrag. Auf echten Geräten und mit echten Daten wurde nicht geprüft.

## Entscheidungen für Daniel

- **Gelöschte Reise, auf einem anderen Gerät offline weiter abgehakt:** Heute gewinnt die spätere Änderung, die Reise
  kommt also zurück, aber ohne ihre eigenen Einträge. Alternative: Gelöscht bleibt gelöscht, dann gehen Einträge
  verloren, die jemand in der Zwischenzeit offline ergänzt hat. Unverändert gelassen.
- **Rolle „reader“** (nur über die Kommandozeile): Die App lässt Änderungen zu, der Server verwirft sie still. Solange
  niemand diese Rolle hat, ist nichts zu tun.
- **Übernehmen:** Den Zweig nach `main` bringen. Jeder Push auf `main` geht sofort live.

## Prüfung vor der Übernahme

Unabhängige Durchsicht aller Änderungen gegenüber `origin/main` (254b298) am 15.12.2026, Schwerpunkt Abgleich, offline
gemachte Änderungen, Abmelden und Wechsel alter Geräte. Hinweis: Das lokale `main` steht hinter `origin/main`; ein
Vergleich mit `main` zeigt deshalb auch längst übernommene Änderungen.

**Empfehlung: Ja, übernehmen.** Bei der Durchsicht fand sich kein neuer Fehler, der Daten verliert. Die drei Abläufe unten
sind nachgestellt und als Tests festgehalten. Code musste nicht geändert werden.

| Geprüft | Ergebnis | Test |
| --- | --- | --- |
| Gerät mit der bisherigen Version, Liste geladen, offline abgehakt und ergänzt, dann Wechsel auf die neue Version ohne Verbindung zum Server | Öffnet sofort mit allen Daten (kein „wird geladen“), der Haken ist da; mit Verbindung kommt alles auf dem Server an; danach räumt Abmelden das Gerät ohne Warnung | `tests/e2e/upgrade.spec.ts` (läuft die echte alte Fassung im selben Browser) |
| Zwei Geräte offline an derselben Liste: Haken, Haken zurückgenommen, neue Einträge | Nach der Rückkehr haben beide Geräte und der Server alles, nichts wird zurückgedreht | `tests/e2e/offline.spec.ts` |
| Abmelden mit abgelaufener Sitzung | Geht trotzdem zur Anmeldung, es hängt nichts | `tests/e2e/logout.spec.ts` |
| Abgleich im Code: Zeitstempel beim Hochladen, Zusammenführen beim Abholen, Merken unter `pushed`, Abmelden über `sendAll` | Eine Änderung, die während eines Abgleichs entsteht, wird im nächsten mitgeschickt; was nicht hochging, verhindert das Löschen | Durchsicht, vorhandene Tests |
| Formprüfung am Server (`server/records.ts`) gegen alles, was App und Startliste erzeugen | Die 187 Einträge der Startliste und die Formate der alten und neuen App gehen durch | einmalig nachgerechnet |

Die alte Fassung für den Wechseltest: `git archive origin/main src public tools package.json tsconfig.json | tar -x -C
.local/old`, dort `node tools/build.mjs`, dann `OLD_DIST=.local/old/dist npm run e2e`. Ohne `OLD_DIST` wird der Test
übersprungen (auch in der CI).

### Schritte davor

1. Die beiden offenen Entscheidungen oben ansehen (gelöschte Reise, Rolle „reader“). Beides kann so bleiben, wie es ist.
2. Prüfen, ob `origin/main` seit 254b298 weitergegangen ist; falls ja, den Zweig darauf neu aufsetzen und die Tests
   wiederholen.
3. Sicherung ziehen: `tools/kk.sh backup <datei>`.
4. Als Pull Request gegen `main` einreichen, damit die CI prüft. Das Zusammenführen rollt sofort aus.

### Schritte danach

1. Auf jedem Gerät die App einmal mit Verbindung öffnen, damit der Service Worker die neue Fassung lädt. Danach kurz
   prüfen, ob der Punkt oben grün ist und ein Haken auf dem anderen Gerät ankommt.
2. In den nächsten Tagen `tools/kk.sh audit` nach `records_invalid` durchsehen (siehe Restrisiken).

### Restrisiken

- Nur in Chromium getestet, nicht auf echten Geräten. Nicht geprüft sind Safari und iOS sowie das Update über den
  Service Worker unter HTTPS.
- Datensätze, die die Formprüfung nicht besteht, verwirft der Server still (Antwort `invalid`, Eintrag `records_invalid`
  im Protokoll). Die App hält sie dann für gesendet, und Abmelden löscht sie vom Gerät. Mit den Formaten der App und der
  Startliste kommt das nicht vor, nur bei beschädigten Daten.
- Ein Haken in einem zweiten Fenster genau während des letzten Abgleichs beim Abmelden kann verloren gehen. Das ist ein
  sehr enges Zeitfenster.
- Abmelden ohne offene Änderungen löscht auch angefangene Eingaben (Entwürfe). Das ist gewollt, für geteilte Geräte.
- Schon vorher so (unverändert): Wird die Uhr eines Geräts nach einem Abgleich zurückgestellt, kann es Änderungen, die es
  danach macht, für schon gesendet halten. Erst eine spätere Änderung desselben Eintrags geht dann wieder hoch.
