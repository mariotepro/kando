import SwiftUI

struct ColumnsSettings: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var creating = false
    @State private var renaming: BoardColumn?
    @State private var doomed: BoardColumn?

    var body: some View {
        NavigationStack {
            List {
                ForEach(store.snapshot?.columns ?? []) { column in
                    Button {
                        name = column.name
                        renaming = column
                    } label: {
                        LabeledContent(column.name, value: "\(column.tasks.count)")
                    }
                    .foregroundStyle(.primary)
                    .swipeActions(allowsFullSwipe: false) {
                        Button("Eliminar", systemImage: "trash") { doomed = column }.tint(.red)
                    }
                }
                .onMove { from, to in
                    var ids = (store.snapshot?.columns ?? []).map(\.id)
                    ids.move(fromOffsets: from, toOffset: to)
                    Task { await store.perform { try await $0.reorderColumns(ids) } }
                }
                .listRowBackground(Theme.surface)
                Button("Nueva columna", systemImage: "plus") { name = ""; creating = true }
                    .listRowBackground(Theme.surface)
            }
            .paperBackground()
            .navigationTitle("Columnas")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { EditButton() }
                ToolbarItem(placement: .confirmationAction) { Button("Listo") { dismiss() } }
            }
            .alert("Nueva columna", isPresented: $creating) {
                TextField("Nombre", text: $name)
                Button("Crear") {
                    let name = name
                    guard let board = store.boardID, !name.trimmingCharacters(in: .whitespaces).isEmpty else { return }
                    Task { await store.perform { try await $0.send("POST", "api/columns", ["name": name, "boardId": board]) } }
                }
                Button("Cancelar", role: .cancel) {}
            }
            .alert("Renombrar columna", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } }),
                   presenting: renaming) { column in
                TextField("Nombre", text: $name)
                Button("Guardar") {
                    let name = name
                    guard !name.trimmingCharacters(in: .whitespaces).isEmpty else { return }
                    Task { await store.perform { try await $0.send("PUT", "api/columns/\(column.id)", ["name": name]) } }
                }
                Button("Cancelar", role: .cancel) {}
            }
            .alert("¿Eliminar «\(doomed?.name ?? "")»?", isPresented: Binding(get: { doomed != nil }, set: { if !$0 { doomed = nil } }),
                   presenting: doomed) { column in
                Button("Eliminar", role: .destructive) {
                    Task { await store.perform { try await $0.send("DELETE", "api/columns/\(column.id)") } }
                }
                Button("Cancelar", role: .cancel) {}
            } message: { column in
                Text(column.tasks.isEmpty ? "La columna está vacía."
                     : "Se borrarán también sus tareas (\(column.tasks.count)). No se puede deshacer.")
            }
        }
    }
}

struct LabelsSettings: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var doomed: Tag?

    var body: some View {
        NavigationStack {
            List {
                ForEach(store.snapshot?.labels ?? []) { label in
                    NavigationLink {
                        LabelEditor(label: label)
                    } label: {
                        Chip(label: label)
                    }
                    .listRowBackground(Theme.surface)
                    .swipeActions(allowsFullSwipe: false) {
                        Button("Eliminar", systemImage: "trash") { doomed = label }.tint(.red)
                    }
                }
                NavigationLink {
                    LabelEditor(label: nil)
                } label: {
                    Label("Nueva etiqueta", systemImage: "plus")
                }
                .listRowBackground(Theme.surface)
            }
            .paperBackground()
            .navigationTitle("Etiquetas")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Listo") { dismiss() } }
            }
            .alert("¿Eliminar «\(doomed?.name ?? "")»?", isPresented: Binding(get: { doomed != nil }, set: { if !$0 { doomed = nil } }),
                   presenting: doomed) { label in
                Button("Eliminar", role: .destructive) {
                    Task { await store.perform { try await $0.send("DELETE", "api/labels/\(label.id)") } }
                }
                Button("Cancelar", role: .cancel) {}
            } message: { _ in
                Text("Las tareas no se borran, solo pierden la etiqueta.")
            }
        }
    }
}

