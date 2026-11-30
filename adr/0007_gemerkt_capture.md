# ADR 0007: Gemerkt per Kurzbefehl, ohne KI-Analyse der Inhalte

**Status:** angenommen (November 2026)

## Kontext
Viele Ideen für später kommen aus Instagram (Reels, Bilder): Rezepte, Übungen, Ausflüge. Sie gehen
in der App unter und werden vergessen. Gewünscht: schnell aus Instagram merken und später, wenn Zeit
ist, daraus Aufgaben machen.

## Entscheidung
- **Kein Instagram-Anschluss:** Meta bietet keinen API-Zugriff auf gespeicherte Beiträge privater Konten.
- **iOS-Kurzbefehl im Teilen-Menü** statt Web Share Target (das iOS für PWAs nicht unterstützt). Er fragt
  „Was willst du daraus machen?“ und schickt Link + Satz an `POST /api/capture`.
- **Persönlicher Merken-Schlüssel** statt Firebase-Login (den kann der Kurzbefehl nicht): zufällig, nur als
  SHA-256 gespeichert, einmal angezeigt, ersetz- und abschaltbar, darf nur anlegen.
- **Keine Bild-/Video-Analyse:** Der Satz des Nutzers sagt genauer, was er vorhat, und kostet keine KI.
  Der Server ruft Links nicht ab (kein SSRF-Risiko, keine Abhängigkeit von Instagram).
- Phase 1 ohne KI; spätere Phasen sortieren nur den kurzen Text und schlagen Passendes in freien Lücken vor.

## Folgen
- Einmalige Einrichtung des Kurzbefehls pro iPhone (Anleitung in den Einstellungen). Ein geteilter
  iCloud-Kurzbefehl mit Import-Frage nach dem Schlüssel kann das später vereinfachen.
- Android/Desktop: Eintrag von Hand in der App (Link einfügen).
