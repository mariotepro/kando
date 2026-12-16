import SwiftUI

/// The card being carried by a long-press drag. It lives above the pages, so flipping columns
/// under the finger cannot tear it down.
@Observable final class DragState {
    var card: Card?
    var location = CGPoint.zero
    /// Card under a long press that has not moved yet: released it opens the menu, moved it is dragged.
    var held: Card?
    /// Card whose menu has to open now.
    var menu: Card?
    var origin = CGPoint.zero
    /// Where the card was on screen when the press began, so its copy has its size and stays
    /// under the finger by the same point it was grabbed.
    var frame = CGRect.zero
    var columnDone = false
    /// Where the carried card would go among its siblings, while it is over its own column.
    var slot: Int?
}

/// UIKit's recognizer rather than a SwiftUI gesture: it lets the list scroll until the press
/// is long enough, and it reports cancellation.
struct LongPress: UIGestureRecognizerRepresentable {
    let action: (UIGestureRecognizer.State, CGPoint) -> Void

    func makeUIGestureRecognizer(context: Context) -> UILongPressGestureRecognizer {
        let recognizer = UILongPressGestureRecognizer()
        recognizer.minimumPressDuration = 0.35
        return recognizer
    }

    func handleUIGestureRecognizerAction(_ recognizer: UILongPressGestureRecognizer, context: Context) {
        action(recognizer.state, recognizer.location(in: nil))
    }
}

/// Horizontal pan for the actions of a row. It goes before the pager's own pan, except for a
/// quick flick, which is left to the pager to change column.
struct SwipePan: UIGestureRecognizerRepresentable {
    let right: Bool
    let action: (UIGestureRecognizer.State, CGFloat) -> Void

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        /// Points per second above which a swipe means "change column".
        static let flick: CGFloat = 300
        var right = true

        func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
            guard let pan = recognizer as? UIPanGestureRecognizer else { return true }
            let velocity = pan.velocity(in: nil)
            return abs(velocity.x) > abs(velocity.y) && abs(velocity.x) < Self.flick && (right || velocity.x < 0)
        }

        func gestureRecognizer(_ recognizer: UIGestureRecognizer,
                               shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
            other is UIPanGestureRecognizer
        }
    }

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let recognizer = UIPanGestureRecognizer()
        recognizer.delegate = context.coordinator
        context.coordinator.right = right
        return recognizer
    }

    func updateUIGestureRecognizer(_ recognizer: UIPanGestureRecognizer, context: Context) {
        context.coordinator.right = right
    }

    func handleUIGestureRecognizerAction(_ recognizer: UIPanGestureRecognizer, context: Context) {
        action(recognizer.state, recognizer.translation(in: nil).x)
    }
}

/// Opens a real iOS menu at a point. UIKit only shows one from a control, so this is an
/// invisible button that gets "pressed" from code.
struct MenuPresenter: UIViewRepresentable {
    let point: CGPoint
    let menu: UIMenu?
    let presented: () -> Void

    final class Host: UIView {
        let button = UIButton()
        override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? { nil }
    }

    func makeUIView(context: Context) -> Host {
        let host = Host()
        host.button.showsMenuAsPrimaryAction = true
        host.button.preferredMenuElementOrder = .fixed
        host.addSubview(host.button)
        return host
    }

    func updateUIView(_ host: Host, context: Context) {
        guard let menu else { return }
        host.button.menu = menu
        DispatchQueue.main.async {
            let local = host.convert(point, from: nil)
            host.button.frame = CGRect(x: local.x - 1, y: local.y - 1, width: 2, height: 2)
            host.button.performPrimaryAction()
            presented()
        }
    }
}

