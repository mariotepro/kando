import SwiftUI

struct BoardScreen: View {
    @Environment(Store.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @State private var columnID: Int?
    @State private var editing: Card?

    var body: some View {
        NavigationStack {
            Group {
                if let snapshot = store.snapshot {
                    VStack(spacing: 0) {
                        columnBar(snapshot.columns)
                        TabView(selection: $columnID) {
                            ForEach(snapshot.columns) { column in
                                ColumnView(column: column, editing: $editing).tag(Optional(column.id))
                            }
                        }
                        .tabViewStyle(.page(indexDisplayMode: .never))
                    }
                } else {
                    ProgressView()
                }
            }
            .navigationTitle(store.snapshot?.board.name ?? "Kando")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                Menu("Tableros", systemImage: "rectangle.stack") {
                    @Bindable var store = store
                    Picker("Tablero", selection: $store.boardID) {
                        ForEach(store.boards) { Text($0.name).tag(Optional($0.id)) }
                    }
                    Button("Recargar", systemImage: "arrow.clockwise") { Task { await store.reload() } }
                    Button("Cerrar sesión", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
                        store.logout()
                    }
                }
            }
            .sheet(item: $editing) { card in
                CardEditor(card: card)
            }
        }
        .task(id: store.boardID) { await store.reload() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await store.reload() } }
        }
        .onChange(of: store.snapshot?.columns.map(\.id)) {
            // Like the web on mobile: start on "Hoy" when the board changes.
            let columns = store.snapshot?.columns ?? []
            if !columns.contains(where: { $0.id == columnID }) {
                columnID = (columns.first { $0.name == "Hoy" && !$0.tasks.isEmpty } ?? columns.first)?.id
            }
        }
    }

    private func columnBar(_ columns: [BoardColumn]) -> some View {
        ScrollView(.horizontal) {
            HStack {
                ForEach(columns) { column in
                    Button("\(column.name)  \(column.tasks.count)") {
                        withAnimation { columnID = column.id }
                    }
                    .buttonStyle(.bordered)
                    .tint(column.id == columnID ? Color.accentColor : .gray)
                }
            }
            .padding(.horizontal)
            .padding(.vertical, 8)
        }
        .scrollIndicators(.hidden)
    }
}

struct ColumnView: View {
    @Environment(Store.self) private var store
    let column: BoardColumn
    @Binding var editing: Card?

    @State private var title = ""
    @State private var labelID: Int?
    @State private var parent: Card?
    @State private var subtaskTitle = ""
    @State private var doomed: Card?

    var body: some View {
        List {
            Section {
                HStack {
                    TextField("Nueva tarea #etiqueta", text: $title)
                        .submitLabel(.done)
                        .onSubmit(add)
                    Menu {
                        Picker("Etiqueta", selection: $labelID) {
                            Text("Según #etiqueta").tag(Int?.none)
                            ForEach(store.snapshot?.labels ?? []) { Text($0.name).tag(Optional($0.id)) }
                        }
                    } label: {
                        if let label = store.snapshot?.labels.first(where: { $0.id == labelID }) {
                            Chip(label: label)
                        } else {
                            Image(systemName: "tag")
                        }
                    }
                }
            }
            ForEach(column.tasks) { card in
                row(card)
            }
        }
        .refreshable { await store.reload() }
        .alert("Nueva subtarea", isPresented: Binding(get: { parent != nil }, set: { if !$0 { parent = nil } }),
               presenting: parent) { parent in
            TextField("Título", text: $subtaskTitle)
            Button("Crear") {
                let title = subtaskTitle
                Task { await store.addSubtask(title, to: parent) }
            }
            Button("Cancelar", role: .cancel) {}
        }
        .confirmationDialog("¿Eliminar la tarea?",
                            isPresented: Binding(get: { doomed != nil }, set: { if !$0 { doomed = nil } }),
                            titleVisibility: .visible, presenting: doomed) { card in
            Button("Eliminar", role: .destructive) { Task { await store.delete(card) } }
        } message: { Text($0.title) }
    }

    private func add() {
        let text = title.trimmingCharacters(in: .whitespaces)
        guard !text.isEmpty else { return }
        Task {
            // Keep the text if the server rejects it (e.g. unknown #label).
            if await store.add(text, column: column.id, label: labelID) { title = "" }
        }
    }

    private func row(_ card: Card) -> some View {
        HStack(alignment: .firstTextBaseline) {
            if card.parentTaskId != nil {
                Button {
                    Task { await store.toggle(card) }
                } label: {
                    Image(systemName: card.completed ? "checkmark.circle.fill" : "circle")
                }
                .buttonStyle(.borderless)
                .accessibilityLabel(card.completed ? "Marcar pendiente" : "Marcar hecha")
            }
            Button { editing = card } label: {
                VStack(alignment: .leading, spacing: 6) {
                    Text(card.title)
                        .strikethrough(card.completed)
                        .foregroundStyle(.primary)
                    HStack {
                        if card.parentTaskId == nil, let label = card.primaryLabel { Chip(label: label) }
                        if let due = card.dueDate {
                            Label(due, systemImage: "calendar").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .padding(.leading, card.parentTaskId == nil ? 0 : 24)
        .swipeActions {
            Button("Eliminar", systemImage: "trash") { doomed = card }.tint(.red)
        }
        .swipeActions(edge: .leading) {
            if card.parentTaskId == nil {
                Button("Subtarea", systemImage: "plus") { subtaskTitle = ""; parent = card }.tint(.teal)
            }
        }
        .contextMenu {
            Menu("Mover a", systemImage: "arrow.right") {
                ForEach(store.snapshot?.columns.filter { $0.id != column.id } ?? []) { target in
                    Button(target.name) { Task { await store.move(card, to: target.id) } }
                }
            }
            if card.parentTaskId == nil {
                Button("Añadir subtarea", systemImage: "plus") { subtaskTitle = ""; parent = card }
            }
            Button("Eliminar", systemImage: "trash", role: .destructive) { doomed = card }
        }
    }
}

struct Chip: View {
    let label: Tag

    var body: some View {
        Text(label.name)
            .font(.caption)
            .padding(.horizontal, 8)
            .padding(.vertical, 2)
            .foregroundStyle(Color(hex: label.color))
            .background(Color(hex: label.color).opacity(0.18), in: Capsule())
    }
}
