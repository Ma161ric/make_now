# ADR 0006: Eigener KI-Schlüssel und Gratis-Kontingent

**Status:** angenommen (November 2026)

## Kontext
Alle KI-Anfragen (Chat, Notizen, Spracheingabe) liefen über einen einzigen Schlüssel der App. Damit
trägt der Betreiber alle Kosten, und alle Nutzer teilen sich die Limits dieses einen Kontos: Schon
wenige aktive Nutzer können es ausschöpfen, dann geht die KI für alle nicht mehr.

## Entscheidung
Mischmodell:

- **Gratis-Kontingent:** ohne eigenen Schlüssel `FREE_AI_DAILY_LIMIT` Anfragen pro Tag (Standard 20,
  Chat, Notizen und Sprache zusammen) über den App-Schlüssel.
- **Eigener Schlüssel:** Nutzer können in den Einstellungen einen Groq- oder Anthropic-Schlüssel
  eintragen. Er wird beim Speichern beim Anbieter geprüft (Modell-Liste, kostenlos), mit AES-256-GCM
  verschlüsselt (`AI_KEY_SECRET`, nur in Vercel) in `ai_keys/{uid}` gespeichert und nie wieder an
  den Client gegeben. Dann gilt kein Gratis-Kontingent, nur die Obergrenzen pro Art zum Schutz des Servers.
- Schlägt ein eigener Schlüssel fehl (ungültig, Limit, Guthaben), bekommt der Nutzer eine klare Meldung;
  es wird **nicht** auf den App-Schlüssel ausgewichen.
- Spracheingabe braucht Whisper bei Groq: mit eigenem Groq-Schlüssel über diesen, mit Anthropic-Schlüssel
  weiter über das Gratis-Kontingent.

Das ist mit [ADR 0003](0003_no_secrets_in_client.md) vereinbar: Der Schlüssel wird einmal vom Nutzer
eingegeben und an den Server geschickt, aber nie im Client gespeichert oder an ihn zurückgegeben.

## Verworfen
- **Nur eigener Schlüssel:** Für die meisten Nutzer eine zu hohe Hürde (was ist ein API-Key?).
- **Abo/Guthaben:** braucht Zahlungsabwicklung, Steuern, AGB; kann später ergänzt werden, das
  Gratis-Kontingent bleibt dann der Einstieg.

## Folgen
- `AI_KEY_SECRET` darf nicht geändert werden, sonst sind gespeicherte Schlüssel unlesbar (die App
  behandelt sie dann als nicht vorhanden; Nutzer tragen sie neu ein).
- Der Betreiber zahlt höchstens Nutzer × Gratis-Kontingent pro Tag.