struct BoardScreen: View {
    @Environment(Store.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @State private var columnID: Int?
    @State private var editing: Card?
    @State private var drag = DragState()
    @State private var boardFrame = CGRect.zero
    @State private var search = ""
    @State private var searching = false
    @FocusState private var searchFocused: Bool
    @State private var sheet: SettingsSheet?
    @State private var parent: Card?
    @State private var subtaskTitle = ""
    @State private var doomed: Card?
    @State private var creatingBoard = false
    @State private var boardName = ""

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
                        if searching { searchField }
                        columnBar(snapshot.columns)
                        ScrollView(.horizontal) {
                            HStack(spacing: 0) {
                                ForEach(snapshot.columns) { column in
                                    page(column)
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
                        .overlay(alignment: .bottom) { QuickAdd(columnID: $columnID) }
                    }
                } else {
                    ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .background(Theme.paper)
            .environment(drag)
            .onGeometryChange(for: CGRect.self, of: { $0.frame(in: .global) }) { boardFrame = $0 }
            .overlay {
                MenuPresenter(point: drag.origin, menu: drag.menu.map(menu(for:))) { drag.menu = nil }
                    .ignoresSafeArea()
            }
            .alert("Nueva subtarea", isPresented: Binding(get: { parent != nil }, set: { if !$0 { parent = nil } }),
                   presenting: parent) { parent in
                TextField("Título", text: $subtaskTitle)
                Button("Crear") {
                    let title = subtaskTitle
                    Task { await store.addSubtask(title, to: parent) }
                }
                Button("Cancelar", role: .cancel) {}
            }
            .alert("Nuevo tablero", isPresented: $creatingBoard) {
                TextField("Nombre", text: $boardName)
                Button("Crear") {
                    let name = boardName
                    Task { await store.createBoard(name) }
                }
                Button("Cancelar", role: .cancel) {}
            }
            .sheet(item: $sheet) { sheet in
                switch sheet {
                case .columns: ColumnsSettings()
                case .labels: LabelsSettings()
                case .profile: ProfileSettings()
                }
            }
            .navigationTitle(store.snapshot?.board.name ?? "Kando")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { toolbar }
            .toolbarTitleMenu {
                @Bindable var store = store
                Picker("Tablero", selection: $store.boardID) {
                    ForEach(store.boards) { Text($0.name).tag(Optional($0.id)) }
                }
            }
            .sheet(item: $editing) { card in
                CardEditor(card: card)
            }
        }
        // On the stack and not inside it: the navigation bar draws over its own content.
        .overlay { ghost }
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
                // Not scenePhase: this closure keeps the value it had when the task started.
                if UIApplication.shared.applicationState == .active && editing == nil && drag.card == nil { await store.reload(quiet: true) }
            }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await store.reload() } }
        }
        .onChange(of: store.snapshot?.columns.map(\.id), initial: true) {
            // Like the web on mobile: start on "Hoy" when the board changes.
            let columns = store.snapshot?.columns ?? []
            let keep = columns.contains { $0.id == columnID } ? columnID
                : (columns.first { $0.name == "Hoy" && !$0.tasks.isEmpty } ?? columns.first)?.id
            // Set it again after layout: when columns are added or reordered the pager keeps
            // its old offset, which would show a different column than the selected one.
            columnID = nil
            Task {
                try? await Task.sleep(for: .milliseconds(80))
                columnID = keep
            }
        }
    }

    // Its own function: inline, the pager is too much for the type checker.
    private func page(_ column: BoardColumn) -> some View {
        let shown = column.id == columnID
        let incoming: Card? = shown && drag.card?.columnId != column.id ? drag.card : nil
        return ColumnView(column: column, active: shown, incoming: incoming, search: search,
                          editing: $editing, onDrop: drop, doomed: $doomed,
                          onSubtask: { subtaskTitle = ""; parent = $0 })
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            Button("Buscar", systemImage: "magnifyingglass") {
                if searching { closeSearch() } else { withAnimation(.snappy) { searching = true } }
            }
        }
        ToolbarItem(placement: .topBarTrailing) { optionsMenu }
    }

    private var optionsMenu: some View {
        Menu("Opciones", systemImage: "ellipsis") {
            Button("Nuevo tablero", systemImage: "plus") {
                boardName = ""
                creatingBoard = true
            }
            Divider()
            Button("Columnas", systemImage: "rectangle.split.3x1") { sheet = .columns }
            Button("Etiquetas", systemImage: "tag") { sheet = .labels }
            Button("Editar perfil", systemImage: "person.crop.circle") { sheet = .profile }
            Divider()
            Button("Recargar", systemImage: "arrow.clockwise") { Task { await store.reload(userInitiated: true) } }
            Button("Cerrar sesión", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
                store.logout()
            }
        }
    }

    private var searchField: some View {
        HStack(spacing: 8) {
            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField("Buscar tareas", text: $search)
                    .focused($searchFocused)
                    .submitLabel(.search)
            }
            .padding(.horizontal, 16)
            .frame(height: 48)
            .glass(in: Capsule())
            Button(action: closeSearch) {
                Image(systemName: "xmark").frame(width: 48, height: 48).contentShape(Circle())
            }
            .buttonStyle(.plain)
            .glass(in: Circle())
            .accessibilityLabel("Cerrar búsqueda")
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .transition(.move(edge: .top).combined(with: .opacity))
        .onAppear { searchFocused = true }
    }

    private func closeSearch() {
        search = ""
        withAnimation(.snappy) { searching = false }
    }

    /// Releasing a carried card files it in the column on show (top of the column).
    private func drop(_ card: Card) {
        guard let columnID else { return }
        if card.columnId == columnID {
            guard let slot = drag.slot else { return }
            Task { await store.reorder(card, to: slot) }
        } else {
            Task { await store.moveTask(id: card.id, to: columnID) }
        }
    }

    private var ghost: some View {
        GeometryReader { geometry in
            if let card = drag.card {
                let size = drag.frame.size
                let screen = geometry.frame(in: .global)
                CardFace(card: card, columnDone: drag.columnDone)
                    .cardChrome(card)
                    .frame(width: size.width, height: size.height)
                    .shadow(color: .black.opacity(0.2), radius: 12, y: 6)
                    .position(x: drag.location.x - (drag.origin.x - drag.frame.minX) + size.width / 2 - screen.minX,
                              y: drag.location.y - (drag.origin.y - drag.frame.minY) + size.height / 2 - screen.minY)
            }
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
    }

    private func menu(for card: Card) -> UIMenu {
        func action(_ title: String, _ icon: String, _ attributes: UIMenuElement.Attributes = [],
                    _ run: @escaping () -> Void) -> UIAction {
            UIAction(title: title, image: UIImage(systemName: icon), attributes: attributes) { _ in run() }
        }
        var main = [action("Editar", "pencil") { editing = card }]
        if card.parentTaskId == nil {
            main.append(action("Añadir subtarea", "plus") { subtaskTitle = ""; parent = card })
        }
        let targets = (store.snapshot?.columns ?? []).filter { $0.id != card.columnId }.map { column in
            UIAction(title: column.name) { _ in Task { await store.move(card, to: column.id) } }
        }
        var children: [UIMenuElement] = main
        if !targets.isEmpty {
            children.append(UIMenu(title: "Mover a", image: UIImage(systemName: "arrow.right"), children: targets))
        }
        children.append(UIMenu(options: .displayInline,
                               children: [action("Eliminar", "trash", .destructive) { doomed = card }]))
        return UIMenu(children: children)
    }

    private func stepColumn(_ direction: Int) {
        let ids = store.snapshot?.columns.map(\.id) ?? []
        guard let current = ids.firstIndex(where: { $0 == columnID }) else { return }
        let next = current + direction
        if ids.indices.contains(next) { withAnimation { columnID = ids[next] } }
    }

    /// The tabs sit still when they fit, and scroll only on boards with many columns.
    private func columnBar(_ columns: [BoardColumn]) -> some View {
        let tabs = HStack(spacing: 0) {
            ForEach(columns) { column in
                let selected = column.id == columnID
                Button {
                    withAnimation { columnID = column.id }
                } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 4) {
                        Text(column.name).font(Font(Typeface.display(15, .subheadline)))
                        Text("\(column.tasks.count)").font(Typeface.mono(11, .caption2))
                    }
                    .foregroundStyle(selected ? Theme.tabText : Theme.ink2)
                    .padding(.horizontal, 9)
                    .frame(minHeight: 34)
                    .background(selected ? Theme.tabFill : .clear, in: Capsule())
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(selected ? .isSelected : [])
                .id(Optional(column.id))
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 2)
        return ViewThatFits(in: .horizontal) {
            tabs
            ScrollViewReader { proxy in
                ScrollView(.horizontal) { tabs }
                    .scrollIndicators(.hidden)
                    // Half a screen of margin on each side, so the first and last tab can sit centred too.
                    .contentMargins(.horizontal, max(0, boardFrame.width / 2 - 30), for: .scrollContent)
                    .onAppear { proxy.scrollTo(columnID, anchor: .center) }
                    .onChange(of: columnID) { _, id in withAnimation { proxy.scrollTo(id, anchor: .center) } }
            }
        }
    }
}

