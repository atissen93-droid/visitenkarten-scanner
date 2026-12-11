import Foundation
#if canImport(FoundationModels)
import FoundationModels
#endif

enum AIError: LocalizedError {
    case unavailable(String)
    var errorDescription: String? {
        switch self { case .unavailable(let s): return s }
    }
}

#if canImport(FoundationModels)
/// Strukturierte Ausgabe: das Modell muss genau diese Felder füllen.
@available(iOS 26.0, *)
@Generable
struct CardFields {
    @Guide(description: "Akademischer Titel oder Anrede, z. B. Dr. oder Prof. Leer, wenn keiner vorhanden.")
    var titel: String
    @Guide(description: "Vorname der Person auf der Karte")
    var vorname: String
    @Guide(description: "Nachname der Person auf der Karte")
    var nachname: String
    @Guide(description: "Name der Firma bzw. Organisation (oft Logo-Text oder mit Rechtsform wie GmbH, AG)")
    var firma: String
    @Guide(description: "Abteilung, falls angegeben, sonst leer")
    var abteilung: String
    @Guide(description: "Position bzw. Funktion der Person, z. B. Geschäftsführer oder Sales Manager. Kein Werbeslogan.")
    var position: String
    @Guide(description: "Festnetznummer, sonst leer")
    var telefon: String
    @Guide(description: "Mobilnummer (in Deutschland beginnend mit 015, 016 oder 017 bzw. +49 15/16/17), sonst leer")
    var mobil: String
    @Guide(description: "Faxnummer, sonst leer")
    var fax: String
    @Guide(description: "Persönliche E-Mail-Adresse der Person (bevorzugt die, die zum Namen passt)")
    var email: String
    @Guide(description: "Website, sonst leer")
    var website: String
    @Guide(description: "Straße mit Hausnummer, sonst leer")
    var strasse: String
    @Guide(description: "Postleitzahl, sonst leer")
    var plz: String
    @Guide(description: "Ort, sonst leer")
    var ort: String
    @Guide(description: "Land, sonst leer")
    var land: String
    @Guide(description: "Sonstige Angaben, die in kein anderes Feld passen (z. B. weitere E-Mail-Adressen, handschriftliche Notizen)")
    var sonstiges: String
}
#endif

enum AIEngine {
    static func statusText() -> String {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            switch SystemLanguageModel.default.availability {
            case .available:
                return "✅ Apple Intelligence ist verfügbar (Modell auf dem Gerät)."
            case .unavailable(let reason):
                switch reason {
                case .deviceNotEligible:
                    return "❌ Dieses Gerät unterstützt Apple Intelligence nicht."
                case .appleIntelligenceNotEnabled:
                    return "⚠️ Apple Intelligence ist ausgeschaltet. Einstellungen → Apple Intelligence & Siri → einschalten."
                case .modelNotReady:
                    return "⏳ Das Modell wird noch geladen. Bitte WLAN und Strom anschließen und später erneut versuchen."
                @unknown default:
                    return "❌ Nicht verfügbar: \(String(describing: reason))"
                }
            }
        }
        return "❌ iPadOS 26 oder neuer erforderlich."
        #else
        return "❌ Das Framework „FoundationModels“ steht in dieser Swift-Playgrounds-Version nicht zur Verfügung."
        #endif
    }

    static func extract(lines: [OCRLine]) async throws -> [(String, String)] {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            guard case .available = SystemLanguageModel.default.availability else {
                throw AIError.unavailable(statusText())
            }
            let maxH = lines.map { $0.height }.max() ?? 1
            let text = lines.map { l -> String in
                let size = l.height > maxH * 0.75 ? "groß" : (l.height > maxH * 0.45 ? "mittel" : "klein")
                return "[\(size)] \(l.text)"
            }.joined(separator: "\n")

            let session = LanguageModelSession(instructions: """
            Du ordnest den Text einer fotografierten Visitenkarte den Kontaktfeldern zu.
            Jede Zeile beginnt mit der relativen Schriftgröße in eckigen Klammern.
            Übernimm Werte genau so, wie sie auf der Karte stehen, korrigiere nur offensichtliche Texterkennungsfehler
            (z. B. ein als 0 oder Buchstabe erkanntes Telefon- oder Mail-Symbol vor einer Nummer oder Adresse).
            Erfinde nichts. Lass Felder leer, wenn die Angabe fehlt.
            """)
            let response = try await session.respond(
                to: "Text der Visitenkarte:\n\(text)",
                generating: CardFields.self
            )
            let f = response.content
            return [
                ("Titel", f.titel), ("Vorname", f.vorname), ("Nachname", f.nachname),
                ("Firma", f.firma), ("Abteilung", f.abteilung), ("Position", f.position),
                ("Telefon", f.telefon), ("Mobil", f.mobil), ("Fax", f.fax),
                ("E-Mail", f.email), ("Website", f.website),
                ("Straße", f.strasse), ("PLZ", f.plz), ("Ort", f.ort), ("Land", f.land),
                ("Sonstiges", f.sonstiges)
            ]
        }
        throw AIError.unavailable("iPadOS 26 oder neuer erforderlich.")
        #else
        throw AIError.unavailable(statusText())
        #endif
    }
}
