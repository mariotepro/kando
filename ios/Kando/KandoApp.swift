import SwiftUI

@main
struct KandoApp: App {
    @State private var store = Store()

    init() {
        let bar = UINavigationBar.appearance()
        bar.titleTextAttributes = [.font: Typeface.display(20, .headline)]
        bar.largeTitleTextAttributes = [.font: Typeface.display(36, .largeTitle, medium: false)]
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if store.api == nil { LoginView() } else { BoardScreen() }
            }
            .environment(store)
            .tint(Theme.tint)
            .alert("Kando", isPresented: Binding(get: { store.error != nil }, set: { if !$0 { store.error = nil } })) {
                Button("Aceptar", role: .cancel) {}
            } message: {
                Text(store.error ?? "")
            }
        }
    }
}

struct LoginView: View {
    @Environment(Store.self) private var store
    @AppStorage("server") private var savedServer = ""
    @AppStorage("user") private var savedUser = ""
    @State private var server = ""
    @State private var user = ""
    @State private var password = ""
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(spacing: 12) {
                        Text("◈").font(.largeTitle).accessibilityHidden(true)
                        Text("kando").font(Font(Typeface.display(48, .largeTitle)))
                    }
                    .foregroundStyle(Theme.ink)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 24)
                    .listRowBackground(Color.clear)
                    .accessibilityElement(children: .combine)
                    .accessibilityAddTraits(.isHeader)
                }
                Section("Servidor") {
                    TextField("kando.midominio.com", text: $server)
                        .keyboardType(.URL)
                        .textContentType(.URL)
                }
                .listRowBackground(Theme.surface)
                Section("Cuenta") {
                    TextField("Usuario", text: $user).textContentType(.username)
                    SecureField("Contraseña", text: $password).textContentType(.password)
                }
                .listRowBackground(Theme.surface)
                Button {
                    busy = true
                    Task {
                        await store.login(server: server, user: user, password: password)
                        busy = false
                    }
                } label: {
                    Text("Entrar").fontWeight(.medium).frame(maxWidth: .infinity, minHeight: 34)
                }
                .buttonStyle(.borderedProminent)
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
                .disabled(busy || server.isEmpty || user.isEmpty || password.isEmpty)
            }
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .paperBackground()
            .onAppear { server = savedServer; user = savedUser }
        }
    }
}

extension Color {
    init(hex: String) {
        let value = UInt64(hex.dropFirst(), radix: 16) ?? 0x6c7086
        self.init(red: Double(value >> 16 & 0xff) / 255,
                  green: Double(value >> 8 & 0xff) / 255,
                  blue: Double(value & 0xff) / 255)
    }
}
