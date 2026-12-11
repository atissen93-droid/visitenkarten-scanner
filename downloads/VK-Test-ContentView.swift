// VK-Test – alles in einer Datei.
// In Swift Playgrounds den gesamten Inhalt von ContentView.swift durch diesen Text ersetzen.
import SwiftUI
import PhotosUI
import UIKit
import Vision
#if canImport(FoundationModels)
import FoundationModels
#endif


/// Machbarkeitstest: Kamera → Apple Vision (Texterkennung) → Apple Intelligence (Zuordnung).
/// Alles läuft auf dem Gerät. Es gibt keinerlei Netzwerkzugriffe.
struct ContentView: View {
    @State private var image: UIImage?
    @State private var showCamera = false
    @State private var pickerItem: PhotosPickerItem?
    @State private var lines: [OCRLine] = []
    @State private var visionInfo = ""
    @State private var aiStatus = AIEngine.statusText()
    @State private var aiResult: [(String, String)] = []
    @State private var aiInfo = ""
    @State private var detectorResult: [(String, String)] = []
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section("1. Karte aufnehmen") {
                    HStack {
                        Button {
                            showCamera = true
                        } label: {
                            Label("Foto aufnehmen", systemImage: "camera")
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(!UIImagePickerController.isSourceTypeAvailable(.camera))

                        PhotosPicker(selection: $pickerItem, matching: .images) {
                            Label("Aus Fotos wählen", systemImage: "photo")
                        }
                        .buttonStyle(.bordered)
                    }
                    if let image {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFit()
                            .frame(maxHeight: 260)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                    }
                    if busy { ProgressView("Wird ausgewertet …") }
                }

                Section("2. Apple Intelligence (Status)") {
                    Text(aiStatus)
                }

                if !lines.isEmpty {
                    Section("3. Apple Vision – erkannter Text") {
                        Text(visionInfo).font(.footnote).foregroundStyle(.secondary)
                        ForEach(lines) { l in
                            HStack {
                                Text(l.text).font(.system(.body, design: .monospaced))
                                Spacer()
                                Text(String(format: "%.0f %%", l.confidence * 100))
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }

                if !aiResult.isEmpty || !aiInfo.isEmpty {
                    Section("4. Zuordnung durch Apple Intelligence") {
                        if !aiInfo.isEmpty { Text(aiInfo).font(.footnote).foregroundStyle(.secondary) }
                        ForEach(Array(aiResult.enumerated()), id: \.offset) { _, row in
                            LabeledContent(row.0, value: row.1.isEmpty ? "–" : row.1)
                        }
                    }
                }

                if !detectorResult.isEmpty {
                    Section("5. Zum Vergleich: Apple Datenerkennung (ohne KI)") {
                        ForEach(Array(detectorResult.enumerated()), id: \.offset) { _, row in
                            LabeledContent(row.0, value: row.1)
                        }
                    }
                }
            }
            .navigationTitle("Visitenkarten – Test")
        }
        .sheet(isPresented: $showCamera) {
            CameraPicker { img in
                showCamera = false
                if let img { process(img) }
            }
            .ignoresSafeArea()
        }
        .onChange(of: pickerItem) { _, item in
            guard let item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self), let img = UIImage(data: data) {
                    process(img)
                }
            }
        }
    }

    private func process(_ img: UIImage) {
        image = img
        lines = []; aiResult = []; aiInfo = ""; detectorResult = []
        busy = true
        Task {
            let t0 = Date()
            let found = await OCR.recognize(img)
            let dt = Date().timeIntervalSince(t0)
            lines = found
            visionInfo = "\(found.count) Zeilen in \(String(format: "%.1f", dt)) s erkannt"
            detectorResult = DataDetect.run(found.map { $0.text }.joined(separator: "\n"))

            aiStatus = AIEngine.statusText()
            let t1 = Date()
            do {
                let result = try await AIEngine.extract(lines: found)
                aiResult = result
                aiInfo = "Antwort in \(String(format: "%.1f", Date().timeIntervalSince(t1))) s (auf dem Gerät)"
            } catch {
                aiInfo = "KI-Zuordnung nicht möglich: \(error.localizedDescription)"
            }
            busy = false
        }
    }
}

