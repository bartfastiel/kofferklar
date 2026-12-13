# Kofferklar – Hinweise für Agenten

Daniels private Packliste als PWA (nicht uCORE; uCORE-Regeln gelten hier nicht). Ein Konfigurator fragt nach der Reise
(Urlaub, Dienstreise, Besuch, Ausflug; Nächte; Anreise; Ziel; Wetter; Vorhaben; Unterkunft; Mitreisende) und baut daraus
die Packliste. Lieber zu viele Einträge als zu wenige, dafür nach Priorität sortiert. Was unterwegs fehlt, trägt Daniel
über „Etwas fehlt?“ nach, und es kommt künftig bei passenden Reisen dazu. Leitlinie: **klein und einfach**, keine
Laufzeit-Abhängigkeiten. Antworten und Doku auf Deutsch, Code, Kommentare und Commits auf Englisch.

Öffentliches Repo `bartfastiel/kofferklar` unter MIT-Lizenz. Der Hostname gehört nicht ins Repo (keine Links); er steht
nur in der Server-Konfiguration und in den Actions-Secrets (Logs sind öffentlich).

## Befehle

```sh
npm run dev                  # nur Oberfläche, lokaler Modus ohne Server (Startliste lokal)
npm run local                # mit echtem Backend auf :4180, Daten in .local/data, Einladungslink beim ersten Start
npm run typecheck | test | build | e2e   # E2E_PORT=… für einen anderen Port als 4175
node tools/icons.mjs         # PNG-Symbole aus public/icon.svg
tools/kk.sh items            # ganze Liste im Textformat (docs/list-format.md) vom Server
tools/kk.sh import [--probe] < liste.txt   # neue Gegenstände einspielen (vorhandene Namen bleiben unberührt)
tools/kk.sh trips | invite --name … | users | audit | backup <datei>
tools/deploy.sh              # nur im Notfall: von Hand ausrollen (sonst übernimmt das GitHub Actions)
```

## Aufbau

Gerüst wie Liederbuch und Herdgang (`../liederbuch`, `../rezepteapp`): Vanilla TypeScript, esbuild, `node --test`,
Playwright. Anmeldung nur per Einladungslink und Passkey (`server/webauthn.ts`, Cookie `__Host-kk`), Caddy
`forward_auth`. Local-first: IndexedDB (`src/data/store.ts`), Abgleich über `/api/records` (Stores `items`, `trips`,
neuere Änderung gewinnt, Löschen als Grabstein).

```
src/data/questions.ts   Fragen des Konfigurators; jede Antwort ist ein Merkmal (Tag), dazu abgeleitete: nacht, lang, ausland
src/data/types.ts       Item (when: Gruppen von Tags, ODER über Gruppen, UND in der Gruppe; unless; qty; trip = nur diese Reise), Trip
src/data/seed.ts        Startliste im Textformat; der Server schreibt sie einmal in eine leere Datenbank (server/seed.ts)
src/data/listformat.ts  Textformat lesen/schreiben (Import, Export, CLI)
src/learn.ts            „Etwas fehlt?“: ein Name, eine Zeile; Bekanntes wird ergänzt statt doppelt angelegt
src/steps.ts            Konfigurator ohne DOM: Schritte, Vorbelegung je Reiseart, Entwurf (src/ui/draft.ts)
src/plan.ts             Tags einer Reise, welche Gegenstände passen, Menge, Begründung („wegen Angeln“), Fortschritt
src/views/              wizard (Konfigurator), trip (Packliste), list (leere Liste, Trip mit free: nur Eigenes, keine Vorschläge), item (Etwas fehlt / Bearbeiten), items, home, settings
src/live.ts             Verbindung zu server/live.ts (WebSocket /api/ws): wer ist da, in welcher Liste; Anstoß zum Abgleich
src/data/merge.ts       führt zwei Fassungen einer Reise zusammen (Server und Geräte), je Haken und Feld gilt das Spätere
server/                 app.ts (Anmeldung, Sitzungen, Abgleich), records.ts (Formprüfung der Datensätze), live.ts, ws.ts, push.ts (ntfy), db.ts, seed.ts, cli.ts
```

