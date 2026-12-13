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

Stand: 49 Unit- und Servertests und 16 E2E-Tests laufen.

## Nicht übernommen

- CI aus `optimierung` (fc48445): Das Original hat inzwischen eine eigene.
- Getrennte Einträge für das Symbol aus `opt/perf`: Das Symbol bleibt, wie es ist.
- `opt/items`, `opt/trip`: enthalten keine eigenen Änderungen.

## Offen

- Nichts Wichtiges. Auf echten Geräten und mit echten Daten wurde nicht geprüft.

## Entscheidungen für Daniel

- **Gelöschte Reise, auf einem anderen Gerät offline weiter abgehakt:** Heute gewinnt die spätere Änderung, die Reise
  kommt also zurück, aber ohne ihre eigenen Einträge. Alternative: Gelöscht bleibt gelöscht, dann gehen Einträge
  verloren, die jemand in der Zwischenzeit offline ergänzt hat. Unverändert gelassen.
- **Rolle „reader“** (nur über die Kommandozeile): Die App lässt Änderungen zu, der Server verwirft sie still. Solange
  niemand diese Rolle hat, ist nichts zu tun.
- **Übernehmen:** Den Zweig nach `main` bringen. Jeder Push auf `main` geht sofort live.
