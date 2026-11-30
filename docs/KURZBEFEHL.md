# Kurzbefehl „In DayFlow merken“

Damit teilt man aus Instagram, TikTok, YouTube oder dem Browser einen Beitrag an DayFlow und sagt kurz,
was man daraus machen will. Der Eintrag landet unter **Aufgaben → Gemerkt**.
Technik und Entscheidung: [ADR 0007](../adr/0007_gemerkt_capture.md), Endpunkt `api/capture.ts`.

Dieselbe Anleitung steht in der App unter **Einstellungen → Merken** (nach „Einrichten“), mit der
richtigen Adresse und einem Knopf zum Kopieren. Die App zeigt die Namen der Kurzbefehle-App in der Sprache
des Handys (Deutsch, sonst Englisch). Hier steht der englische Name jeweils in Klammern.

## Für Nutzer: einrichten (einmal, ca. 3 Minuten)

1. In DayFlow: **Einstellungen → Merken → Einrichten**. Den angezeigten **Merken-Schlüssel** kopieren
   (beginnt mit `dfc_`, wird nur einmal angezeigt).
2. Auf dem iPhone die App **Kurzbefehle** (*Shortcuts*) öffnen → **+** → Name „In DayFlow merken“.
3. Unten **ⓘ** (Details) → **Im Share-Sheet anzeigen** (*Show in Share Sheet*) einschalten; im Block
   „Empfängt … Eingabe aus Share-Sheet“ (*Receive … input from Share Sheet*) nur **URLs** und **Text**.
4. Aktion **Nach Eingabe fragen** (*Ask for Input*): Frage „Was willst du daraus machen?“, Typ Text.
5. Aktion **Inhalte von URL abrufen** (*Get Contents of URL*):
   - URL: `https://make-now.vercel.app/api/capture`
   - „Mehr anzeigen“ (*Show More*) → Methode (*Method*) **POST**
   - Header (*Headers*): Schlüssel (*Key*) `Authorization`, Wert (*Value*) `Bearer dfc_…` (das Wort `Bearer`, ein Leerzeichen, dann der Schlüssel)
   - Anforderungstext (*Request Body*) **JSON**, zwei Text-Felder: `url` = *Kurzbefehleingabe* (*Shortcut Input*),
     `note` = *Angegebene Eingabe* (*Provided Input*)
6. Aktion **Mitteilung anzeigen** (*Show Notification*) mit *Inhalte der URL* (*Contents of URL*). Dann erscheint „Gemerkt: …“.
7. Testen: in Instagram bei einem Reel **Teilen** (*Share*) → untere Reihe **In DayFlow merken**
   (fehlt es: „Aktionen bearbeiten“ / *Edit Actions*). Kommt „Zugang fehlt“, fehlt meist das Leerzeichen nach `Bearer`.

Schlüssel verloren oder Handy weg: in den Einstellungen **Ausschalten** und neu **Einrichten**, dann im
Kurzbefehl den neuen Schlüssel eintragen. Der alte gilt sofort nicht mehr.

## Für dich als Betreiber: an andere verteilen

Am einfachsten für neue Nutzer ist ein **geteilter iCloud-Kurzbefehl**, den sie nur importieren:

1. Den Kurzbefehl wie oben bauen, aber im Header-Wert statt deines Schlüssels nur `Bearer ` stehen lassen.
2. Kurzbefehl → **ⓘ** → **Einrichtung** (Import-Fragen) → Frage hinzufügen für den Header-Wert:
   „Füg deinen Merken-Schlüssel aus DayFlow ein (Bearer und Leerzeichen davor lassen)“.
   Alternativ eine Aktion **Text** mit dem Schlüssel als Import-Frage und den Header aus `Bearer ` + Text zusammensetzen.
3. **Teilen → iCloud-Link kopieren**. Den Link kannst du in die App (Einstellungen → Merken) oder hier eintragen;
   Nutzer tippen ihn an, fügen beim Import ihren Schlüssel ein, fertig.
4. **Niemals einen Kurzbefehl mit deinem eigenen Schlüssel teilen**: Wer ihn hat, kann Einträge in dein Gemerkt legen.

Hinweise:
- Ändert sich die Adresse der App (eigene Domain), muss die URL in Schritt 5 angepasst und der iCloud-Link neu geteilt werden.
- Android: Kurzbefehle gibt es dort nicht; dort den Link von Hand in **Gemerkt** einfügen
  (eine installierte PWA könnte später als Teilen-Ziel dienen, Web Share Target).
- Limit: 50 gemerkte Einträge pro Nutzer und Tag (`CAPTURE_DAILY_LIMIT`).
