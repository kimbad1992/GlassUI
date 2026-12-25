import SwiftUI

/// Full background → optical layers → unfiltered content. Coordinates are local points.
public enum GlassomRole: Float {
    case pane = 0
    case selection = 1
    case knob = 2
    case dock = 3
}

@available(iOS 17.0, macOS 14.0, tvOS 17.0, visionOS 1.0, *)
private struct GlassomSurface: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.displayScale) private var displayScale
    @Environment(\.colorSchemeContrast) private var contrast
    let rect: CGRect
    let radius: CGFloat
    let opacityPercent: Double
    let role: GlassomRole
    let darkInk: Bool
    let frostLevel: Float
    let tintColor: Color
    let tintAlpha: Float

    func body(content: Content) -> some View {
        let cap = min(rect.width, rect.height) * 0.5
        let corner = radius > 0 ? min(radius, cap) : cap
        if rect.isEmpty {
            content
        } else if reduceTransparency {
            content.overlay(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: corner, style: .circular)
                    .fill(tintAlpha > 0.35
                          ? tintColor
                          : (darkInk ? Color(red: 0.93, green: 0.96, blue: 0.99)
                                     : Color(red: 0.08, green: 0.15, blue: 0.25)))
                    .frame(width: rect.width, height: rect.height)
                    .offset(x: rect.minX, y: rect.minY)
                    .accessibilityHidden(true)
                    .allowsHitTesting(false)
            }
        } else {
            // Cover both wide slab refraction and the 2-stage TIR contour waveguide (up to 164pt).
            let slab = min(CGFloat(72), 0.67 * cap + 0.21 * corner)
            let nested = role == .knob || role == .selection
            let reach = nested
                ? 2 * corner + max(rect.width, rect.height) * 0.07 + 26
                : max(CGFloat(164), 2 * max(corner, slab) + 16)
            let resolved = tintColor.resolve(in: EnvironmentValues())
            let shader = ShaderLibrary.glassomUI(
                .boundingRect,
                .float4(rect.minX, rect.minY, rect.width, rect.height),
                .float(corner),
                .float(min(100.0, max(0.0, opacityPercent)) / 100.0),
                .float(role.rawValue),
                .float(contrast == .increased ? 1.0 : 0.0),
                .float(displayScale),
                .float(min(1.0, max(0.0, frostLevel))),
                .float4(Float(resolved.red), Float(resolved.green), Float(resolved.blue), min(1.0, max(0.0, tintAlpha))),
                .float(darkInk ? 0.0 : 1.0)
            )
            content.layerEffect(shader, maxSampleOffset: CGSize(width: reach, height: reach))
        }
    }
}

@available(iOS 17.0, macOS 14.0, tvOS 17.0, visionOS 1.0, *)
private struct GlassomSliderSurface: ViewModifier {
    @Environment(\.displayScale) private var displayScale
    @Environment(\.colorSchemeContrast) private var contrast
    let rect: CGRect
    let value: Float
    let accent: Color
    let darkMode: Bool

    func body(content: Content) -> some View {
        let resolved = accent.resolve(in: EnvironmentValues())
        let shader = ShaderLibrary.glassomSlider(
            .boundingRect,
            .float4(rect.minX, rect.minY, rect.width, rect.height),
            .float(min(1.0, max(0.0, value))),
            .float4(Float(resolved.red), Float(resolved.green), Float(resolved.blue), 1.0),
            .float(darkMode ? 1.0 : 0.0),
            .float(contrast == .increased ? 1.0 : 0.0),
            .float(displayScale)
        )
        content.layerEffect(shader, maxSampleOffset: CGSize(width: 24, height: 24))
    }
}

@available(iOS 17.0, macOS 14.0, tvOS 17.0, visionOS 1.0, *)
private struct GlassomSwitchSurface: ViewModifier {
    @Environment(\.displayScale) private var displayScale
    @Environment(\.colorSchemeContrast) private var contrast
    let rect: CGRect
    let progress: Float
    let accent: Color
    let darkMode: Bool

    func body(content: Content) -> some View {
        let resolved = accent.resolve(in: EnvironmentValues())
        let shader = ShaderLibrary.glassomSwitch(
            .boundingRect,
            .float4(rect.minX, rect.minY, rect.width, rect.height),
            .float(min(1.0, max(0.0, progress))),
            .float4(Float(resolved.red), Float(resolved.green), Float(resolved.blue), 1.0),
            .float(darkMode ? 1.0 : 0.0),
            .float(contrast == .increased ? 1.0 : 0.0),
            .float(displayScale)
        )
        content.layerEffect(shader, maxSampleOffset: CGSize(width: 24, height: 24))
    }
}

@available(iOS 17.0, macOS 14.0, tvOS 17.0, visionOS 1.0, *)
public extension View {
    /// Call on the complete opaque backdrop. Supports v3.5 Layer 2 frosted elevation (frostLevel)
    /// and Optical Tinted Liquid Glass (tintColor + tintAlpha). Overlay labels afterwards.
    func glassomUI(in rect: CGRect, radius: CGFloat = 0, opacityPercent: Double = 50,
                   role: GlassomRole = .pane, darkInk: Bool = true,
                   frostLevel: Float = 0, tintColor: Color = .clear, tintAlpha: Float = 0) -> some View {
        modifier(GlassomSurface(rect: rect, radius: radius, opacityPercent: opacityPercent,
                                role: role, darkInk: darkInk, frostLevel: frostLevel,
                                tintColor: tintColor, tintAlpha: tintAlpha))
    }

    /// Render a Prism analytical vector-sharp crystal slider directly into the backdrop layer.
    func glassomSlider(in rect: CGRect, value: Float, accent: Color, darkMode: Bool) -> some View {
        modifier(GlassomSliderSurface(rect: rect, value: value, accent: accent, darkMode: darkMode))
    }

    /// Render a Prism Day/Night Eclipse crystal toggle switch directly into the backdrop layer.
    func glassomSwitch(in rect: CGRect, progress: Float, accent: Color, darkMode: Bool) -> some View {
        modifier(GlassomSwitchSurface(rect: rect, progress: progress, accent: accent, darkMode: darkMode))
    }
}