/// One for the whole board, above the pager: it stays put when the column changes and
/// creates in whichever column is on show.
struct QuickAdd: View {
    @Environment(Store.self) private var store
    // A binding: onSubmit keeps the closure it was first given, and a plain value would be stale.
    @Binding var columnID: Int?
    @State private var title = ""
    @State private var labelID: Int?

    var body: some View {
        HStack(spacing: 8) {
            Menu {
                Picker("Etiqueta", selection: $labelID) {
                    Text("Según #etiqueta").tag(Int?.none)
                    ForEach(store.snapshot?.labels ?? []) { Text($0.name).tag(Optional($0.id)) }
                }
            } label: {
                Group {
                    if let label = store.snapshot?.labels.first(where: { $0.id == labelID }) {
                        Chip(label: label).padding(.horizontal, 10)
                    } else {
                        Image(systemName: "tag")
                    }
                }
                .frame(minWidth: 48, minHeight: 48)
                .contentShape(Capsule())
                .glass(in: Capsule())
            }
            TextField("Nueva tarea #etiqueta", text: $title)
                .submitLabel(.done)
                .onSubmit(add)
                .padding(.horizontal, 18)
                .frame(height: 48)
                .glass(in: Capsule())
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
    }

    private func add() {
        let text = title.trimmingCharacters(in: .whitespaces)
        guard !text.isEmpty, let columnID else { return }
        Task {
            var shown = false
            let saved = await store.add(text, column: columnID, label: labelID) {
                shown = true
                title = ""
            }
            if saved, !shown { title = "" }
            // It was on screen and the request failed: give the text back.
            if !saved, shown, title.isEmpty { title = text }
        }
    }
}

struct ColumnView: View {
    @Environment(Store.self) private var store
    @Environment(DragState.self) private var drag
    let column: BoardColumn
    /// Whether this is the column on show.
    let active: Bool
    /// Carried card that would land here if it were released now.
    let incoming: Card?
    let search: String
    @Binding var editing: Card?
    let onDrop: (Card) -> Void
    @Binding var doomed: Card?
    let onSubtask: (Card) -> Void

