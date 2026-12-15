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

    func reload() async {
        guard let api else { return }
        do {
            boards = try await api.get("api/boards")
            if !boards.contains(where: { $0.id == boardID }) { boardID = boards.first?.id }
            if let boardID { snapshot = try await api.get("api/boards/\(boardID)") }
        } catch is CancellationError {
        } catch let error as URLError where error.code == .cancelled {
        } catch {
            self.error = error.localizedDescription
        }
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
