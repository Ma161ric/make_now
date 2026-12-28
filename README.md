# DayFlow

Ein Tagesplaner, der deine Aufgaben selbst in die freien Lücken deines Kalenders legt.
Du schreibst oder sagst, was ansteht; der Assistent macht daraus Aufgaben und Termine,
und DayFlow plant sie um deine Termine herum.

**[Demo ausprobieren](https://ma161ric.github.io/make_now/)**: Beispieldaten, ohne Konto

Live: https://make-now.vercel.app · privat betriebenes Projekt, kostenlos

## Was die App kann

| Bildschirm | Was er macht |
|---|---|
| **Heute** | Was jetzt dran ist, Zeitleiste des Tages mit freien Lücken, Notiz-Feld mit Vorschlägen, Blöcke verschieben, abhaken, Rückgängig, Abendrückblick |
| **Assistent** | Chat mit der KI; Vorschläge für Aufgaben, Termine, Dinge zum Merken und Notizen zu Personen mit einem Tipp übernehmen; kennt deine Termine der nächsten 7 Tage; Spracheingabe |
| **Wissen** | Was der Assistent sich über dich merkt, und Personen mit Beschreibung und Notizen; alles ansehen, ändern, löschen (Knopf oben im Assistenten) |
| **Woche** | Die sieben Tage mit Terminen und geplanten Blöcken |
| **Aufgaben** | Alle Aufgaben mit Dauer, Wichtigkeit, Wiederholung (täglich bis monatlich), Suche |
| **Gemerkt** | Was du irgendwann machen willst, z. B. aus Instagram: per Kurzbefehl im Teilen-Menü („Was willst du daraus machen?“) oder von Hand; mit einem Tipp wird es eine Aufgabe (Knopf oben in Aufgaben) |
| **Einstellungen** | Kalender verbinden (Google oder Kalender-Link, z. B. iCloud), Planungsfenster und Grenzen, Sport, Erinnerungen, Design, KI (Gratis-Kontingent oder eigener Groq-/Anthropic-Schlüssel), Merken (Kurzbefehl einrichten), „Chat auf allen Geräten“, Daten herunterladen und löschen |

Dazu im Hintergrund:

- **Planung:** abends automatisch der nächste Tag, jederzeit von Hand. Kurze Aufgaben (bis 30 min) dürfen nach dem Zeitfenster bis zu einer letzten Uhrzeit liegen.
- **Lernen:** nach frühestens drei Wochen schätzt DayFlow Dauern anhand deiner echten Zeiten.
- **Erinnerungen:** Push-Nachricht kurz vor jedem Block und abends, wenn noch etwas offen ist.
- **Mehrere Geräte:** Einstellungen, offene Vorschläge, Abendrückblick und Onboarding sind auf allen Geräten gleich; den Chat-Verlauf auf Wunsch auch.
- **Offline und Updates:** installierbar als App (PWA); eine neue Version wird beim Zurückholen aus dem Hintergrund automatisch geladen.
- **Nutzungsstatistik:** anonyme Seitenaufrufe über Vercel Web Analytics (ohne Cookies).
- **KI-Kosten:** Ohne eigenen Schlüssel gibt es ein kleines Gratis-Kontingent pro Tag (Standard 20 Anfragen) über den Schlüssel der App; mit eigenem Schlüssel laufen die Anfragen über das Konto des Nutzers.

## Aufbau

```
apps/web/            React + Vite, die App (Firebase Auth, Firestore direkt für Aufgaben und den Geräte-Sync)
apps/web/demo/       Demo ohne Konto: dieselbe App mit Beispieldaten, siehe unten
packages/core/       Logik ohne I/O: Modelle, Planung in freie Lücken, Validierung
api/                 Vercel Functions (Server)
  calendar.ts        Kalender, Planung, Blöcke, Erinnerungen (eine Funktion, viele Aktionen)
  chat.ts            Assistent
  extractFromNote.ts Notiz → Vorschläge
  transcribe.ts      Spracheingabe
  account.ts         Daten herunterladen, Gelerntes zurücksetzen, Konto löschen, eigener KI-Schlüssel, Merken-Schlüssel
  capture.ts         Kurzbefehl „In DayFlow merken“ → Gemerkt
  health.ts          Erreichbarkeit
  cron/              plan-tomorrow (abends), remind (alle 5 min, von GitHub Actions)
  _lib/              gemeinsamer Server-Code
tests/server/        Server-Tests, laufen ohne Installation
firestore.rules      Zugriffsregeln
docs/                Doku (Architektur, Sicherheit, Tests, Einrichtung)
adr/                 Architekturentscheidungen
```

Mehr dazu: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Demo

Die [Demo](https://ma161ric.github.io/make_now/) ist die echte App ohne Server. `apps/web/demo/` tauscht beim Bauen nur aus, was nach draußen geht:

- **Planung:** der echte Server-Code aus `api/calendar.ts`, er läuft im Browser
- **Datenbank und Anmeldung:** ein kleiner Ersatz für Firebase, die Daten bleiben im Browser-Tab
- **Assistent:** feste Regeln statt KI (`demo/assistant.ts`)
- **Uhr:** der Demo-Tag beginnt immer um 11:05, damit gerade etwas läuft

`npm run dev:demo -w @make-now/web` startet sie lokal. `.github/workflows/demo.yml` testet sie bei jedem Pull Request und veröffentlicht sie von `main`.

## Entwickeln

Voraussetzung: Node 22.

```bash
npm install
cp .env.example .env.local     # Werte eintragen, siehe Kommentare
npm run dev                    # nur die App
npx vercel dev                 # App + /api lokal
```

Prüfen:

```bash
npm run test:server            # Server-Tests (Planer, Kalender, Sicherheit, Push …)
npm run test:once              # Unit-Tests in packages/core und apps/web
npm run typecheck
npm run build
```

Jeder Pull Request läuft automatisch durch dieselben Prüfungen (GitHub Actions, `ci.yml`).
Details: [docs/TESTING.md](docs/TESTING.md)

## Ändern und veröffentlichen

`main` ist geschützt: Änderungen kommen nur über Pull Requests. Vercel baut für jeden PR
eine Vorschau und veröffentlicht `main` automatisch. Gemergte Zweige werden automatisch gelöscht.

Ändert ein PR `firestore.rules`, müssen die Regeln **vor dem Mergen** von Hand veröffentlicht werden
(`npx firebase deploy --only firestore:rules`), sonst lehnt Firestore die neuen Daten ab.
Ein PR, der etwas an Funktionen, Daten oder Einrichtung ändert, passt auch die Doku hier und in `docs/` an.

## Einrichtung

1. Vercel → Settings → Environment Variables: alle Werte aus `.env.example`.
2. Google Kalender und Firebase-Dienstkonto: [docs/CALENDAR_SETUP.md](docs/CALENDAR_SETUP.md).
3. Firestore-Regeln veröffentlichen: Inhalt von `firestore.rules` in der Firebase Console einfügen
   (oder `npx firebase deploy --only firestore:rules`).
4. Erinnerungen: läuft über `.github/workflows/remind.yml`, keine Einstellung nötig.
5. Prüfen: `https://<app>/api/health` antwortet mit `{"status":"ok"}`.

## Sicherheit und Datenschutz

Jedes Konto sieht nur seine eigenen Daten; Schlüssel liegen nur auf dem Server.
Wie das umgesetzt ist und wie man eine Lücke meldet: [docs/SECURITY.md](docs/SECURITY.md).
Datenschutzerklärung, Impressum und Nutzungsbedingungen stehen in der App unter
`/privacy`, `/impressum` und `/terms`; die Angaben zum Betreiber an einer Stelle in
`apps/web/src/legal/operator.ts`.