    /// Card slid aside to show one of its actions, and how far (right > 0 > left).
    @State private var pull: (id: Int, x: CGFloat)?
    @State private var pullStart: CGFloat?
    @State private var frames = Frames()

    /// Where the action stays open, and how far a pull has to go to run it on release.
    private static let openWidth: CGFloat = 96
    private static let commitWidth: CGFloat = 200

    /// Row positions on screen. A plain class: they change on every scroll and nothing renders from them.
    private final class Frames { var rows: [Int: CGRect] = [:] }

    private enum Item: Identifiable {
        case card(Card), slot(Card)
        var id: String {
            switch self {
            case .card(let card): "\(card.id)"
            case .slot: "slot"
            }
        }
    }

    /// The carried card, if it is being dragged over the column it comes from.
    private var reordering: Card? {
        guard active, search.isEmpty, let card = drag.card, card.columnId == column.id else { return nil }
        return card
    }

    private func peers(of card: Card) -> [Card] {
        column.tasks.filter { $0.parentTaskId == card.parentTaskId && $0.id != card.id }
    }

    /// The visible cards, with the drop preview inserted where the carried card would go.
    private var items: [Item] {
        var items = visible.map(Item.card)
        guard let card = reordering, let slot = drag.slot else { return items }
        let peers = peers(of: card)
        let origin = column.tasks.filter { $0.parentTaskId == card.parentTaskId }.firstIndex { $0.id == card.id }
        guard slot != origin, !peers.isEmpty else { return items }
        let index: Int?
        if slot < peers.count {
            index = visible.firstIndex { $0.id == peers[slot].id }
        } else {
            let last = peers[peers.count - 1]
            index = visible.lastIndex { $0.id == last.id || $0.parentTaskId == last.id }.map { $0 + 1 }
        }
        if let index { items.insert(.slot(card), at: index) }
        return items
    }

