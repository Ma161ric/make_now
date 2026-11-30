# ADR 0005: Geräte-Sync über einen localStorage-Mirror

**Status:** angenommen (November 2026)

## Kontext
Einstellungen, offene KI-Vorschläge, Antworten im Abendrückblick, das Onboarding-Flag und der
Chat-Verlauf lagen nur im `localStorage` des jeweiligen Geräts. Auf iPhone und PC sah man dadurch
Unterschiedliches (z. B. andere Stunden pro Tag), Vorschläge gingen beim Abmelden verloren, und das
Onboarding war pro Gerät statt pro Nutzer gespeichert.

## Entscheidung
Die Bildschirme lesen und schreiben weiter synchron `localStorage` (schnell, offline). Ein kleiner
Mirror (`apps/web/src/sync/cloudMirror.ts`) spiegelt jeden dieser Einträge als JSON-String in
`users/{uid}/sync/{name}` (`{ data, updated_at }`) und hört per `onSnapshot` auf Änderungen anderer Geräte.

- Die neuere Seite gewinnt (Zeitstempel der letzten lokalen Änderung bzw. des Uploads).
- Uploads werden 1,5 s gebündelt; ein unveränderter Wert wird nicht erneut geschrieben.
- Beim ersten Start werden vorhandene lokale Daten ins Konto übernommen.
- Der Chat-Verlauf ist Opt-in (Einstellung „Chat auf allen Geräten“); Ausschalten löscht die Kopie im Konto.
- Größen sind begrenzt (Regel: 300 KB pro Dokument; Vorschläge max. 50/30 Tage, Rückblick 14 Tage, Chat 60 Nachrichten).

## Verworfen
- **Alles direkt in Firestore-Sammlungen modellieren:** sauberer, aber jeder Bildschirm hätte asynchron
  umgebaut werden müssen; für diese kleinen Daten zu viel Aufwand.
- **Firestore-Offline-Persistenz statt localStorage:** größerer Umbau, ändert das Ladeverhalten der App.

## Folgen
- Gleichzeitige Änderungen desselben Eintrags auf zwei Geräten: die spätere überschreibt die frühere
  (kein Zusammenführen). Für diese Daten vertretbar.
- Export und Konto-Löschung erfassen `sync` automatisch (`listCollections` / `recursiveDelete`).
- Neue Einträge brauchen einen Namen im Mirror und in der `sync`-Regel von `firestore.rules`.
