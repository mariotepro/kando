import Foundation
import Observation

@MainActor @Observable
final class Store {
    private(set) var api: API?
    private(set) var boards: [Board] = []
    private(set) var snapshot: Snapshot? {
        didSet { if let snapshot { cache[snapshot.board.id] = snapshot } }
    }
    /// Last known state of each board, so switching to one shows it at once while it refreshes.
    @ObservationIgnored private var cache: [Int: Snapshot] = [:]
    var boardID: Int? {
        didSet {
            UserDefaults.standard.set(boardID, forKey: "boardID")
            if boardID != oldValue { snapshot = boardID.flatMap(cached) }
        }
    }
    var error: String?
    /// Bumped by every optimistic change, so a reload that started earlier cannot undo it on screen.
    private var generation = 0
    private var pending = 0

    init() {
        let defaults = UserDefaults.standard
        boardID = defaults.object(forKey: "boardID") as? Int
        if let server = defaults.string(forKey: "server"), let url = URL(string: server),
           let user = defaults.string(forKey: "user"), let password = Keychain.load() {
            api = API(base: url, user: user, password: password)
            snapshot = boardID.flatMap(cached)
        }
    }

    private static let cacheFolder = URL.cachesDirectory.appending(path: "boards")

    private static func cacheFile(_ id: Int) -> URL { cacheFolder.appending(path: "\(id).json") }

    private func cached(_ id: Int) -> Snapshot? {
        if let hit = cache[id] { return hit }
        guard let data = try? Data(contentsOf: Self.cacheFile(id)) else { return nil }
        return try? JSONDecoder().decode(Snapshot.self, from: data)
    }

    private func clearCache() {
        cache = [:]
        try? FileManager.default.removeItem(at: Self.cacheFolder)
    }