    private func updateSlot() {
        guard let card = reordering else { return }
        var slot: Int?
        for (index, peer) in peers(of: card).enumerated() {
            let block = column.tasks.filter { $0.id == peer.id || $0.parentTaskId == peer.id }
            let rects = block.compactMap { frames.rows[$0.id] }
            guard let first = rects.first else { continue }
            if drag.location.y < rects.reduce(first, { $0.union($1) }).midY {
                slot = index
                break
            }
            slot = index + 1
        }
        if let slot, slot != drag.slot {
            UISelectionFeedbackGenerator().selectionChanged()
            withAnimation(.snappy(duration: 0.2)) { drag.slot = slot }
        }
    }

    /// Matching cards, plus the parent of any matching subtask so it keeps its context.
    private var visible: [Card] {
        let query = search.trimmingCharacters(in: .whitespaces)
        guard !query.isEmpty else { return column.tasks }
        let hits = column.tasks.filter { card in
            [card.title, card.notes, card.primaryLabel?.name].contains { $0?.localizedStandardContains(query) == true }
        }
        let ids = Set(hits.map(\.id) + hits.compactMap(\.parentTaskId))
        return column.tasks.filter { ids.contains($0.id) }
    }

    var body: some View {
        ScrollViewReader { proxy in
            List {
                if let incoming {
                    preview(incoming)
                }
                ForEach(items) { item in
                    switch item {
                    case .card(let card): row(card)
                    case .slot(let card): preview(card)
                    }
                }
            }
            // Plain, with the cards drawn by hand: a grouped list clips rows to its own, much
            // rounder corners, and on iOS 27 loses a side margin on the first and last page.
            .listStyle(.plain)
            .environment(\.defaultMinListRowHeight, 0)
            .scrollContentBackground(.hidden)
            .onChange(of: incoming?.id) { _, id in
                if id != nil { withAnimation { proxy.scrollTo("incoming", anchor: .top) } }
            }
        }
        .background(Theme.paper)
        .overlay {
            if visible.isEmpty, incoming == nil {
                Group {
                    if search.trimmingCharacters(in: .whitespaces).isEmpty {
                        VStack(spacing: 6) {
                            Text("Nada por aquí")
                                .font(Font(Typeface.display(22, .title3)))
                                .foregroundStyle(Theme.ink)
                            Text("Lo que escribas abajo se crea aquí.")
                                .font(.subheadline)
                                .foregroundStyle(Theme.ink2)
                        }
                        .multilineTextAlignment(.center)
                        .padding(32)
                    } else {
                        ContentUnavailableView.search(text: search)
                    }
                }
                .allowsHitTesting(false)
            }
        }
        .scrollDisabled(drag.card != nil)
        .onChange(of: drag.location) { updateSlot() }
        .onChange(of: active) { _, active in
            pull = nil
            if !active, drag.card?.columnId == column.id { drag.slot = nil }
        }
        .onChange(of: drag.card?.id) { pull = nil }
        // Room for the floating quick-add, which belongs to the board.
        .safeAreaInset(edge: .bottom) { Color.clear.frame(height: 64) }
        .refreshable { await store.reload(userInitiated: true) }
    }

    /// How the carried card will look once dropped: the same card, washed out and dashed.
    /// In another column it lands as a root task; in its own it keeps its place in the tree.
    private func preview(_ card: Card) -> some View {
        var landed = card
        if card.columnId != column.id { landed.parentTaskId = nil }
        return CardFace(card: landed, columnDone: column.done)
            .cardChrome(landed, dashed: true)
            .opacity(0.55)
            .allowsHitTesting(false)
            .listRowInsets(EdgeInsets(top: landed.parentTaskId == nil ? 10 : 3,
                                      leading: landed.parentTaskId == nil ? 16 : 40, bottom: 0, trailing: 16))
            .listRowSeparator(.hidden)
            .listRowBackground(Color.clear)
            .id("incoming")
    }

    /// The root task right above `card`, if `card` can become its subtask.
    private func nestTarget(_ card: Card) -> Card? {
        guard card.parentTaskId == nil, let label = card.primaryLabel,
              !column.tasks.contains(where: { $0.parentTaskId == card.id }) else { return nil }
        let roots = column.tasks.filter { $0.parentTaskId == nil }
        guard let index = roots.firstIndex(where: { $0.id == card.id }), index > 0,
              roots[index - 1].primaryLabel?.id == label.id else { return nil }
        return roots[index - 1]
    }

