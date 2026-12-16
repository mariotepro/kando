import SwiftUI

/// Same tokens as the web (see DESIGN.md): paper in light, Jira neutrals in dark.
/// They resolve against the system appearance; there is no in-app switch.
enum Theme {
    static let ink = color(0x0e1116, 0xc7d1db)
    static let ink2 = color(0x56606e, 0x9fadbc)
    static let paper = color(0xf4f6f8, 0x1d2125)
    static let surface = color(0xffffff, 0x282e33)
    static let surfaceSub = color(0xfbfcfd, 0x22272b)
    static let line = color(0xdfe3e9, 0x333c43)
    static let tint = color(0x126ed3, 0x579dff)
    static let select = color(0x126ed3, 0x9f8fef)
    static let tabFill = color(0x0e1116, 0x352c63)
    static let tabText = color(0xffffff, 0xb8acf6)
    static let success = color(0x256b29, 0x4bce97)
    static let check = color(0x8d97a5, 0x738496)
    static let danger = color(0xb3261e, 0xf87168)
    static let warning = color(0x855400, 0xe2b203)
    // Fills under white text: the same in both appearances.
    static let deleteFill = Color(uiColor: rgb(0xc9372c))
    static let nestFill = Color(uiColor: rgb(0x6e5dc6))
    static let addFill = Color(uiColor: rgb(0x0c66e4))

    /// Label colours are pastels: on white they are mixed with ink so the stripe holds up.
    static func stripe(_ hex: String) -> Color {
        let base = UIColor(Color(hex: hex))
        return Color(uiColor: UIColor { traits in
            guard traits.userInterfaceStyle != .dark else { return base }
            var (r, g, b, a) = (CGFloat(0), CGFloat(0), CGFloat(0), CGFloat(0))
            base.getRed(&r, green: &g, blue: &b, alpha: &a)
            return UIColor(red: r * 0.78 + 0.02, green: g * 0.78 + 0.03, blue: b * 0.78 + 0.04, alpha: a)
        })
    }

    private static func color(_ light: UInt, _ dark: UInt) -> Color {
        Color(uiColor: UIColor { rgb($0.userInterfaceStyle == .dark ? dark : light) })
    }

    private static func rgb(_ value: UInt) -> UIColor {
        UIColor(red: CGFloat(value >> 16 & 0xff) / 255, green: CGFloat(value >> 8 & 0xff) / 255,
                blue: CGFloat(value & 0xff) / 255, alpha: 1)
    }
}

/// The web's display and data faces, read from the bundled woff2 files. Body text stays on SF.
enum Typeface {
    private static let regular = descriptor("sentient-400")
    private static let medium = descriptor("sentient-500")
    private static let monoFace = descriptor("space-mono-latin")

    static func display(_ size: CGFloat, _ style: UIFont.TextStyle, medium isMedium: Bool = true) -> UIFont {
        font(isMedium ? medium : regular, size, style)
    }

    static func mono(_ size: CGFloat, _ style: UIFont.TextStyle) -> Font {
        Font(font(monoFace, size, style))
    }

    private static func descriptor(_ name: String) -> CTFontDescriptor? {
        guard let url = Bundle.main.url(forResource: name, withExtension: "woff2") else { return nil }
        return (CTFontManagerCreateFontDescriptorsFromURL(url as CFURL) as? [CTFontDescriptor])?.first
    }

    private static func font(_ descriptor: CTFontDescriptor?, _ size: CGFloat, _ style: UIFont.TextStyle) -> UIFont {
        let base = descriptor.map { CTFontCreateWithFontDescriptor($0, size, nil) as UIFont }
            ?? .systemFont(ofSize: size)
        return UIFontMetrics(forTextStyle: style).scaledFont(for: base)
    }
}

extension View {
    /// Paper behind a Form or List, with its rows on the card surface.
    func paperBackground() -> some View {
        scrollContentBackground(.hidden).background(Theme.paper)
    }
}

/// Due date as on the web: "16 dic", red when overdue, amber when it is today.
struct DueDate: View {
    let value: String
    let done: Bool

    private static let parser: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter
    }()

    var body: some View {
        let date = Self.parser.date(from: value)
        let today = Calendar.current.startOfDay(for: .now)
        let late = !done && date.map { $0 < today } == true
        let due = !done && date == today
        Text(date?.formatted(.dateTime.day().month(.abbreviated).locale(Locale(identifier: "es_ES"))) ?? value)
            .font(Typeface.mono(12, .caption1))
            .foregroundStyle(late ? Theme.danger : due ? Theme.warning : Theme.ink2)
            .accessibilityLabel(late ? "Vencida, \(value)" : due ? "Vence hoy" : "Vence el \(value)")
    }
}
