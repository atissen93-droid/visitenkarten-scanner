import UIKit
import Vision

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