/// Kamera über das System-Kameramodul (UIImagePickerController).
struct CameraPicker: UIViewControllerRepresentable {
    var onDone: (UIImage?) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onDone: onDone) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let p = UIImagePickerController()
        p.sourceType = .camera
        p.delegate = context.coordinator
        return p
    }

    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let onDone: (UIImage?) -> Void
        init(onDone: @escaping (UIImage?) -> Void) { self.onDone = onDone }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            onDone(info[.originalImage] as? UIImage)
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            onDone(nil)
        }
    }
}


struct OCRLine: Identifiable {
    let id = UUID()
    let text: String
    let confidence: Float
    /// relative Schrifthöhe (0…1, bezogen auf die Bildhöhe)
    let height: CGFloat
    let top: CGFloat
    let left: CGFloat
}

enum OCR {
    /// Texterkennung mit Apple Vision, vollständig auf dem Gerät.
    static func recognize(_ image: UIImage) async -> [OCRLine] {
        guard let cg = image.cgImage else { return [] }
        let orientation = CGImagePropertyOrientation(image.imageOrientation)
        return await Task.detached(priority: .userInitiated) { () -> [OCRLine] in
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = true
            request.recognitionLanguages = ["de-DE", "en-US"]
            request.automaticallyDetectsLanguage = true
            let handler = VNImageRequestHandler(cgImage: cg, orientation: orientation, options: [:])
            do { try handler.perform([request]) } catch { return [] }
            var out: [OCRLine] = []
            for o in request.results ?? [] {
                guard let c = o.topCandidates(1).first else { continue }
                let b = o.boundingBox // normiert, Ursprung unten links
                out.append(OCRLine(text: c.string, confidence: c.confidence, height: b.height, top: 1 - b.maxY, left: b.minX))
            }
            // Lesereihenfolge: oben nach unten, dann links nach rechts
            out.sort { a, b in
                if abs(a.top - b.top) < min(a.height, b.height) * 0.5 { return a.left < b.left }
                return a.top < b.top
            }
            return out
        }.value
    }
}

extension CGImagePropertyOrientation {
    init(_ o: UIImage.Orientation) {
        switch o {
        case .up: self = .up
        case .upMirrored: self = .upMirrored
        case .down: self = .down
        case .downMirrored: self = .downMirrored
        case .left: self = .left
        case .leftMirrored: self = .leftMirrored
        case .right: self = .right
        case .rightMirrored: self = .rightMirrored
        @unknown default: self = .up
        }
    }
}

/// Apples klassische Datenerkennung (Telefon, E-Mail, Web, Adresse) – ohne KI, zum Vergleich.
enum DataDetect {
    static func run(_ text: String) -> [(String, String)] {
        let types: NSTextCheckingResult.CheckingType = [.phoneNumber, .link, .address]
        guard let det = try? NSDataDetector(types: types.rawValue) else { return [] }
        var out: [(String, String)] = []
        let ns = text as NSString
        for m in det.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            let s = ns.substring(with: m.range)
            switch m.resultType {
            case .phoneNumber: out.append(("Telefon", m.phoneNumber ?? s))
            case .link:
                if let url = m.url, url.scheme == "mailto" {
                    out.append(("E-Mail", url.absoluteString.replacingOccurrences(of: "mailto:", with: "")))
                } else {
                    out.append(("Web", m.url?.absoluteString ?? s))
                }
            case .address: out.append(("Adresse", s.replacingOccurrences(of: "\n", with: ", ")))
            default: break
            }
        }
        return out
    }
}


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