struct LabelEditor: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    let label: Tag?
    @State private var name = ""
    @State private var color = "#cba6f7"

    private static let palette = ["#f38ba8", "#fab387", "#f9e2af", "#a6e3a1", "#94e2d5",
                                  "#89dceb", "#89b4fa", "#b4befe", "#cba6f7", "#f5c2e7"]

    var body: some View {
        Form {
            TextField("Nombre", text: $name).listRowBackground(Theme.surface)
            Section("Color") {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 5), spacing: 16) {
                    ForEach(Self.palette, id: \.self) { hex in
                        Button {
                            color = hex
                        } label: {
                            Circle()
                                .fill(Color(hex: hex))
                                .frame(width: 36, height: 36)
                                .overlay {
                                    if hex == color.lowercased() { Image(systemName: "checkmark").foregroundStyle(.black) }
                                }
                                .frame(width: 44, height: 44)
                                .contentShape(Circle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Color \((Self.palette.firstIndex(of: hex) ?? 0) + 1) de \(Self.palette.count)")
                        .accessibilityAddTraits(hex == color.lowercased() ? .isSelected : [])
                    }
                }
                .padding(.vertical, 6)
            }
            .listRowBackground(Theme.surface)
        }
        .paperBackground()
        .navigationTitle(label == nil ? "Nueva etiqueta" : "Editar etiqueta")
        .toolbar {
            Button("Guardar") {
                Task {
                    let saved = await store.perform { api in
                        if let label {
                            try await api.send("PUT", "api/labels/\(label.id)", ["name": name, "color": color])
                        } else if let board = store.boardID {
                            try await api.send("POST", "api/labels", ["name": name, "color": color, "boardId": board])
                        }
                    }
                    if saved { dismiss() }
                }
            }
            .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
        }
        .onAppear {
            if let label { name = label.name; color = label.color }
        }
    }
}

struct ProfileSettings: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss

    private struct Profile: Decodable {
        let username: String
        let displayName: String?
        let email: String?
    }

    @State private var loaded = false
    @State private var username = ""
    @State private var displayName = ""
    @State private var email = ""
    @State private var password = ""
    @State private var repeated = ""

    var body: some View {
        NavigationStack {
            Form {
                Section("Perfil") {
                    TextField("Nombre", text: $displayName)
                    TextField("Correo", text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                    TextField("Usuario", text: $username).textInputAutocapitalization(.never).autocorrectionDisabled()
                }
                .listRowBackground(Theme.surface)
                Section {
                    SecureField("Nueva contraseña", text: $password).textContentType(.newPassword)
                    SecureField("Repítela", text: $repeated).textContentType(.newPassword)
                } header: {
                    Text("Cambiar contraseña")
                } footer: {
                    Text(password == repeated ? "Déjala en blanco para no cambiarla." : "Las contraseñas no coinciden.")
                }
                .listRowBackground(Theme.surface)
            }
            .paperBackground()
            .disabled(!loaded)
            .navigationTitle("Editar perfil")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Guardar") {
                        Task {
                            let saved = await store.saveProfile(["displayName": displayName, "email": email],
                                                                username: username.trimmingCharacters(in: .whitespaces),
                                                                newPassword: password.isEmpty ? nil : password)
                            if saved { dismiss() }
                        }
                    }
                    .disabled(!loaded || password != repeated || username.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
            .task {
                do {
                    guard let api = store.api else { return }
                    let profile: Profile = try await api.get("api/profile")
                    username = profile.username
                    displayName = profile.displayName ?? ""
                    email = profile.email ?? ""
                    loaded = true
                } catch {
                    store.error = error.localizedDescription
                }
            }
        }
    }
}

extension API {
    /// This endpoint takes a bare JSON array, which `send` does not build.
    func reorderColumns(_ ids: [Int]) async throws {
        var request = URLRequest(url: base.appending(path: "api/columns/reorder"))
        request.httpMethod = "POST"
        let token = Data("\(user):\(password)".utf8).base64EncodedString()
        request.setValue("Basic \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(ids)
        let (_, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            throw APIError(status: status, message: "No se pudo reordenar (\(status))")
        }
    }
}
