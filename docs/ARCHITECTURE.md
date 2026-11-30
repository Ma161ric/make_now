# Architektur

Stand: November 2026

## Überblick

```
iPhone / Browser (React-App, PWA)
   │  Aufgaben, Notizen, Pläne, Geräte-Sync ─► Firestore (direkt, durch firestore.rules geschützt)
   │  alles andere, mit Firebase-Login-Token ─► Vercel Functions /api  (Frankfurt)
   │                                              ├─ Firestore über firebase-admin (Server-Daten)
   │                                              ├─ Google Kalender (OAuth, Tokens nur auf dem Server)
   │                                              ├─ Groq / Anthropic (KI, Spracheingabe)
   │                                              └─ Push-Dienste (Apple, Google, Mozilla, Microsoft)
   ├─ Service Worker: Offline-Kopie, Push empfangen
   └─ Vercel Web Analytics: anonyme Seitenaufrufe, gleiche Domain (/_vercel/insights), keine Cookies

GitHub Actions (alle 5 min) ──OIDC-Token──► /api/cron/remind
Vercel Cron (19:00 UTC) ──CRON_SECRET──────► /api/cron/plan-tomorrow
```

Firestore liegt in `europe-west3` (Frankfurt), die Functions laufen in `fra1`.

## App (`apps/web`)

- **Bildschirme** in `src/screens`: `HeuteScreen`, `AssistentScreen`, `WissenScreen`, `WocheScreen`,
  `AufgabenScreen`, `GemerktScreen`, `SettingsScreen`, dazu Login, Registrierung, Onboarding und die Rechtsseiten.
- **Aufgaben** liest und schreibt die App direkt in `users/{uid}/items` (`src/firebase/firestoreService.ts`,
  `src/storage.ts`). Wiederkehrende Aufgaben: `src/utils/repeat.ts`.
- **Geräte-Sync** (`src/sync/cloudMirror.ts`, [ADR 0005](../adr/0005_device_sync_mirror.md)): Einstellungen
  (`PreferencesContext`), offene Vorschläge (`utils/suggestions.ts`, höchstens 50 und 30 Tage), Antworten im
  Abendrückblick (`utils/reviewAnswers.ts`, 14 Tage), Onboarding (`utils/onboarding.ts`) und, wenn eingeschaltet,
  der Chat-Verlauf (letzte 60 Nachrichten). Die Bildschirme lesen und schreiben weiter synchron `localStorage`;
  der Mirror spiegelt jeden Eintrag nach `users/{uid}/sync/{name}`, die neuere Seite gewinnt.
- **Gemerkt** (`src/utils/saved.ts`, `users/{uid}/saved`): Links und Ideen für später, direkt in Firestore.
  „Als Aufgabe“ legt eine normale Aufgabe an (Link in den Notizen) und markiert den Eintrag als erledigt.
- **Nur auf dem Gerät:** Design, Ansichts-Cache (`utils/viewCache.ts`), einmalige Hinweise.
- **Gerät:** `src/utils/deviceData.ts` räumt beim Abmelden Push-Abo und lokale Daten weg;
  `src/utils/appUpdate.ts` lädt nach einem Deploy die neue Version, sobald niemand tippt;
  `src/hooks/useVisualViewport.ts` hält den Chat über der iPhone-Tastatur.
- **Schriften** kommen aus dem eigenen Build (`@fontsource`), nicht von Google.

## Server (`api/`)

Jeder Endpunkt prüft das Firebase-Login-Token (`_lib/firebaseAdmin.ts`), außer `health`,
dem Kalender-Abo-Link, `capture` (persönlicher Merken-Schlüssel) und den Cron-Endpunkten (eigene Prüfung, siehe unten).

| Endpunkt | Aufgabe |
|---|---|
| `calendar` | Aktionen `connect` `status` `week` `today` `settings` `plan` `place` `extend` `event` `resolve` `move` `done` `missed` `undo` `local` `feed-rotate` `links` `push` `push-subscribe` `push-unsubscribe` `push-test` `disconnect`, außerdem der OAuth-Callback und `GET /api/feed/:token` (Kalender-Abo) |
| `chat` | Assistent; Vorschläge als JSON (`task`, `event`, `memory`, `person_note`), Datumsangaben aus einem mitgeschickten Kalender der nächsten 8 Tage; im Prompt außerdem Gedächtnis, Personen und Termine der nächsten 7 Tage (`_lib/knowledge.ts`, jeder Teil mit Zeitlimit, ein Fehler kostet nur diesen Teil) |
| `extractFromNote` | Notiz → Aufgaben, Termine, Ideen |
| `transcribe` | Sprachaufnahme → Text (Groq Whisper) |
| `account` | `export` (alle Daten als JSON), `forget_learning`, `delete_all`, `ai_key_set` (eigenen KI-Schlüssel prüfen und speichern), `ai_key_delete`, `capture_token_create` / `capture_token_delete` (Merken-Schlüssel); `GET` liefert außerdem KI-Nutzung heute, Gratis-Kontingent und ob der Kurzbefehl aktiv ist |
| `capture` | Kurzbefehl „In DayFlow merken“: `POST` mit `Authorization: Bearer dfc_…` und `{ url, note }` → `users/{uid}/saved`, Antwort als Text für die iPhone-Mitteilung; höchstens 50 am Tag, keine KI |
| `cron/plan-tomorrow` | plant abends den nächsten Tag für alle verbundenen Konten |
| `cron/remind` | Push 15 min vor einem Block, abends bei offenen Aufgaben |

