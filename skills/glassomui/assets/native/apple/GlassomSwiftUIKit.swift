// GlassomUI 4.0.0 Official SwiftUI Design System Component Kit
// Mirrors glassomui-kit.css (Web) and GlassomComposeKit.kt (Android) 1:1.
// Supports 2-tier frosted layering (glassomLayerDepth), Prism Eclipse crystal toggle,
// Prism analytical crystal slider, and Optical Tinted Liquid Glass CTAs.
// Requires: GlassomTokens.swift, GlassomUI.swift, GlassomUI.metal (via `export.py apple`).
import SwiftUI

@available(iOS 17.0, macOS 14.0, *)
public struct GlassomBrandSlots {
    public var accentLight: Color?
    public var accentDark: Color?
    public var progressLight: Color?
    public var progressDark: Color?

    public init(accentLight: Color? = nil, accentDark: Color? = nil,
                progressLight: Color? = nil, progressDark: Color? = nil) {
        self.accentLight = accentLight
        self.accentDark = accentDark
        self.progressLight = progressLight
        self.progressDark = progressDark
    }
}

@available(iOS 17.0, macOS 14.0, *)
public enum GlassomButtonVariant {
    case standard, primary, ink, ghost
}

@available(iOS 17.0, macOS 14.0, *)
public enum GlassomBadgeTone {
    case neutral, accent, success, warning, danger
}

@available(iOS 17.0, macOS 14.0, *)
private struct GlassomPaletteKey: EnvironmentKey {
    static let defaultValue: GlassomTokens.Palette = GlassomTokens.dark
}

@available(iOS 17.0, macOS 14.0, *)
private struct GlassomDarkKey: EnvironmentKey {
    static let defaultValue: Bool = true
}

@available(iOS 17.0, macOS 14.0, *)
private struct GlassomLayerDepthKey: EnvironmentKey {
    static let defaultValue: Int = 0
}

@available(iOS 17.0, macOS 14.0, *)
public extension EnvironmentValues {
    var glassomPalette: GlassomTokens.Palette {
        get { self[GlassomPaletteKey.self] }
        set { self[GlassomPaletteKey.self] = newValue }
    }
    var glassomIsDark: Bool {
        get { self[GlassomDarkKey.self] }
        set { self[GlassomDarkKey.self] = newValue }
    }
    /// 0 = Layer 1 crystal-clear glass, 1+ = Layer 2 top-most overlapping frosted glass.
    var glassomLayerDepth: Int {
        get { self[GlassomLayerDepthKey.self] }
        set { self[GlassomLayerDepthKey.self] = newValue }
    }
}

/// Official optical gradient light-field preset when an app has no wallpaper image.
@available(iOS 17.0, macOS 14.0, *)
public struct GlassomPresetBackdrop: View {
    public let isDark: Bool

    public init(isDark: Bool) { self.isDark = isDark }

