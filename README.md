# Visitenkarten-Scanner (offline, DSGVO-freundlich)

Web-App für iPad/iPhone (und jeden modernen Browser): Visitenkarten fotografieren, Text **auf dem Gerät** mit einem KI-Modell (PaddleOCR PP-OCRv5, Reserve: Tesseract) erkennen, Felder automatisch zuordnen und korrigieren, lokal speichern, Anhänge verwalten und als **vCard, CSV, ZIP oder Sicherung** exportieren bzw. **vCard/CSV importieren**.

## Datenschutz
- Kein Server, keine Cloud, kein Tracking. OCR-Engine und Sprachdaten liegen in `lib/` und werden nicht nachgeladen.
- Content-Security-Policy erlaubt nur Verbindungen zur eigenen Adresse.
- Kontakte, Fotos und Anhänge liegen ausschließlich im Browser-Speicher (IndexedDB) des Geräts, **verschlüsselt mit AES-256-GCM**. Der Schlüssel wird aus dem App-Passwort abgeleitet (PBKDF2-SHA-256, 600.000 Runden) und nie gespeichert. Ohne Passwort sind die Daten auch in iCloud-/Geräte-Backups nicht lesbar.
- Automatische Sperre nach 5 Minuten im Hintergrund, manuelle Sperre im Menü, Passwort änderbar. **Passwort vergessen = Daten verloren** (keine Hintertür).
- Sicherungsdateien (.json) sind ebenfalls passwortverschlüsselt. vCard/CSV/ZIP-Exporte sind unverschlüsselt (andere Programme müssen sie lesen).
- Der Webserver (z. B. GitHub Pages) liefert nur den Programmcode aus; er sieht beim Laden die IP-Adresse des Geräts, aber nie Kontaktdaten.

## Installation auf dem iPad
1. In **Safari** die App-Adresse öffnen (z. B. `https://<benutzer>.github.io/visitenkarten-scanner/`).
2. **Teilen** (Quadrat mit Pfeil) → **Zum Home-Bildschirm** → Hinzufügen.
3. App vom Home-Bildschirm starten, **App-Passwort festlegen** und einmal kurz warten (ca. 40 MB werden für den Offline-Betrieb gespeichert).
4. Ab jetzt funktioniert alles offline. Beim ersten Foto Kamera-Zugriff erlauben.

## Bedienung
- **Karte scannen** → Vorder- und optional Rückseite fotografieren → bei Bedarf drehen/zuschneiden → **Text erkennen**.
- Ergebnis prüfen: Jede erkannte Zeile lässt sich per Auswahlfeld einem Feld zuordnen; alle Felder sind editierbar.
- **Anhänge**: beliebige Dateien oder weitere Fotos je Kontakt.
- **Export** (Menü ⋯ oder Auswahl): vCard (.vcf), CSV (Excel deutsch), CSV (Outlook/Google), ZIP mit Anhängen, verschlüsselte JSON-Sicherung.
- **Import** (Menü ⋯): vCard- und CSV-Dateien (Excel, Outlook, Google, Apple), Duplikate werden übersprungen; JSON-Sicherung wiederherstellen.
- Einzelnen Kontakt **„Als vCard teilen“** → im Teilen-Menü „Kontakte“ wählen, um ihn ins iPad-Adressbuch zu übernehmen.

## Beste Erkennung: Apple Live Text (auch auf dem iPad, offline)
1. Kamera-App öffnen, Karte anvisieren, unten rechts auf das **Live-Text-Symbol** (Rahmen mit Zeilen) tippen.
2. **Alle kopieren** wählen.
3. In der Visitenkarten-App auf **📋 Live Text** tippen, **Aus Zwischenablage einfügen** (oder lange tippen → Einsetzen), optional ein Foto hinzufügen, dann **Text übernehmen**.

Optional als Kurzbefehl (Kurzbefehle-App): *Foto aufnehmen* → *Text aus Bild extrahieren* → *In Zwischenablage kopieren*. Danach die App öffnen und wie oben einfügen.
Wer die App in Safari (nicht vom Home-Bildschirm) nutzt, kann den Text auch per Adresse übergeben: `…/visitenkarten-scanner/#text=<URL-codierter Text>` – der Teil nach `#` wird nie an den Server gesendet.

## Wichtig
- Daten liegen nur auf diesem Gerät. Regelmäßig **Sicherung (.json)** exportieren (z. B. in „Dateien“ auf dem iPad).
- Safari-Websitedaten löschen oder die App vom Home-Bildschirm entfernen löscht auch die Kontakte.

## Selbst hosten
Alle Dateien sind statisch. Jeder HTTPS-Webserver genügt (eigener Webspace, NAS, Intranet). Lokal testen: `npx http-server .` und `http://localhost:8080` öffnen.
