import Foundation
import Observation

@MainActor @Observable
final class Store {
    private(set) var api: API?
    private(set) var boards: [Board] = []
    private(set) var snapshot: Snapshot?
    var boardID: Int? { didSet { UserDefaults.standard.set(boardID, forKey: "boardID") } }
    var error: String?

    init() {
        let defaults = UserDefaults.standard
        boardID = defaults.object(forKey: "boardID") as? Int
        if let server = defaults.string(forKey: "server"), let url = URL(string: server),
           let user = defaults.string(forKey: "user"), let password = Keychain.load() {
            api = API(base: url, user: user, password: password)
        }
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
    }

    /// `quiet` is for the background refresh: a failed poll must not pop an alert every few seconds.
    /// Values are only assigned when they changed, so an unchanged board never re-renders.
    func reload(quiet: Bool = false) async {
        guard let api else { return }
        do {
            let fresh: [Board] = try await api.get("api/boards")
            if fresh != boards { boards = fresh }
            if !fresh.contains(where: { $0.id == boardID }) { boardID = fresh.first?.id }
            if let boardID {
                let board: Snapshot = try await api.get("api/boards/\(boardID)")
                if board != snapshot { snapshot = board }
            }
        } catch is CancellationError {
        } catch let error as URLError where error.code == .cancelled {
        } catch {
            if !quiet { self.error = error.localizedDescription }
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

    func add(_ title: String, column: Int, label: Int?) async -> Bool {
        await perform { api in
            var body: [String: Any] = ["title": title, "columnId": column]
            body["labelId"] = label
            try await api.send("POST", "api/tasks/quick", body)
        }
    }

    func addSubtask(_ title: String, to parent: Card) async {
        await perform { api in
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

    func move(_ card: Card, to column: Int) async {
        await perform {
            try await $0.send("POST", "api/tasks/\(card.id)/move", ["targetColumnId": column, "newPosition": 0])
        }
    }

    func toggle(_ card: Card) async {
        await perform {
            try await $0.send("PUT", "api/tasks/\(card.id)/completion", ["completed": !card.completed])
        }
    }

    func delete(_ card: Card) async {
        await perform { try await $0.send("DELETE", "api/tasks/\(card.id)") }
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