    public var body: some View {
        ZStack {
            LinearGradient(
                colors: isDark
                    ? [Color(red: 0.035, green: 0.102, blue: 0.259), Color(red: 0.063, green: 0.231, blue: 0.541),
                       Color(red: 0.243, green: 0.161, blue: 0.471), Color(red: 0.518, green: 0.161, blue: 0.373)]
                    : [Color(red: 0.839, green: 0.902, blue: 1.000), Color(red: 0.557, green: 0.722, blue: 1.000),
                       Color(red: 0.773, green: 0.706, blue: 1.000), Color(red: 1.000, green: 0.847, blue: 0.894)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            RadialGradient(
                colors: [isDark ? Color(red: 0.23, green: 0.88, blue: 1.0, opacity: 0.7) : Color.white.opacity(0.85), .clear],
                center: UnitPoint(x: 0.16, y: 0.18),
                startRadius: 10,
                endRadius: 320
            )
            RadialGradient(
                colors: [isDark ? Color(red: 1.0, green: 0.42, blue: 0.66, opacity: 0.68) : Color(red: 1.0, green: 0.81, blue: 0.89, opacity: 0.8), .clear],
                center: UnitPoint(x: 0.86, y: 0.36),
                startRadius: 10,
                endRadius: 300
            )
        }
        .drawingGroup(opaque: true)
    }
}

/// Official Locked Pill Button (.xg-btn): >= 44pt touch min, solid palette.progress fill (NO gradients).
@available(iOS 17.0, macOS 14.0, *)
public struct GlassomButton: View {
    @Environment(\.glassomPalette) private var palette
    @Environment(\.glassomIsDark) private var isDark
    private let title: String
    private let variant: GlassomButtonVariant
    private let fullWidth: Bool
    private let action: () -> Void

    public init(_ title: String, variant: GlassomButtonVariant = .standard, fullWidth: Bool = false, action: @escaping () -> Void) {
        self.title = title
        self.variant = variant
        self.fullWidth = fullWidth
        self.action = action
    }

    public var body: some View {
        let bg: Color = {
            switch variant {
            case .primary: return palette.progress
            case .ink: return palette.ink
            case .standard: return palette.tonal
            case .ghost: return .clear
            }
        }()
        let fg: Color = {
            switch variant {
            case .primary: return isDark ? Color(red: 0.016, green: 0.078, blue: 0.153) : .white
            case .ink: return isDark ? Color(red: 0.027, green: 0.071, blue: 0.118) : .white
            case .standard, .ghost: return palette.ink
            }
        }()
        Button(action: action) {
            Text(title)
                .font(.system(size: 15, weight: .bold))
                .foregroundStyle(fg)
                .padding(.horizontal, 20)
                .frame(minWidth: GlassomTokens.Spacing.touchMin,
                       maxWidth: fullWidth ? .infinity : nil,
                       minHeight: GlassomTokens.Spacing.touchMin)
                .background(bg, in: Capsule())
        }
        .buttonStyle(.plain)
    }
}

/// Official Choice Pill for presets, repeat days, and filters (>= 44pt touch target, solid progress active fill).
@available(iOS 17.0, macOS 14.0, *)
public struct GlassomChoicePill: View {
    @Environment(\.glassomPalette) private var palette
    @Environment(\.glassomIsDark) private var isDark
    private let title: String
    private let selected: Bool
    private let circular: Bool
    private let action: () -> Void

    public init(_ title: String, selected: Bool, circular: Bool = false, action: @escaping () -> Void) {
        self.title = title
        self.selected = selected
        self.circular = circular
        self.action = action
    }

    public var body: some View {
        let bg = selected ? palette.progress : palette.tonal
        let fg = selected ? (isDark ? Color(red: 0.016, green: 0.078, blue: 0.153) : .white) : palette.ink
        Button(action: action) {
            Text(title)
                .font(.system(size: 14, weight: selected ? .bold : .semibold))
                .foregroundStyle(fg)
                .padding(.horizontal, circular ? 0 : 16)
                .frame(minWidth: GlassomTokens.Spacing.touchMin, minHeight: GlassomTokens.Spacing.touchMin)
                .background(bg, in: Capsule())
        }
        .buttonStyle(.plain)
    }
}

/// Official List Row (.xg-row): minHeight 56pt with 1pt palette.border divider.
@available(iOS 17.0, macOS 14.0, *)
public struct GlassomRow<Trailing: View>: View {
    @Environment(\.glassomPalette) private var palette
    private let title: String
    private let subtitle: String?
    private let showDivider: Bool
    private let trailing: () -> Trailing

    public init(_ title: String, subtitle: String? = nil, showDivider: Bool = false, @ViewBuilder trailing: @escaping () -> Trailing) {
        self.title = title
        self.subtitle = subtitle
        self.showDivider = showDivider
        self.trailing = trailing
    }

    public var body: some View {
        VStack(spacing: 0) {
            if showDivider {
                Rectangle().fill(palette.border).frame(height: 1)
            }
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.system(size: GlassomTokens.Typography.bodySize, weight: .semibold))
                        .foregroundStyle(palette.ink)
                    if let subtitle {
                        Text(subtitle)
                            .font(.system(size: 13))
                            .foregroundStyle(palette.muted)
                    }
                }
                Spacer()
                trailing()
            }
            .frame(minHeight: 56)
        }
    }
}