    private func row(_ card: Card) -> some View {
        CardFace(card: card, columnDone: column.done,
                 onToggle: { Task { await store.toggle(card) } },
                 onTap: { if pull != nil { withAnimation(.snappy) { pull = nil } } else { editing = card } })
        .cardChrome(card)
        .offset(x: pullDistance(card))
        // On the card itself: iOS anchors the dialog to the view that presents it.
        .confirmationDialog("¿Eliminar la tarea?",
                            isPresented: Binding(get: { doomed?.id == card.id }, set: { if !$0 { doomed = nil } }),
                            titleVisibility: .visible) {
            Button("Eliminar", role: .destructive) { Task { await store.delete(card) } }
        } message: { Text(card.title) }
        .background { actionBlock(card) }
        .gesture(SwipePan(right: card.parentTaskId == nil || pullDistance(card) != 0) { state, x in
            swipe(card, state, x)
        })
        .onGeometryChange(for: CGRect.self, of: { $0.frame(in: .global) }) { frames.rows[card.id] = $0 }
        .onDisappear { frames.rows[card.id] = nil }
        // Subtasks hug the task above them.
        .listRowInsets(EdgeInsets(top: card.parentTaskId == nil ? 10 : 3,
                                  leading: card.parentTaskId == nil ? 16 : 40, bottom: 0, trailing: 16))
        .listRowSeparator(.hidden)
        .listRowBackground(Color.clear)
        .opacity(drag.card?.id == card.id ? 0.3 : 1)
        .scaleEffect(drag.held?.id == card.id ? 1.03 : 1)
        .animation(.snappy(duration: 0.2), value: drag.held?.id)
        .gesture(LongPress { state, point in press(card, state, point) })
    }

    private func pullDistance(_ card: Card) -> CGFloat {
        pull?.id == card.id ? pull?.x ?? 0 : 0
    }

    /// The action under the card: it fills whatever the card has uncovered.
    @ViewBuilder private func actionBlock(_ card: Card) -> some View {
        let x = pullDistance(card)
        if x != 0 {
            let nest = x > 0 && nestTarget(card) != nil
            let (title, icon, color): (String, String, Color) = x < 0 ? ("Eliminar", "trash", Theme.deleteFill)
                : nest ? ("Hacer subtarea", "arrow.turn.down.right", Theme.nestFill) : ("Nueva subtarea", "plus", Theme.addFill)
            Button {
                run(card, x)
            } label: {
                VStack(spacing: 4) {
                    Image(systemName: icon).font(.body.weight(.semibold))
                    if card.parentTaskId == nil {
                        Text(title).font(.caption2).multilineTextAlignment(.center)
                    }
                }
                .foregroundStyle(.white)
                .frame(width: max(abs(x) - 6, 0))
                .frame(maxHeight: .infinity)
                .background(color, in: RoundedRectangle(cornerRadius: CardFace.corner))
                .clipped()
            }
            .buttonStyle(.plain)
            .accessibilityLabel(title)
            .frame(maxWidth: .infinity, alignment: x > 0 ? .leading : .trailing)
        }
    }

    private func run(_ card: Card, _ x: CGFloat) {
        withAnimation(.snappy) { pull = nil }
        if x < 0 {
            doomed = card
        } else if let parent = nestTarget(card) {
            Task { await store.nest(card, under: parent) }
        } else if card.parentTaskId == nil {
            onSubtask(card)
        }
    }

