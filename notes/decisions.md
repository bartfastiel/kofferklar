# Entscheidungen

## 2026-11-16 – Start

- **Name Kofferklar**, eigene Subdomain auf Daniels Server, Repo `bartfastiel/kofferklar` (Daniel). Websuche 2026-11-16: keine App
  und keine Marke dieses Namens gefunden. Seit 2026-11-16 öffentlich unter MIT (Daniel).
- **Gerüst wie Liederbuch/Herdgang**: Passkey per Einladung, local-first, keine Laufzeit-Abhängigkeiten. Eine
  Datenbank, keine Mandanten; vorerst nur Daniel.
- **Regeln statt Vorlagen**: Jeder Gegenstand sagt selbst, wann er gebraucht wird (Tags aus den Antworten, ODER über
  Gruppen, UND innerhalb; `außer`). So entsteht jede Liste aus einer einzigen Sammlung, und Gelerntes gilt sofort überall.
- **Lieber zu viel als zu wenig**: Startliste mit über 150 Einträgen, Priorität 1–3; Unverzichtbares mit „!“ und
  eigenem Zähler, Optionales blasser. „Diesmal nicht nötig“ blendet einen Eintrag nur für diese Reise aus.
- **Lernen**: „Etwas fehlt?“ bietet die Merkmale der laufenden Reise an (z. B. Angeln), dazu „bei jeder Reise“ und
  „nur diesmal“. Ein bekannter Name bekommt eine weitere Bedingung statt eines Duplikats.
- **Die Liste wird nicht gespeichert, sondern berechnet**: Eine Reise speichert nur Antworten, Abgehaktes und
  Ausgeblendetes. Neue Gegenstände und geänderte Antworten wirken sofort auf offene Reisen.
- **Verleih** (an Nachbarn verliehene Dinge): eigene App, später (Daniel).

## 2026-12-12 – Leere Liste

- **Ohne Konfigurator** (Daniel): ein Tipp auf „Leere Liste“, dann nur noch tippen. Eine Reise mit `free`, die Einträge
  sind Gegenstände mit `trip`; Abgleich und Fortschritt laufen wie sonst. Sie landen nicht in der Sammlung.
- **Gespeichert wird erst mit dem ersten Eintrag**; der Name ist vorbelegt und im Kopf überschreibbar.
- **Eingabefeld oben, Neuestes direkt darunter**: Unten verdeckt die Tastatur alles.

## 2026-12-12 – Zusammen packen

- **WebSocket nur für Anwesenheit und Anstoß** (Daniel): Die Inhalte laufen weiter über den einen geprüften Abgleich.
  Verbunden nur, solange die App sichtbar ist; ohne Verbindung geht alles wie bisher.
- **Haken einzeln zusammenführen** (`touched`): Vorher gewann die neuere Reise als Ganzes, gleichzeitiges Packen hätte
  Haken verschluckt.
- **Push sparsam**: nur neue Einträge anderer, gebündelt, leise, und nur wenn die App zu ist. Haken nie.
- **Beerenton statt Grün** (Daniel): Das Symbol war kaum von Anzeigenbuch zu unterscheiden. Grün und Blau sind in
  Daniels Apps vergeben, Orange läge zu nah an den Warnfarben.

## 2026-12-13 – Liste zuerst

- **Neue Listen starten immer in der Listenansicht** (Daniel: „besser“). Der Konfigurator bleibt als unauffälliger Link
  in der Übersicht und für bestehende Reisen.
- **Standardsets per Button** (Daniel): Ein Set ist ein Merkmal des Konfigurators, dazu „Grundausstattung“ für alles, was
  immer gilt. Gespeichert wird nur die Auswahl (`answers`), keine Kopien: So gelten Ausnahmen, Mengen und Gelerntes auch
  hier, und ein Set lässt sich mit einem Tipp wieder herausnehmen.
- **„Für Sets merken“** legt eine Kopie in die Sammlung; der getippte Eintrag bleibt in der Liste. Bei gleichem Namen
  zeigt die Liste nur den getippten.
- **Die App öffnet die zuletzt geöffnete Liste** (Daniel), je Gerät gemerkt. Abgeschlossene und gelöschte nicht.

## 2026-12-22 – Personen

- **Gemeinsames oben, darunter je Person ein zuklappbarer Abschnitt** (Daniel), statt zwischen Personen umzuschalten. Was
  offen ist, merkt sich das Gerät; anfangs ist nur der eigene Abschnitt offen.
- **Personen und Zugänge sind getrennt** (Daniel): Jemand kann jahrelang mitreisen und erst dann oder nie eingeladen
  werden. Das Konto bekommt die id der Person, so muss nichts umgehängt werden.
- **Wem etwas gehört, steht am Gegenstand** und gilt für alle Listen; eine Person kann es je Liste weglassen.
- **Alte Haken**: Kommen Personen in eine Liste, in der Persönliches schon abgehakt ist, fragt die App einmal, für wen
  das gilt. Raten wäre in jedem Fall falsch.
