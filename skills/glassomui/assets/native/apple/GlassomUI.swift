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

    func body(content: Content) -> some View {
        let cap = min(rect.width, rect.height) * 0.5
        let corner = radius > 0 ? min(radius, cap) : cap
        if rect.isEmpty {
            content
        } else if reduceTransparency {
            content.overlay(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: corner, style: .circular)
                    .fill(darkInk ? Color(red: 0.93, green: 0.96, blue: 0.99)
                                  : Color(red: 0.08, green: 0.15, blue: 0.25))
                    .frame(width: rect.width, height: rect.height)
                    .offset(x: rect.minX, y: rect.minY)
                    .accessibilityHidden(true)
                    .allowsHitTesting(false)
            }
        } else {
            // Cover both wide slab refraction and the 2-stage TIR contour waveguide (up to 158pt).
            let slab = min(CGFloat(72), 0.67 * cap + 0.21 * corner)
            let nested = role == .knob || role == .selection
            let reach = nested
                ? 2 * corner + max(rect.width, rect.height) * 0.07 + 26
                : max(CGFloat(164), 2 * max(corner, slab) + 16)
            let shader = ShaderLibrary.glassomUI(
                .boundingRect,
                .float4(rect.minX, rect.minY, rect.width, rect.height),
                .float(corner),
                .float(min(100.0, max(0.0, opacityPercent)) / 100.0),
                .float(role.rawValue),
                .float(contrast == .increased ? 1.0 : 0.0),
                .float(displayScale)
            )
            content.layerEffect(shader, maxSampleOffset: CGSize(width: reach, height: reach))
        }
    }
}

@available(iOS 17.0, macOS 14.0, tvOS 17.0, visionOS 1.0, *)
public extension View {
    /// Call on the complete opaque backdrop. Overlay labels and controls afterwards.
    func glassomUI(in rect: CGRect, radius: CGFloat = 0, opacityPercent: Double = 50,
                     role: GlassomRole = .pane, darkInk: Bool = true) -> some View {
        modifier(GlassomSurface(rect: rect, radius: radius, opacityPercent: opacityPercent,
                              role: role, darkInk: darkInk))
    }
}