    private func swipe(_ card: Card, _ state: UIGestureRecognizer.State, _ translation: CGFloat) {
        switch state {
        case .began, .changed:
            let start = pullStart ?? pullDistance(card)
            pullStart = start
            let x = min(max(start + translation, -260), card.parentTaskId == nil ? 260 : 0)
            if abs(x) >= Self.commitWidth, abs(pullDistance(card)) < Self.commitWidth {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
            pull = (card.id, x)
        case .ended, .cancelled, .failed:
            pullStart = nil
            let x = pullDistance(card)
            if state == .ended, abs(x) >= Self.commitWidth {
                run(card, x)
            } else {
                withAnimation(.snappy) {
                    pull = abs(x) > Self.openWidth / 2 ? (card.id, x > 0 ? Self.openWidth : -Self.openWidth) : nil
                }
            }
        default:
            break
        }
    }

    /// Holding lifts the card. Released in place it opens the menu; moved, it is carried instead.
    private func press(_ card: Card, _ state: UIGestureRecognizer.State, _ point: CGPoint) {
        switch state {
        case .began:
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            drag.origin = point
            drag.frame = frames.rows[card.id] ?? .zero
            drag.columnDone = column.done
            drag.held = card
        case .changed:
            let moved = hypot(point.x - drag.origin.x, point.y - drag.origin.y) > 12
            if drag.card == nil, moved {
                drag.held = nil
                drag.slot = nil
                drag.card = card
            }
            if drag.card != nil { drag.location = point }
        case .ended:
            if let carried = drag.card {
                onDrop(carried)
            } else if drag.held != nil {
                drag.menu = card
            }
            drag.card = nil
            drag.held = nil
        case .cancelled, .failed:
            drag.card = nil
            drag.held = nil
        default:
            break
        }
    }
}

/// What a task looks like. The row, the copy under the finger and the drop preview all draw this.
struct CardFace: View {
    static let corner: CGFloat = 10

    let card: Card
    let columnDone: Bool
    var onToggle: () -> Void = {}
    var onTap: () -> Void = {}

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            if card.parentTaskId != nil {
                Button(action: onToggle) {
                    Image(systemName: card.completed ? "checkmark.circle.fill" : "circle")
                        .font(.title3)
                        .foregroundStyle(card.completed ? Theme.success : Theme.check)
                        // 44pt to touch without making the row taller.
                        .padding(11)
                        .contentShape(Rectangle())
                        .padding(-11)
                }
                .buttonStyle(.borderless)
                .accessibilityLabel(card.completed ? "Marcar pendiente" : "Marcar hecha")
            }
            VStack(alignment: .leading, spacing: 6) {
                Text(card.title)
                    .strikethrough(card.completed)
                    .foregroundStyle(card.completed ? Theme.ink2 : Theme.ink)
                let label = card.parentTaskId == nil ? card.primaryLabel : nil
                if label != nil || card.dueDate != nil {
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        if let label {
                            Text(label.name).font(.footnote).foregroundStyle(Theme.ink2)
                        }
                        if let due = card.dueDate {
                            DueDate(value: due, done: card.completed || columnDone)
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
            // Not a Button: a Button wins over the long press.
            .onTapGesture(perform: onTap)
            .accessibilityAddTraits(.isButton)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, card.parentTaskId == nil ? 12 : 10)
    }
}

extension View {
    func cardChrome(_ card: Card, dashed: Bool = false) -> some View {
        let shape = RoundedRectangle(cornerRadius: CardFace.corner)
        return background(card.parentTaskId == nil ? Theme.surface : Theme.surfaceSub)
            .overlay(alignment: .leading) {
                (card.primaryLabel.map { Theme.stripe($0.color) } ?? .clear).frame(width: 3)
            }
            .clipShape(shape)
            .overlay {
                if dashed {
                    shape.strokeBorder(Theme.select, style: StrokeStyle(lineWidth: 1.5, dash: [6, 4]))
                } else {
                    shape.strokeBorder(Theme.line)
                }
            }
    }

    /// Liquid Glass where it exists (iOS 26), a translucent material before that.
    @ViewBuilder func glass(in shape: some Shape) -> some View {
        if #available(iOS 26, *) {
            glassEffect(.regular.interactive(), in: shape)
        } else {
            background(.regularMaterial, in: shape)
        }
    }
}

enum SettingsSheet: String, Identifiable {
    case columns, labels, profile
    var id: String { rawValue }
}

struct Chip: View {
    let label: Tag

    var body: some View {
        HStack(spacing: 6) {
            Circle()
                .fill(Theme.stripe(label.color))
                .frame(width: 9, height: 9)
                .accessibilityHidden(true)
            Text(label.name)
        }
        .font(.subheadline)
        .foregroundStyle(Theme.ink)
    }
}