/// Official Progress Meter (.xg-meter): 10pt capsule bar filled with solid palette.progress.
@available(iOS 17.0, macOS 14.0, *)
public struct GlassomMeter: View {
    @Environment(\.glassomPalette) private var palette
    private let progress: Double

    public init(progress: Double) {
        self.progress = min(1, max(0, progress))
    }

    public var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(palette.border)
                Capsule().fill(palette.progress).frame(width: geo.size.width * progress)
            }
        }
        .frame(height: 10)
    }
}

/// Official Prism Day/Night Eclipse Crystal Toggle Switch for SwiftUI (60x31pt capsule inside 72x44pt touch target).
@available(iOS 17.0, macOS 14.0, *)
public struct GlassomSwitch: View {
    @Environment(\.glassomPalette) private var palette
    @Environment(\.glassomIsDark) private var isDark
    @Binding private var isOn: Bool

    public init(isOn: Binding<Bool>) {
        self._isOn = isOn
    }

    public var body: some View {
        Button {
            withAnimation(.spring(response: 0.36, dampingFraction: 0.78)) {
                isOn.toggle()
            }
        } label: {
            ZStack(alignment: isOn ? .trailing : .leading) {
                Capsule()
                    .fill(isOn ? palette.progress.opacity(0.62) : (isDark ? Color(red: 0.26, green: 0.35, blue: 0.49).opacity(0.42) : Color(red: 0.56, green: 0.64, blue: 0.75).opacity(0.32)))
                    .overlay(Capsule().strokeBorder(Color.white.opacity(0.65), lineWidth: 0.6))
                    .frame(width: GlassomTokens.Optics.switchCapsuleWidthPt, height: GlassomTokens.Optics.switchCapsuleHeightPt)
                Capsule()
                    .fill(
                        RadialGradient(
                            colors: [
                                Color.white.opacity(isDark ? 0.44 : 0.62),
                                Color.white.opacity(isDark ? 0.14 : 0.20)
                            ],
                            center: .center,
                            startRadius: 1,
                            endRadius: 14
                        )
                    )
                    .overlay(Capsule().strokeBorder(Color.white.opacity(0.86), lineWidth: 0.65))
                    .shadow(color: Color.black.opacity(0.16), radius: 3, y: 1.5)
                    .frame(width: 29, height: 25.2)
                    .padding(.horizontal, 2.8)
            }
            .frame(width: 72, height: GlassomTokens.Spacing.touchMin)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(.isButton)
        .accessibilityValue(isOn ? "On" : "Off")
    }
}

/// Official Status Badge (.xg-badge).
@available(iOS 17.0, macOS 14.0, *)
public struct GlassomBadge: View {
    @Environment(\.glassomPalette) private var palette
    private let text: String
    private let tone: GlassomBadgeTone

    public init(_ text: String, tone: GlassomBadgeTone = .neutral) {
        self.text = text
        self.tone = tone
    }

    public var body: some View {
        let fg: Color = {
            switch tone {
            case .accent: return palette.accent
            case .success: return palette.success
            case .warning: return palette.warning
            case .danger: return palette.danger
            case .neutral: return palette.ink
            }
        }()
        Text(text)
            .font(.system(size: 13, weight: .bold))
            .foregroundStyle(fg)
            .padding(.horizontal, 12)
            .padding(.vertical, 5)
            .background(palette.tonal, in: Capsule())
    }
}

/// Helper to bind GlassomUI palette (with optional Brand Accent Slots) to any SwiftUI subtree.
@available(iOS 17.0, macOS 14.0, *)
public extension View {
    func glassomTheme(isDark: Bool, brand: GlassomBrandSlots = GlassomBrandSlots()) -> some View {
        let base = isDark ? GlassomTokens.dark : GlassomTokens.light
        let palette = base.withBrand(
            accent: isDark ? brand.accentDark : brand.accentLight,
            progress: isDark ? brand.progressDark : brand.progressLight
        )
        return environment(\.glassomPalette, palette)
            .environment(\.glassomIsDark, isDark)
    }
}
