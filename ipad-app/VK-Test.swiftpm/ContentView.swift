import SwiftUI
import PhotosUI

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
