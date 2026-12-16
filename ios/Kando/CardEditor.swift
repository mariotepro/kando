import SwiftUI

struct CardEditor: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State var card: Card
    @State private var labelID: Int?
    @State private var hasDue: Bool
    @State private var due: Date

    private static let day: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter
    }()

    init(card: Card) {
        _card = State(initialValue: card)
        _labelID = State(initialValue: card.primaryLabel?.id)
        _hasDue = State(initialValue: card.dueDate != nil)
        _due = State(initialValue: card.dueDate.flatMap(Self.day.date) ?? .now)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Título", text: $card.title, axis: .vertical)
                    TextField("Notas", text: Binding(get: { card.notes ?? "" }, set: { card.notes = $0 }), axis: .vertical)
                        .lineLimit(4...12)
                    Toggle("Fecha límite", isOn: $hasDue)
                    if hasDue {
                        DatePicker("Fecha", selection: $due, displayedComponents: .date)
                    }
                }
                .listRowBackground(Theme.surface)
                Section {
                    Picker("Etiqueta", selection: $labelID) {
                        Text("Sin etiqueta").tag(Int?.none)
                        ForEach(store.snapshot?.labels ?? []) { Text($0.name).tag(Optional($0.id)) }
                    }
                    Picker("Columna", selection: $card.columnId) {
                        ForEach(store.snapshot?.columns ?? []) { Text($0.name).tag($0.id) }
                    }
                } footer: {
                    if card.parentTaskId != nil { Text("Una subtarea hereda etiqueta y columna de su tarea padre.") }
                }
                .disabled(card.parentTaskId != nil)
                .listRowBackground(Theme.surface)
            }
            .paperBackground()
            .navigationTitle("Tarea")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Guardar") {
                        card.dueDate = hasDue ? Self.day.string(from: due) : nil
                        Task {
                            if await store.save(card, label: labelID) { dismiss() }
                        }
                    }
                    .disabled(card.title.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}