Wichtige Module in `api/_lib`:

- `planner.ts`: Tagesplanung, Zeitleiste, Verschieben, Erledigt, Rückgängig (15 min), freie Lücken mit Ideen
- `workspace.ts`: eine Schnittstelle für Google Kalender und den lokalen Modus (Kalender-Link + eigener Abo-Link)
- `ics.ts`: Kalender-Links lesen (nur öffentliche Adressen, Weiterleitungen einzeln geprüft, 5 MB, 5000 Termine)
- `learning.ts`: Dauer-Faktor aus `time_log`, frühestens nach 21 Tagen und 8 Messungen
- `webpush.ts`: Web Push nach RFC 8291 / VAPID ohne Fremdbibliothek; Schlüssel in `config/vapid`
- `githubOidc.ts`: prüft das GitHub-Token des Erinnerungs-Workflows (Signatur, Repo, Branch, Workflow, Auslöser)
- `oauthState.ts`: signierter OAuth-State, an ein HttpOnly-Cookie des startenden Browsers gebunden
- `llm.ts`: Groq als Standard, Anthropic optional; mit eigenem Schlüssel des Nutzers nur dieser, ohne Rückfall auf den App-Schlüssel
- `aiKeys.ts`: eigene KI-Schlüssel (Groq/Anthropic), AES-256-GCM-verschlüsselt mit `AI_KEY_SECRET`, beim Speichern beim Anbieter geprüft ([ADR 0006](../adr/0006_own_ai_key.md))
- `capture.ts`: Merken-Schlüssel (nur als SHA-256 gespeichert), Link bereinigen (Tracking-Teil von Instagram/TikTok/YouTube weg), Einträge speichern
- `aiQuota.ts`: ein Zähler pro Nutzer und Tag für Chat, Notizen und Sprache; Gratis-Kontingent ohne eigenen Schlüssel, Obergrenzen pro Art, kleineres Limit bei unbestätigter E-Mail

Die eigentliche Lücken-Suche steckt in `packages/core/src/freeSlotScheduling.ts`.

## Daten in Firestore

| Pfad | Wer darf | Inhalt |
|---|---|---|
| `users/{uid}/items` | Nutzer (feste Felder, Längen; ältere Zusatzfelder bleiben, dürfen aber nicht neu dazukommen) | Aufgaben |
| `users/{uid}/inbox_notes`, `extractions`, `day_plans`, `daily_reviews` | Nutzer lesen und löschen, niemand schreibt | Altdaten früher App-Versionen |
| `users/{uid}/memories` | Nutzer (feste Felder, Text bis 300) | Gedächtnis: Fakten über dich |
| `users/{uid}/people` | Nutzer (feste Felder, bis 50 Notizen) | Personen mit Beschreibung und Notizen |
| `users/{uid}/time_log` | Nutzer lesen, Server schreiben | Erledigt-Zeiten fürs Lernen |
| `users/{uid}/saved` | Nutzer (validiert: Text bis 300, Link bis 2000, Status) | Gemerkt |
| `users/{uid}/sync/{name}` | Nutzer (nur `prefs`, `suggestions`, `reviews`, `onboarding`, `chat`; `{data: string, updated_at: int}`, bis 300 KB) | Geräte-Sync, siehe oben |
| `users/{uid}` (Dokument selbst) | Nutzer lesen | wird nicht genutzt |
| `calendar_connections/{uid}` | nur Server | Einstellungen, Google-Token, Abo-Token, Rückgängig-Stand |
| `dayflow_blocks/{uid}/items` | nur Server | Blöcke im lokalen Modus |
| `push_subscriptions/{uid}/devices`, `push_state/{uid}` | nur Server | Push-Abos, schon gesendete Erinnerungen |
| `ai_usage/{uid}_{datum}` | nur Server | KI-Zähler pro Tag |
| `capture_tokens/{sha256}` | nur Server | Merken-Schlüssel: Nutzer, erstellt, zuletzt benutzt |
| `ai_keys/{uid}` | nur Server | eigener KI-Schlüssel, verschlüsselt; dazu Anbieter und letzte 4 Zeichen |
| `config/vapid` | nur Server | Push-Schlüssel |

Alles, was nicht ausdrücklich erlaubt ist, verbietet `firestore.rules`.

## Entscheidungen

Architekturentscheidungen stehen in [`/adr`](../adr). Die ursprüngliche Produktspezifikation in
[`/spec`](../spec) beschreibt den Plan vom Anfang des Projekts und ist nicht mehr der aktuelle Stand.