Optional: Anmeldung über ein Portal (`server/portal.ts`, Routen `/api/portal/start` und `/callback`), nur aktiv, wenn
`PORTAL_URL`, `PORTAL_TOKEN_URL` und `PORTAL_CLIENT_ID` gesetzt sind. Beim ersten Mal bestätigt der eigene Passkey die
Verknüpfung; solche Sitzungen enden nach 12 Stunden. Die eigene Anmeldung bleibt unverändert.

Über den WebSocket laufen keine Inhalte, nur Anwesenheit und „es gibt Neues“; Daten kommen immer über `/api/records`.
Push (`server/push.ts`, nur mit `NTFY_URL` und `NTFY_TOKEN`): leise, gebündelt, nur wenn jemand anderes etwas ergänzt und
kein Besitzer die App offen hat. Mehr soll nicht aufs Handy.

## Regeln

- Reisen nur über `changeTrip` ändern, nie einen gemerkten Stand speichern: Sonst gehen Haken anderer verloren.
- Neue Felder in `types.ts` auch in `server/records.ts` (Prüfung) und `src/data/store.ts` (`normalize…`) nachziehen.
- Neuzeichnen im Hintergrund nur über `redraw` (`src/ui/keep.ts` erhält Fokus, Aufgeklapptes und Suche).
- Merkmale (Tags) sind stabile Bezeichner. Wer einen umbenennt, muss die Gegenstände in der Datenbank mitziehen.
- Nur relative Pfade in der App; Navigation über den Hash (`src/nav.ts`). CSP ohne `unsafe-inline`: keine `style`-Attribute.
- Das Portal (`../portal`) zeigt eine Kopie des Symbols und soll immer passen (Daniel, 2026-12-12): Ändert sich
  `public/icon.svg`, Name oder Kurztext, dort `catalog/` mitziehen und mit `tools/deploy.sh` ausrollen, ohne nachzufragen.
- Keine Browser-Dialoge. Löschen ist zweistufig (`confirmButton`), Rückgängig über den Toast.
- Tippflächen ≥ 44 px, Layout zuerst für 412 px (Pixel 6 Pro), kein waagerechter Überlauf (E2E prüft das).
- Daniels echte Daten nur über die App oder `tools/kk.sh` ändern, nie per SQL. Vor größeren Eingriffen `backup`.
- Keine Attribution an KI-Werkzeuge, weder in Commits noch in PRs oder Dateien (wie in Daniels anderen Repos; der
  commit-msg-Hook lehnt solche Zeilen ab). Conventional Commits auf Englisch.
- Keine Links im Repo (pre-commit-Hook), keine persönlichen Daten, keine Zugangsdaten. Das Repo ist öffentlich.

## CI/CD

`ci.yml` prüft jeden Pull Request (Typen, Unit- und Servertests, Build, E2E). **Jeder Push auf `main` geht live**
(`deploy.yml`), sobald dieselben Prüfungen grün sind. Einrichtung und Secrets: `infra/deploy.md`.

## Hosting

Wie Liederbuch auf dem frag-daniel-Server: statische Dateien nach `/mnt/frag-daniel/kofferklar/app`, Backend nach
`/mnt/frag-daniel/kofferklar/server` (Container `frag-daniel-kofferklar-api-1`, Daten in `/mnt/frag-daniel/kofferklar-data`).
Caddy-Block, Container und nächtliche Sicherung liegen im Repo `../frag-daniel` (`infra/Caddyfile.prod`,
`infra/compose.prod.yml`, `infra/terraform/cloud-init.yaml.tftpl`). Die Wildcard-DNS deckt die Subdomain schon ab.

## Offen

- Daniels eigene Packlisten einspielen (`tools/kk.sh import --probe`, dann ohne `--probe`).
- Verleih (wer hat was von mir geliehen): Entscheidung 2026-11-16, **eigene App**, noch nicht gebaut.
