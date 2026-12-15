import SwiftUI

/// The card being carried by a long-press drag. It lives above the pages, so flipping columns
/// under the finger cannot tear it down.
@Observable final class DragState {
    var card: Card?
    var location = CGPoint.zero
}

struct BoardScreen: View {
    @Environment(Store.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @State private var columnID: Int?
    @State private var editing: Card?
    @State private var drag = DragState()
    @State private var boardFrame = CGRect.zero

    private static let edgeWidth: CGFloat = 56

    /// -1 / 1 while the carried card is held near the left / right edge, else 0.
    private var edgeZone: Int {
        guard drag.card != nil else { return 0 }
        let x = drag.location.x - boardFrame.minX
        return x < Self.edgeWidth ? -1 : (x > boardFrame.width - Self.edgeWidth ? 1 : 0)
    }

    var body: some View {
        NavigationStack {
            Group {
                if let snapshot = store.snapshot {
                    VStack(spacing: 0) {
                        columnBar(snapshot.columns)
                        ScrollView(.horizontal) {
                            HStack(spacing: 0) {
                                ForEach(snapshot.columns) { column in
                                    ColumnView(column: column, editing: $editing, onDrop: drop)
                                        .containerRelativeFrame(.horizontal)
                                        .id(column.id)
                                }
                            }
                            .scrollTargetLayout()
                        }
                        .scrollIndicators(.hidden)
                        .scrollTargetBehavior(.paging)
                        .scrollPosition(id: $columnID)
                        .scrollDisabled(drag.card != nil)
                    }
                } else {
                    ProgressView()
                }
            }
            .environment(drag)
            .onGeometryChange(for: CGRect.self, of: { $0.frame(in: .global) }) { boardFrame = $0 }
            .overlay { ghost }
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
        .task(id: edgeZone) {
            // Cancelled and restarted whenever the finger enters or leaves an edge zone.
            while edgeZone != 0 {
                try? await Task.sleep(for: .milliseconds(700))
                guard !Task.isCancelled else { return }
                stepColumn(edgeZone)
            }
        }
        .task {
            // Pick up changes made from the web (or another device) every few seconds.
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(5))
                if scenePhase == .active && editing == nil && drag.card == nil { await store.reload(quiet: true) }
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

    /// Releasing a carried card files it in the column on show (top of the column).
    private func drop(_ card: Card) {
        guard let columnID else { return }
        Task { await store.moveTask(id: card.id, to: columnID) }
    }

    private var ghost: some View {
        GeometryReader { geometry in
            if let card = drag.card {
                Text(card.title)
                    .padding(12)
                    .frame(maxWidth: 260, alignment: .leading)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
                    .shadow(radius: 8)
                    .position(x: drag.location.x - geometry.frame(in: .global).minX,
                              y: drag.location.y - geometry.frame(in: .global).minY - 40)
            }
        }
        .allowsHitTesting(false)
    }

    private func stepColumn(_ direction: Int) {
        let ids = store.snapshot?.columns.map(\.id) ?? []
        guard let current = ids.firstIndex(where: { $0 == columnID }) else { return }
        let next = current + direction
        if ids.indices.contains(next) { withAnimation { columnID = ids[next] } }
    }

    /// The tabs sit still when they fit, and scroll only on boards with many columns.
    private func columnBar(_ columns: [BoardColumn]) -> some View {
        let tabs = HStack {
            ForEach(columns) { column in
                Button("\(column.name) \(column.tasks.count)") {
                    withAnimation { columnID = column.id }
                }
                .font(.footnote)
                .buttonStyle(.bordered)
                .controlSize(.small)
                .tint(column.id == columnID ? Color(hex: "#cba6f7") : .gray)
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
    @Environment(DragState.self) private var drag
    let column: BoardColumn
    @Binding var editing: Card?
    let onDrop: (Card) -> Void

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
        .scrollDisabled(drag.card != nil)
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
        .opacity(drag.card?.id == card.id ? 0.3 : 1)
        .simultaneousGesture(carry(card), including: card.parentTaskId == nil ? .all : .none)
        .swipeActions {
            Button("Eliminar", systemImage: "trash") { doomed = card }.tint(.red)
        }
        .swipeActions(edge: .leading) {
            if card.parentTaskId == nil {
                Button("Subtarea", systemImage: "plus") { subtaskTitle = ""; parent = card }.tint(.teal)
            }
        }
    }

    /// Long-press, then drag: the card follows the finger; letting go files it in the column on show.
    private func carry(_ card: Card) -> some Gesture {
        LongPressGesture(minimumDuration: 0.35)
            .sequenced(before: DragGesture(minimumDistance: 0, coordinateSpace: .global))
            .onChanged { value in
                guard case .second(true, let move?) = value else { return }
                if drag.card == nil { UIImpactFeedbackGenerator(style: .medium).impactOccurred() }
                drag.card = card
                drag.location = move.location
            }
            .onEnded { _ in
                if let carried = drag.card { onDrop(carried) }
                drag.card = nil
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
