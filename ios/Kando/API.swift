import Foundation
import Security

struct Board: Decodable, Equatable, Identifiable, Hashable {
    let id: Int
    let name: String
}

struct Tag: Decodable, Equatable, Identifiable, Hashable {
    let id: Int
    let name: String
    let color: String
}

struct Card: Decodable, Equatable, Identifiable {
    let id: Int
    var title: String
    var notes: String?
    var dueDate: String?
    var columnId: Int
    var parentTaskId: Int?
    var completed: Bool
    var primaryLabel: Tag?
}

struct BoardColumn: Decodable, Equatable, Identifiable {
    let id: Int
    let name: String
    let done: Bool
    var tasks: [Card]
}

struct Snapshot: Decodable, Equatable {
    let board: Board
    var columns: [BoardColumn]
    let labels: [Tag]
}

struct APIError: LocalizedError {
    let status: Int
    let message: String
    var errorDescription: String? { message }
}

struct API {
    let base: URL
    let user: String
    let password: String

    // No cookies: every call must stand on its Basic credentials, or a stale
    // session would hide a changed password.
    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieAcceptPolicy = .never
        config.timeoutIntervalForRequest = 15
        return URLSession(configuration: config)
    }()

    @discardableResult
    func send(_ method: String, _ path: String, _ body: [String: Any]? = nil) async throws -> Data {
        var request = URLRequest(url: base.appending(path: path))
        request.httpMethod = method
        let token = Data("\(user):\(password)".utf8).base64EncodedString()
        request.setValue("Basic \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await Self.session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let message = (try? JSONDecoder().decode([String: String].self, from: data))?["message"]
            throw APIError(status: status,
                           message: status == 401 ? "Usuario o contraseña incorrectos" : message ?? "Error del servidor (\(status))")
        }
        return data
    }

    func get<T: Decodable>(_ path: String) async throws -> T {
        try JSONDecoder().decode(T.self, from: try await send("GET", path))
    }
}

enum Keychain {
    private static let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "kando",
    ]

    static func save(_ password: String?) {
        SecItemDelete(query as CFDictionary)
        guard let password else { return }
        var item = query
        item[kSecValueData as String] = Data(password.utf8)
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }

    static func load() -> String? {
        var search = query
        search[kSecReturnData as String] = true
        var result: AnyObject?
        guard SecItemCopyMatching(search as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
}
