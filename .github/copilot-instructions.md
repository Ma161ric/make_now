# Hinweise für KI-Assistenten in diesem Repo

DayFlow ist ein Tagesplaner: Aufgaben werden automatisch in freie Lücken des Kalenders gelegt.
Aktueller Aufbau: [README.md](../README.md) und [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md).
`/spec` ist der ursprüngliche Plan und nicht der aktuelle Stand.

## Regeln

- Sprache der App: Deutsch, Du-Form, ruhig und knapp. Keine Emojis in der Oberfläche.
- Farben nur aus den Variablen in `apps/web/src/styles.css` (dunkel „Graphit & Salbei“, hell „Leinen & Salbei“).
- Keine Schlüssel im Client: alles mit Geheimnissen läuft über `api/`; der Client nutzt nur `VITE_FIREBASE_*`.
- Jeder Server-Endpunkt prüft das Login-Token (`requireUser`/`requireUserInfo`) und seine Eingaben.
- Neue Firestore-Sammlungen brauchen eine Regel in `firestore.rules`; Server-Sammlungen bleiben für Clients gesperrt.
- Was eine neue Funktion mit Nutzerdaten macht, gehört auch in die Datenschutzerklärung (`PrivacyPolicyScreen.tsx`).
- Tests: Server-Logik in `tests/server/` (`npm run test:server`), Logik ohne I/O in `packages/core/test`.
- Was auf allen Geräten gleich sein soll und im Browser-Speicher liegt, läuft über `apps/web/src/sync/cloudMirror.ts`
  (neuer Name braucht einen Eintrag dort und in der `sync`-Regel in `firestore.rules`).
- Ändert ein PR `firestore.rules`, im PR-Text darauf hinweisen: Regeln vor dem Mergen deployen.
- **Doku aktuell halten:** Jede Änderung an Funktionen, Daten, Endpunkten, Einrichtung oder Sicherheit passt im selben PR
  `README.md` und die betroffenen Dateien in `docs/` an; größere Entscheidungen bekommen ein ADR in `adr/`.
  `docs/archiv/` und `/spec` sind historisch und werden nicht nachgezogen.