    private func fetchBoard(_ id: Int, _ api: API) async throws -> Snapshot {
        let data = try await api.send("GET", "api/boards/\(id)")
        let board = try JSONDecoder().decode(Snapshot.self, from: data)
        // A logout while the request was in flight must not leave the board on disk.
        if self.api != nil {
            try? FileManager.default.createDirectory(at: Self.cacheFolder, withIntermediateDirectories: true)
            try? data.write(to: Self.cacheFile(id), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        }
        return board
    }

    func login(server: String, user: String, password: String) async {
        var address = server.trimmingCharacters(in: .whitespaces)
        if !address.contains("://") { address = "https://" + address }
        guard let url = URL(string: address), url.host() != nil else {
            error = "La dirección del servidor no es válida"
            return
        }
        let candidate = API(base: url, user: user, password: password)
        do {
            boards = try await candidate.get("api/boards")
            UserDefaults.standard.set(address, forKey: "server")
            UserDefaults.standard.set(user, forKey: "user")
            Keychain.save(password)
            clearCache()
            api = candidate
        } catch {
            self.error = error.localizedDescription
        }
    }

    func logout() {
        Keychain.save(nil)
        api = nil
        boards = []
        snapshot = nil
        clearCache()
    }

    /// `quiet` is for the background poll: it never alerts. Other automatic refreshes (opening the app,
    /// coming back to it, switching board) keep quiet about network failures while there is a board
    /// to show, since the poll will retry. A refresh the user asked for always says what happened.
    /// Values are only assigned when they changed, so an unchanged board never re-renders.
    func reload(quiet: Bool = false, userInitiated: Bool = false) async {
        guard let api, pending == 0 else { return }
        let started = generation
        let id = boardID
        do {
            // Both at once: the board on screen should not wait for the list.
            async let list: [Board] = api.get("api/boards")
            if let id {
                do {
                    let board = try await fetchBoard(id, api)
                    if id == boardID, board != snapshot, started == generation, pending == 0 { snapshot = board }
                } catch let failure as APIError where failure.status != 401 {
                    // If the board was deleted elsewhere, the list below picks another one.
                    if try await list.contains(where: { $0.id == id }) { throw failure }
                }
            }
            let fresh = try await list
            if fresh != boards { boards = fresh }
            if !fresh.contains(where: { $0.id == boardID }) { boardID = fresh.first?.id }
            // Boards never opened on this phone, so their first visit is instant too.
            for board in fresh where board.id != boardID && cached(board.id) == nil {
                if let other = try? await fetchBoard(board.id, api) { cache[board.id] = other }
            }
        } catch is CancellationError {
        } catch let error as URLError where error.code == .cancelled {
        } catch {
            let willRetry = error is URLError && snapshot != nil
            if userInitiated || (!quiet && !willRetry) { self.error = error.localizedDescription }
        }
    }

    /// Creates a board and switches to it. The server gives it the default columns.
    func createBoard(_ name: String) async {
        let name = name.trimmingCharacters(in: .whitespaces)
        guard !name.isEmpty else { return }
        await perform { api in
            let data = try await api.send("POST", "api/boards", ["name": name])
            boardID = try JSONDecoder().decode(Board.self, from: data).id
        }
    }

    func moveTask(id: Int, to column: Int) async {
        guard let card = snapshot?.columns.flatMap(\.tasks).first(where: { $0.id == id }),
              card.columnId != column else { return }
        await move(card, to: column)
    }

    /// Runs a change and then reloads, so the screen always mirrors the server.
    @discardableResult
    func perform(_ change: (API) async throws -> Void) async -> Bool {
        guard let api else { return false }
        var succeeded = true
        do {
            try await change(api)
        } catch {
            self.error = error.localizedDescription
            succeeded = false
        }
        await reload()
        return succeeded
    }

    /// Shows a card that is still being created. It has a throwaway negative id until the
    /// reload after the request brings the real one, or removes it if the request failed.
    private func showPending(_ rawTitle: String, column: Int, parent: Card? = nil, label: Tag?) {
        let title = rawTitle.replacing(#/#[\w\-]+/#, with: "").trimmingCharacters(in: .whitespaces)
        guard !title.isEmpty, var next = snapshot,
              let index = next.columns.firstIndex(where: { $0.id == column }) else { return }
        let card = Card(id: -(generation + 1), title: title, columnId: column, parentTaskId: parent?.id,
                        completed: false, primaryLabel: label)
        let tasks = next.columns[index].tasks
        var position = 0
        if let parent, let last = tasks.lastIndex(where: { $0.id == parent.id || $0.parentTaskId == parent.id }) {
            position = last + 1
        }
        next.columns[index].tasks.insert(card, at: position)
        snapshot = next
    }

    /// `onShown` runs if the card can be drawn right away. Without a label nothing is drawn or
    /// sent; with a #tag we don't know, only the server can tell (it matches typos), so it waits.
    func add(_ title: String, column: Int, label selected: Int?, onShown: () -> Void) async -> Bool {
        var label = selected
        let labels = snapshot?.labels ?? []
        let tags = title.matches(of: #/#([\w\-]+)/#).map { String($0.1) }
        var shown = labels.first { $0.id == label }
            ?? tags.lazy.compactMap { tag in labels.first { $0.name.caseInsensitiveCompare(tag) == .orderedSame } }.first
        if label == nil, tags.isEmpty {
            let mentioned = labels.filter { Self.mentions(title, $0.name) }
            guard mentioned.count == 1 else {
                error = mentioned.isEmpty
                    ? "Elige una etiqueta o escribe #etiqueta en la tarea"
                    : "La tarea menciona varias etiquetas (\(mentioned.map(\.name).joined(separator: ", "))). Elige cuál."
                return false
            }
            label = mentioned[0].id
            shown = mentioned[0]
        }
        if label != nil || shown != nil {
            showPending(title, column: column, label: shown)
            onShown()
        }
        generation += 1
        pending += 1
        return await perform { api in
            defer { pending -= 1 }
            var body: [String: Any] = ["title": title, "columnId": column]
            body["labelId"] = label
            try await api.send("POST", "api/tasks/quick", body)
        }
    }

    /// Whether `name` appears in `text` as whole words, ignoring case, accents and punctuation.
    static func mentions(_ text: String, _ name: String) -> Bool {
        func words(_ value: String) -> String {
            let folded = value.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
            return " " + folded.split { !$0.isLetter && !$0.isNumber }.joined(separator: " ") + " "
        }
        let needle = words(name)
        return needle != "  " && words(text).contains(needle)
    }

    func addSubtask(_ title: String, to parent: Card) async {
        showPending(title, column: parent.columnId, parent: parent, label: parent.primaryLabel)
        generation += 1
        pending += 1
        await perform { api in
            defer { pending -= 1 }
            var body: [String: Any] = ["title": title, "columnId": parent.columnId]
            body["labelId"] = parent.primaryLabel?.id
            let data = try await api.send("POST", "api/tasks/quick", body)
            var child = try JSONDecoder().decode(Card.self, from: data)
            child.parentTaskId = parent.id
            try await api.put(child, label: parent.primaryLabel?.id)
        }
    }

    func save(_ card: Card, label: Int?) async -> Bool {
        await perform { try await $0.put(card, label: label) }
    }

    /// Shows the card in its new column at once and tells the server afterwards.
    /// `perform` reloads at the end, which also puts it back if the request failed.
    func move(_ card: Card, to column: Int) async {
        if var next = snapshot, let target = next.columns.firstIndex(where: { $0.id == column }) {
            let family = next.columns.flatMap(\.tasks).filter { $0.id == card.id || $0.parentTaskId == card.id }
            let ids = Set(family.map(\.id))
            for index in next.columns.indices { next.columns[index].tasks.removeAll { ids.contains($0.id) } }
            next.columns[target].tasks.insert(contentsOf: family.map {
                var moved = $0
                moved.columnId = column
                if moved.id == card.id { moved.parentTaskId = nil }
                return moved
            }, at: 0)
            snapshot = next
        }
        generation += 1
        pending += 1
        await perform {
            defer { pending -= 1 }

            try await $0.send("POST", "api/tasks/\(card.id)/move", ["targetColumnId": column, "newPosition": 0])
        }
    }

    /// Files `card` as the last subtask of `parent`.
    func nest(_ card: Card, under parent: Card) async {
        let siblings = snapshot?.columns.flatMap(\.tasks).filter { $0.parentTaskId == parent.id }.count ?? 0
        await perform {
            try await $0.send("POST", "api/tasks/\(card.id)/move",
                              ["targetColumnId": parent.columnId, "newPosition": siblings, "parentTaskId": parent.id])
        }
    }

    /// Puts `card` at `slot` among its siblings (root tasks, or subtasks of the same parent), at once
    /// on screen and afterwards on the server.
    func reorder(_ card: Card, to slot: Int) async {
        guard var next = snapshot, let index = next.columns.firstIndex(where: { $0.id == card.columnId }) else { return }
        let tasks = next.columns[index].tasks
        let peers = tasks.filter { $0.parentTaskId == card.parentTaskId && $0.id != card.id }
        let block = tasks.filter { $0.id == card.id || $0.parentTaskId == card.id }
        var rest = tasks.filter { task in !block.contains { $0.id == task.id } }
        var position = rest.count
        if slot < peers.count {
            position = rest.firstIndex { $0.id == peers[slot].id } ?? rest.count
        } else if let last = peers.last, card.parentTaskId != nil {
            position = (rest.firstIndex { $0.id == last.id } ?? rest.count - 1) + 1
        }
        rest.insert(contentsOf: block, at: position)
        guard rest != tasks else { return }
        next.columns[index].tasks = rest
        snapshot = next
        generation += 1
        pending += 1
        await perform { api in
            defer { pending -= 1 }
            if let parent = card.parentTaskId {
                // The server always appends a subtask to its parent, so the ones that go
                // after it are re-appended behind it, in order.
                for task in [card] + peers.dropFirst(slot) {
                    try await api.send("POST", "api/tasks/\(task.id)/move",
                                       ["targetColumnId": task.columnId, "newPosition": 0, "parentTaskId": parent])
                }
            } else {
                try await api.send("POST", "api/tasks/\(card.id)/move",
                                   ["targetColumnId": card.columnId, "newPosition": position])
            }
        }
    }

    func saveProfile(_ fields: [String: Any], username: String, newPassword: String?) async -> Bool {
        guard let current = api else { return false }
        do {
            // Two requests: the server renames before it checks the password, so a wrong
            // current password must not leave us holding a stale username.
            try await current.send("PUT", "api/profile", fields.merging(["username": username]) { $1 })
            var updated = API(base: current.base, user: username, password: current.password)
            api = updated
            UserDefaults.standard.set(username, forKey: "user")
            if let newPassword {
                var body = fields.merging(["username": username]) { $1 }
                body["currentPassword"] = current.password
                body["newPassword"] = newPassword
                try await updated.send("PUT", "api/profile", body)
                updated = API(base: current.base, user: username, password: newPassword)
                Keychain.save(newPassword)
                api = updated
            }
            return true
        } catch {
            self.error = error.localizedDescription
            return false
        }
    }

    func toggle(_ card: Card) async {
        if var next = snapshot {
            for c in next.columns.indices {
                if let t = next.columns[c].tasks.firstIndex(where: { $0.id == card.id }) {
                    next.columns[c].tasks[t].completed = !card.completed
                }
            }
            snapshot = next
        }
        generation += 1
        pending += 1
        await perform {
            defer { pending -= 1 }
            try await $0.send("PUT", "api/tasks/\(card.id)/completion", ["completed": !card.completed])
        }
    }

    func delete(_ card: Card) async {
        if var next = snapshot {
            for index in next.columns.indices {
                next.columns[index].tasks.removeAll { $0.id == card.id }
                // Like the server: subtasks of a deleted task stay, as root tasks.
                for t in next.columns[index].tasks.indices where next.columns[index].tasks[t].parentTaskId == card.id {
                    next.columns[index].tasks[t].parentTaskId = nil
                }
            }
            snapshot = next
        }
        generation += 1
        pending += 1
        await perform {
            defer { pending -= 1 }
            try await $0.send("DELETE", "api/tasks/\(card.id)")
        }
    }
}

private extension API {
    /// The endpoint replaces the whole task, so every field travels.
    func put(_ card: Card, label: Int?) async throws {
        var body: [String: Any] = ["title": card.title, "columnId": card.columnId]
        body["notes"] = card.notes
        body["dueDate"] = card.dueDate
        body["labelId"] = label
        body["parentTaskId"] = card.parentTaskId
        try await send("PUT", "api/tasks/\(card.id)", body)
    }
}
