import SwiftUI
import UniformTypeIdentifiers

struct BoardScreen: View {
    @Environment(Store.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @State private var columnID: Int?
    @State private var editing: Card?
    @State private var dropTarget: Int?
    @State private var dragEdge = 0

    var body: some View {
        NavigationStack {
            Group {
                if let snapshot = store.snapshot {
                    VStack(spacing: 0) {
                        columnBar(snapshot.columns)
                        GeometryReader { geometry in
                            TabView(selection: $columnID) {
                                ForEach(snapshot.columns) { column in
                                    ColumnView(column: column, editing: $editing).tag(Optional(column.id))
                                }
                            }
                            .tabViewStyle(.page(indexDisplayMode: .never))
                            // Holding a card near a side flips pages; dropping anywhere files it in the visible column.
                            .onDrop(of: [.plainText], delegate: ColumnDropDelegate(
                                width: geometry.size.width, edge: $dragEdge,
                                drop: { id in if let columnID { Task { await store.moveTask(id: id, to: columnID) } } }))
                            .overlay(alignment: dragEdge < 0 ? .leading : .trailing) {
                                if dragEdge != 0 {
                                    LinearGradient(colors: [Color(hex: "#cba6f7").opacity(0.35), .clear],
                                                   startPoint: dragEdge < 0 ? .leading : .trailing,
                                                   endPoint: dragEdge < 0 ? .trailing : .leading)
                                        .frame(width: ColumnDropDelegate.edgeWidth)
                                        .allowsHitTesting(false)
                                }
                            }
                        }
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
        .task(id: dragEdge) {
            // Cancelled and restarted whenever the finger enters or leaves an edge zone.
            while dragEdge != 0 {
                try? await Task.sleep(for: .milliseconds(700))
                guard !Task.isCancelled else { return }
                stepColumn(dragEdge)
            }
        }
        .task {
            // Pick up changes made from the web (or another device) every few seconds.
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(5))
                if scenePhase == .active && editing == nil { await store.reload(quiet: true) }
            }
        }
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

    private func stepColumn(_ direction: Int) {
        let ids = store.snapshot?.columns.map(\.id) ?? []
        guard let current = ids.firstIndex(where: { $0 == columnID }) else { return }
        let next = current + direction
        if ids.indices.contains(next) { withAnimation { columnID = ids[next] } }
    }

    /// Dropping a card on a column's tab moves it there (top of the column).
    /// The tabs sit still when they fit, and scroll only on boards with many columns.
    private func columnBar(_ columns: [BoardColumn]) -> some View {
        let tabs = HStack {
            ForEach(columns) { column in
                let highlighted = dropTarget == column.id || column.id == columnID
                Button("\(column.name) \(column.tasks.count)") {
                    withAnimation { columnID = column.id }
                }
                .font(.footnote)
                .buttonStyle(.bordered)
                .controlSize(.small)
                .tint(highlighted ? Color(hex: "#cba6f7") : .gray)
                .scaleEffect(dropTarget == column.id ? 1.08 : 1)
                .dropDestination(for: String.self) { ids, _ in
                    guard let id = ids.first.flatMap(Int.init) else { return false }
                    Task { await store.moveTask(id: id, to: column.id) }
                    return true
                } isTargeted: { targeted in
                    if targeted { dropTarget = column.id } else if dropTarget == column.id { dropTarget = nil }
                }
            }
        }
        .padding(.horizontal)
        .padding(.vertical, 8)
        return ViewThatFits(in: .horizontal) {
            tabs
            ScrollView(.horizontal) { tabs }.scrollIndicators(.hidden)
        }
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
            ForEach(column.tasks) { card in
                row(card)
            }
        }
        .safeAreaInset(edge: .bottom) { quickAdd }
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

    private var quickAdd: some View {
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
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .background(.bar)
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
        .draggable(String(card.id))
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

struct ColumnDropDelegate: DropDelegate {
    static let edgeWidth: CGFloat = 56

    let width: CGFloat
    @Binding var edge: Int
    let drop: (Int) -> Void

    func dropEntered(info: DropInfo) { edge = zone(info.location.x) }

    func dropUpdated(info: DropInfo) -> DropProposal? {
        let zone = zone(info.location.x)
        if zone != edge { edge = zone }
        return DropProposal(operation: .copy)
    }

    func dropExited(info: DropInfo) { edge = 0 }

    func performDrop(info: DropInfo) -> Bool {
        edge = 0
        guard let provider = info.itemProviders(for: [.plainText]).first else { return false }
        _ = provider.loadObject(ofClass: NSString.self) { object, _ in
            guard let id = (object as? String).flatMap(Int.init) else { return }
            DispatchQueue.main.async { drop(id) }
        }
        return true
    }

    private func zone(_ x: CGFloat) -> Int {
        x < Self.edgeWidth ? -1 : (x > width - Self.edgeWidth ? 1 : 0)
    }
}
