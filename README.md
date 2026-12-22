# Kofferklar

Private Packliste als PWA: lostippen und fertige Standardsets antippen (Übernachtung, Angeln, Flugzeug …), oder ein paar
Fragen zur Reise beantworten, und die Liste steht, nach Kategorien und Priorität sortiert, mit Mengen nach Reisedauer. Was unterwegs fehlt, merkt sich die App für passende Reisen.

- Oder ganz ohne Fragen: „Leere Liste“ antippen und Einträge eintippen, Enter, nächster Eintrag.
- Für die Familie: Gemeinsames oben, darunter ein Abschnitt je Person. Personen brauchen keinen Zugang und lassen sich
  jederzeit einladen.
- Zusammen packen: sehen, wer gerade in der App oder in derselben Liste ist, und Änderungen sofort.
- Keine Laufzeit-Abhängigkeiten, kein Framework. Vanilla TypeScript, esbuild, Node 24 (`node:sqlite`).
- Anmeldung nur per Passkey (Einladungslink), offline nutzbar, Abgleich zwischen Geräten.
- Listenformat zum Importieren: [docs/list-format.md](docs/list-format.md).

```sh
npm install
npm run local   # App mit Backend auf localhost:4180, druckt beim ersten Start einen Einladungslink
npm run check   # Typen, Tests, Build
npm run e2e     # Playwright im Format des Pixel 6 Pro
```

Deployment hinter Caddy: [infra/deploy.md](infra/deploy.md). Lizenz: MIT.
