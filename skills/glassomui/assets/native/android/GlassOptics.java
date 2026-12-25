package dev.glassomui;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.RuntimeShader;
import android.graphics.Shader;
import android.os.Build;
import android.util.Log;

/**
 * GlassomUI 4.0.0 Hardware-Accelerated Optical Engine for Android (API 33+ AGSL RuntimeShader).
 *
 * Supports:
 * 1. 4-shape full-body liquid-glass refraction (Slab, Squircle, Capsule, Circle) + TIR rim waveguides.
 * 2. 2-tier optical layering: crystal-clear Layer 1 base surfaces (frostLevel = 0) and top-most
 *    overlapping frosted surfaces (frostLevel > 0, e.g., GlassomSheet & nested card controls).
 * 3. Optical Tinted Liquid Glass CTAs (tintColor + tintAlpha) & Prism selection() crystal lenses.
 * 4. Prism analytical vector-sharp crystal slider (drawPrismSlider) and Prism Day/Night Eclipse
 *    crystal toggle switch with liquid spring-stretch pulse (drawPrismSwitch) — zero offscreen bitmaps.
 */
public final class GlassOptics {
    public enum Role { PANE, SELECTION, KNOB, DOCK }

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final float density;
    private Engine engine;
    private String lastError;
    private Shader sharp;
    private Shader mist;
    private Shader frosted;
    private boolean ready;

    public GlassOptics(float density) {
        if (!(density > 0)) throw new IllegalArgumentException("density must be positive");
        this.density = density;
        if (Build.VERSION.SDK_INT >= 33) {
            try { engine = new Engine(); }
            catch (IllegalArgumentException unsupported) {
                engine = null;
                lastError = unsupported.getMessage();
                Log.w("GlassomUI", "AGSL RuntimeShader unavailable: " + lastError);
            }
        }
    }

    /** Backwards-compatible 3-shader scene binding (reuses mist for frosted). */
    public void setScene(Shader sharp, Shader mist, Shader illumination) {
        setScene(sharp, mist, mist, illumination);
    }

    /** Full 4-shader scene binding including the 9.5dp Layer 2 frosted shader. */
    public void setScene(Shader sharp, Shader mist, Shader frosted, Shader illumination) {
        if (sharp == null || mist == null) throw new IllegalArgumentException("Both sharp and mist shaders are required");
        this.sharp = sharp;
        this.mist = mist;
        this.frosted = frosted == null ? mist : frosted;
        if (engine != null) {
            engine.sources(sharp, mist, this.frosted, illumination == null ? mist : illumination);
        }
        ready = true;
    }

    /** Backwards-compatible draw (Layer 1 crystal liquid glass, untinted). */
    public void draw(Canvas canvas, RectF bounds, float radiusPx, int opacity, Role role,
                     boolean highContrast, boolean reduceTransparency, boolean darkInk) {
        draw(canvas, bounds, radiusPx, opacity, 0f, 0, 0f, role, highContrast, reduceTransparency, darkInk);
    }

    /**
     * Full GlassomUI 4.0.0 surface draw supporting 2-tier frosted layering (frostLevel 0..1)
     * and Optical Tinted Liquid Glass (tintColor + tintAlpha 0..1).
     * Radius in canvas pixels (0 = full capsule). Foreground labels come after draw().
     */
    public void draw(Canvas canvas, RectF bounds, float radiusPx, int opacity, float frostLevel,
                     int tintColor, float tintAlpha, Role role,
                     boolean highContrast, boolean reduceTransparency, boolean darkInk) {
        if (bounds.isEmpty()) return;
        final float half = .5f * Math.min(bounds.width(), bounds.height());
        final float r = radiusPx > 0 ? Math.min(radiusPx, half) : half;
        final float amount = Math.max(0, Math.min(100, opacity)) / 100f;
        final float frost = Math.max(0f, Math.min(1f, frostLevel));
        final float tintA = Math.max(0f, Math.min(1f, tintAlpha));
        paint.setAlpha(255);
        paint.setShader(null);
        if (reduceTransparency || !ready) {
            if (tintA > 0.35f) {
                paint.setColor(0xFF000000 | (tintColor & 0x00FFFFFF));
            } else {
                paint.setColor(darkInk ? Color.rgb(237, 244, 253) : Color.rgb(20, 38, 63));
            }
        } else if (engine != null && canvas.isHardwareAccelerated()) {
            paint.setShader(engine.bind(canvas, bounds, density, r, amount, frost, tintColor, tintA, role, highContrast, !darkInk));
        } else {
            final boolean nested = role == Role.SELECTION || role == Role.KNOB;
            paint.setShader(nested || (amount == 0 && frost == 0) ? sharp : (frost > 0.25f ? frosted : mist));
            canvas.drawRoundRect(bounds, r, r, paint);
            paint.setShader(null);
            if (tintA > 0.01f) {
                paint.setColor((Math.round(255f * tintA) << 24) | (tintColor & 0x00FFFFFF));
                canvas.drawRoundRect(bounds, r, r, paint);
                return;
            }
            if (nested) return;
            paint.setColor(Color.argb(Math.round(255f * amount), 251, 251, 254));
        }
        canvas.drawRoundRect(bounds, r, r, paint);
        paint.setShader(null);
    }

    /**
     * Draw a 120fps Prism analytical vector-sharp crystal slider directly on the hardware canvas.
     * Evaluates the thin 6.2dp rail analytically at the refracted lens coordinate q — zero offscreen bitmaps.
     */
    public void drawPrismSlider(Canvas canvas, RectF bounds, float value01, int accentColor,
                                boolean darkMode, boolean highContrast, boolean reduceTransparency) {
        if (bounds.isEmpty()) return;
        final float v = Math.max(0f, Math.min(1f, value01));
        paint.setAlpha(255);
        paint.setShader(null);
        if (!reduceTransparency && ready && engine != null && canvas.isHardwareAccelerated()) {
            paint.setShader(engine.bindSlider(bounds, density, v, accentColor, darkMode, highContrast));
            canvas.drawRect(bounds, paint);
            paint.setShader(null);
            return;
        }
        // Clean accessible fallback for API <33, software canvas, or reduced transparency
        final float cy = bounds.centerY();
        final float halfThumb = 24f * density;
        final float left = bounds.left + halfThumb;
        final float right = Math.max(left + 1f, bounds.right - halfThumb);
        final float at = left + (right - left) * v;
        final float railR = 3.1f * density;
        paint.setColor(darkMode ? 0x4AEEF5FF : 0x380D2B4A);
        canvas.drawRoundRect(left - railR, cy - railR, right + railR, cy + railR, railR, railR, paint);
        paint.setColor(0xFF000000 | (accentColor & 0x00FFFFFF));
        canvas.drawRoundRect(left - railR, cy - railR, Math.max(left + railR, at), cy + railR, railR, railR, paint);
        paint.setColor(darkMode ? 0xFFE6F2FF : Color.WHITE);
        final float thH = 15.8f * density;
        canvas.drawRoundRect(at - halfThumb, cy - thH, at + halfThumb, cy + thH, thH, thH, paint);
    }

    /**
     * Draw a 120fps Prism Day/Night Eclipse crystal toggle switch with liquid spring-stretch pulse.
     * Pass animated progress t01 (0 = OFF, 1 = ON); sin(pi * t01) drives fluid crystal stretch during transit.
     */
    public void drawPrismSwitch(Canvas canvas, RectF bounds, float t01, int accentColor,
                                boolean darkMode, boolean highContrast, boolean reduceTransparency) {
        if (bounds.isEmpty()) return;
        final float t = Math.max(0f, Math.min(1f, t01));
        paint.setAlpha(255);
        paint.setShader(null);
        if (!reduceTransparency && ready && engine != null && canvas.isHardwareAccelerated()) {
            paint.setShader(engine.bindSwitch(bounds, density, t, accentColor, darkMode, highContrast));
            canvas.drawRect(bounds, paint);
            paint.setShader(null);
            return;
        }
        // Clean accessible fallback for API <33, software canvas, or reduced transparency
        final float cx = bounds.centerX();
        final float cy = bounds.centerY();
        final float trW = 30f * density;
        final float trH = 15.5f * density;
        paint.setColor(t >= 0.5f ? (0xFF000000 | (accentColor & 0x00FFFFFF)) : (darkMode ? 0xFF3E4E66 : 0xFF8291A5));
        canvas.drawRoundRect(cx - trW, cy - trH, cx + trW, cy + trH, trH, trH, paint);
        final float thW = 14.5f * density;
        final float thH = 12.6f * density;
        final float travel = trW - thW - 2.6f * density;
        final float thx = cx + (-travel + 2f * travel * t);
        paint.setColor(Color.WHITE);
        canvas.drawRoundRect(thx - thW, cy - thH, thx + thW, cy + thH, thH, thH, paint);
    }

    public boolean supportsRefraction() { return engine != null; }

    /** Returns the AGSL compilation error if supportsRefraction() is false on API 33+, else null. */
    public String getLastError() { return lastError; }

    @android.annotation.TargetApi(33)
    private static final class Engine {
        private final RuntimeShader shader = new RuntimeShader("""
            uniform shader sharp;
            uniform shader mist;
            uniform shader frosted;
            uniform shader illumination;
            uniform float4 paneRect;
            uniform float2 sceneSize;
            uniform float density;
            uniform float corner;
            uniform float veil;
            uniform float frostLevel;
            uniform float4 tintRgba;
            uniform float role;
            uniform float contrast;
            uniform float darkMode;

            float sat(float x) { return clamp(x, 0.0, 1.0); }
            float gauss(float x) { return exp(-x * x); }
            float peak(float x) { float k = max(0.0, 1.0 - x * x); return k * k; }
            float smoothLine(float v, float w) { return gauss(v / max(0.62 / density, w)); }
            float2 sourceAt(float2 pos) { return paneRect.xy + pos * density; }
            float3 readSharp(float2 pos) { return sharp.eval(sourceAt(pos)).rgb; }
            float3 readSoft(float2 pos) { return mist.eval(sourceAt(pos)).rgb; }
            float3 readFrost(float2 pos) { return frosted.eval(sourceAt(pos)).rgb; }
            float3 readLight(float2 pos) { return illumination.eval(sourceAt(pos)).rgb; }

            float meniscusOffset(float f, float bevel, float lip, float pExp, float capRatio) {
                if (f <= 0.0) return 0.0;
                float s = pow(f, pExp) * 0.90;
                float c = sqrt(max(0.0, 1.0 - s * s));
                float st = s / 1.50, ct = sqrt(max(0.0, 1.0 - st * st));
                float bend = (s * ct - c * st) / max(0.001, c * ct + s * st);
                float raw = 1.947368 * bevel * lip * (0.48 + 0.52 * c) * bend;
                float cap = max(0.5, capRatio * bevel);
                return raw * cap * inversesqrt(raw * raw + cap * cap);
            }

            // Full-body 4-shape differentiated liquid-glass surfaces: Card, Squircle, Capsule, Circle.
            float4 prismRay(float2 a, float2 h, float2 n, float d, float r, float2 eye) {
                float halfShort = min(h.x, h.y);
                float ratio = r / max(0.5, halfShort);
                float aspect = abs(h.x - h.y) / max(0.5, halfShort);
                float slab = 1.0 - smoothstep(0.36, 0.82, ratio);
                float disk = smoothstep(0.80, 0.99, ratio) * (1.0 - smoothstep(0.02, 0.78, aspect));
                float squircle = smoothstep(0.30, 0.62, ratio) * (1.0 - smoothstep(0.78, 0.96, ratio)) * (1.0 - smoothstep(0.08, 0.65, aspect));
                float2 v = clamp(a / h, float2(-1.0), float2(1.0));
                float4 path = float4(0.0);
                if (slab < 1.0) {
                    bool horiz = h.x >= h.y;
                    float2 longAxis = horiz ? float2(1.0, 0.0) : float2(0.0, 1.0);
                    float2 shortAxis = horiz ? float2(0.0, 1.0) : float2(1.0, 0.0);
                    float endCap = pow(abs(dot(n, longAxis)), 1.5);
                    float bFlank = max(0.5, min(0.95 * r, 50.0));
                    float bEnd = max(0.5, min(r, 54.0));
                    float bevel = mix(bFlank, bEnd, endCap);
                    float f = clamp(1.0 - d / bevel, 0.0, 1.0);
                    float off = meniscusOffset(f, bevel, mix(1.38, 1.28, endCap), mix(1.38, 1.34, endCap), mix(0.54, 0.48, endCap));
                    float sCoord = dot(a, shortAxis), sNorm = abs(dot(v, shortAxis));
                    float2 barrel = shortAxis * (sCoord * 0.115 * (1.0 - 0.34 * sNorm) * (1.0 - 0.55 * endCap));
                    float2 tangent = float2(-n.y, n.x);
                    float z = dot(v, tangent);
                    float endCore = smoothstep(0.05, 0.95, endCap);
                    float2 capPull = a * (0.065 * endCore * f * (1.0 - 0.45 * f));
                    float turn = smoothstep(0.0, 1.0, 0.88 * endCap + 0.52 * z * z);
                    path = float4(n * off + barrel + capPull, max(f, 0.28 * sNorm * (1.0 - endCap)), turn);
                    if (disk > 0.0) {
                        float radNorm = clamp(length(a) / max(1.0, r), 0.0, 1.0);
                        float qb = max(0.5, min(r, 56.0));
                        float q = clamp(1.0 - d / qb, 0.0, 1.0);
                        float domePull = 0.24 * min(r, 72.0) * radNorm * (1.0 - 0.28 * radNorm * radNorm);
                        float size = -(domePull + meniscusOffset(q, qb, 1.68, 1.32, 0.72));
                        float sweep = 0.04 * dot(tangent, eye) * q;
                        float2 sphere = (n + tangent * sweep) * (size * inversesqrt(1.0 + sweep * sweep));
                        path = mix(path, float4(sphere, max(q, 0.44 * radNorm), 1.0), disk);
                    }
                }
                if (slab > 0.0) {
                    float2 e = max(float2(0.0), h - abs(a));
                    float R = mix(clamp(0.62 * r + 22.0, 26.0, 48.0), min(56.0, 0.88 * r + 12.0), squircle);
                    float2 axis = max(float2(0.5), min(h * 0.94, float2(R)));
                    float2 u = 1.0 - e / axis;
                    float2 rim = 0.5 * (u + sqrt(u * u + 0.028));
                    float len = length(rim);
                    float2 m = sign(a) * smoothstep(float2(0.0), float2(0.15), abs(v)) * rim / max(0.0001, len);
                    float corner = 2.0 * abs(m.x * m.y);
                    float face = mix(min(e.x, e.y), d, smoothstep(0.0, 1.0, corner));
                    float dist = mix(face, max(0.0, (1.0 - len) * R), 0.46 * (1.0 - smoothstep(0.55, 1.05, len)));
                    float bEdge = clamp(0.72 * r + 22.0, 28.0, 46.0);
                    float bCorner = clamp(0.96 * r + 26.0, 38.0, 56.0);
                    float bevel = max(0.5, mix(mix(bEdge, bCorner, smoothstep(0.0, 0.85, corner)), min(0.90 * r, 50.0), squircle));
                    float f = clamp(1.0 - dist / bevel, 0.0, 1.0);
                    float lip = mix(mix(0.95, 1.30, corner), 1.34, squircle);
                    float pExp = mix(mix(1.44, 1.34, corner), 1.32, squircle);
                    float capR = mix(mix(0.38, 0.48, corner), 0.54, squircle);
                    float off = meniscusOffset(f, bevel, lip, pExp, capR);
                    float cDome = max(0.0, 1.0 - dot(v, v));
                    float2 cushion = -a * (0.085 * squircle * cDome);
                    float slabTurn = clamp(corner * 0.92 + 0.32 * squircle + 0.14 * abs(v.x) * (1.0 - abs(v.y)), 0.0, 1.0);
                    path = mix(path, float4(m * off + cushion, max(f, 0.32 * squircle * cDome), slabTurn), slab);
                }
                return path;
            }

            float2 contourAt(float2 a, float2 core, float r, float2 stepVec) {
                float2 q = a + stepVec;
                float2 c = clamp(q, -core, core);
                float2 v = q - c;
                float l = length(v);
                return l > 0.001 ? c + v * (r / l) : q;
            }

            float rimEnergy(float3 c, float3 ref) {
                float3 LUMA = float3(0.224, 0.693, 0.083);
                float satv = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
                float3 df = abs(c - ref);
                return satv * 0.85 + dot(c, LUMA) * 0.72 + max(df.r, max(df.g, df.b)) * 1.65;
            }

            float3 spectrum(float3 center, float3 red, float3 blue) {
                float3 LUMA = float3(0.224, 0.693, 0.083);
                float3 dr = red - center, db = blue - center;
                float2 d = float2(dot(dr, LUMA), dot(db, LUMA));
                float3 diff = clamp(float3(dr.r, 0.0, db.b) * 0.74 + float3(d.x, 0.0, d.y) * 0.53, float3(-0.48), float3(0.48));
                float3 chroma = max(abs(dr - d.x), abs(db - d.y));
                float bound = mix(0.205, 0.96, smoothstep(0.024, 0.069, max(chroma.x, max(chroma.y, chroma.z))));
                float span = abs(diff.r - diff.b);
                return diff * (bound / max(span, bound)) * smoothstep(0.004, 0.087, max(abs(d.x), abs(d.y)));
            }

            half4 main(float2 position) {
                float2 p = (position - paneRect.xy) / density;
                float2 size = paneRect.zw / density;
                float2 halfSize = size * 0.5;
                float r = min(min(halfSize.x, halfSize.y), corner);
                float2 a = p - halfSize;
                float2 edge = a - clamp(a, -halfSize + r, halfSize - r);
                float len = length(edge);
                float2 n = edge / max(len, 0.001);
                float sd = len + min(max(abs(a.x) - halfSize.x + r, abs(a.y) - halfSize.y + r), 0.0) - r;
                float d = max(0.0, -sd);

                bool selection = role >= 0.5 && role < 1.5;
                bool knob = role >= 1.5 && role < 2.5;
                bool nested = selection || knob;

                float2 eye = nested ? float2(0.0) : (2.0 * paneRect.xy + paneRect.zw) / max(sceneSize, float2(1.0)) - 1.0;
                eye *= inversesqrt(1.0 + dot(eye, eye));
                float angle = dot(eye, float2(0.32, -0.18));
                float2 baseDir = float2(0.56 - 0.83 * angle, 0.83 + 0.56 * angle) * inversesqrt(1.0 + angle * angle);
                float2 paneCenter = (paneRect.xy + paneRect.zw * 0.5) / density;
                float drift = 0.42 * sin(paneCenter.x * 0.0065 + paneCenter.y * 0.0042) + 0.24 * cos(paneCenter.x * 0.0031 - paneCenter.y * 0.0079);
                float cd = cos(drift), sd_ = sin(drift);
                float2 lightDir = nested ? baseDir : float2(baseDir.x * cd - baseDir.y * sd_, baseDir.x * sd_ + baseDir.y * cd);
                float power = contrast > 0.5 ? 0.0 : 1.0 - veil * veil;
                float2 tangent = float2(-n.y, n.x);
                float along = dot(a / halfSize, tangent);
                float3 LUMA = float3(0.224, 0.693, 0.083);
                float3 rgb;

                if (!nested) {
                    float4 optic = prismRay(a, halfSize, n, d, r, eye);
                    float2 ray = optic.xy;
                    float2 q = p - ray;
                    float slope = optic.z, turn = optic.w;
                    float halfShort = min(halfSize.x, halfSize.y);
                    float compactScale = smoothstep(16.0, 56.0, halfShort);
                    float rimScale = mix(0.30, 1.0, compactScale);
                    float smallGlow = mix(0.24, 1.0, compactScale);
                    float slab = 1.0 - smoothstep(0.36, 0.82, r / max(0.5, halfShort));
                    float depth = mix(min(34.0, 0.92 * r), clamp(0.65 * r + 14.0, 18.0, 36.0), slab);

                    float3 mid = readSharp(q);
                    float baseFrost = smoothstep(0.22, 1.0, veil) * 0.56 * smoothstep(0.16, max(0.5, depth), d);
                    float3 scene = baseFrost > 0.001 ? mix(mid, readSoft(q), baseFrost) : mid;

                    // Layer 2 top-most overlapping frosted glass (keeps outer bevel refraction crisp!)
                    if (frostLevel > 0.001) {
                        float innerMask = mix(0.32, 0.94, smoothstep(1.2, 11.0, d));
                        scene = mix(scene, readFrost(q), clamp(frostLevel * innerMask, 0.0, 0.94));
                    }

                    float finish = 0.0, bgBright = 0.0, sceneHot = 0.0, focus = 0.0, pastelGuard = 1.0;
                    float2 localLightDir = lightDir;
                    float3 rimTint = float3(1.0), light = float3(0.0);
                    if (d < 24.0) {
                        float rLen = length(ray);
                        float2 rn = rLen > 0.001 ? ray / rLen : n;
                        float2 outN = dot(rn, n) < 0.0 ? -rn : rn;
                        float2 tang = float2(-outN.y, outN.x);
                        float wrapCurve = smoothstep(0.06, 0.85, turn);
                        float rC = max(18.0, r);
                        float2 core = max(float2(0.0), halfSize - r);
                        float probeR = clamp(0.42 * r + 8.0, 10.0, 34.0);
                        float arc1 = clamp((0.38 + 0.42 * wrapCurve) * rC, 18.0, 44.0);
                        float arc2 = clamp((0.85 + 0.85 * wrapCurve) * rC, 42.0, 158.0);
                        float drop1 = min(rC * 0.30, wrapCurve * arc1 * 0.22);
                        float drop2 = min(rC * 0.46, wrapCurve * arc2 * 0.30);
                        float3 envOut = readLight(p + outN * probeR);
                        float3 envL1 = readLight(halfSize + contourAt(a, core, r, tang * arc1 + outN * (3.0 - drop1)));
                        float3 envR1 = readLight(halfSize + contourAt(a, core, r, -tang * arc1 + outN * (3.0 - drop1)));
                        float3 envL2 = readLight(halfSize + contourAt(a, core, r, tang * arc2 + outN * (3.0 - drop2)));
                        float3 envR2 = readLight(halfSize + contourAt(a, core, r, -tang * arc2 + outN * (3.0 - drop2)));
                        float eL1 = rimEnergy(envL1, mid), eL2 = rimEnergy(envL2, mid);
                        float eR1 = rimEnergy(envR1, mid), eR2 = rimEnergy(envR2, mid);
                        float wL1 = eL1 * eL1 * eL1, wL2 = eL2 * eL2 * eL2, wR1 = eR1 * eR1 * eR1, wR2 = eR2 * eR2 * eR2;
                        float3 envL = mix(envL1, envL2, (wL2 + 0.001) / (wL1 + wL2 + 0.002));
                        float3 envR = mix(envR1, envR2, (wR2 + 0.001) / (wR1 + wR2 + 0.002));
                        float lMid = dot(mid, LUMA), lOut = dot(envOut, LUMA), lL = dot(envL, LUMA), lR = dot(envR, LUMA);
                        float peakLum = max(lOut, max(lL, lR));
                        float lumRange = max(abs(lOut - lMid), abs(lL - lR) * 0.92);
                        bgBright = smoothstep(0.20, 0.86, peakLum);
                        float2 gradLight = outN * (lOut - lMid) * 1.6 + tang * (lL - lR) * 1.5;
                        float gradMag = length(gradLight);
                        localLightDir = normalize(lightDir * 0.36 + gradLight * 2.3);
                        float lightAlign = pow(clamp(abs(dot(outN, localLightDir)), 0.0, 1.0), 2.0);
                        sceneHot = clamp(bgBright * (0.46 + 0.54 * lightAlign) + smoothstep(0.03, 0.30, gradMag) * 0.48, 0.0, 1.0);
                        float sOut = rimEnergy(envOut, mid), sL = rimEnergy(envL, mid), sR = rimEnergy(envR, mid);
                        float pL = sL * sL * sL, pR = sR * sR * sR;
                        float3 sideCol = mix(envR, envL, (pL + 0.001) / (pL + pR + 0.002));
                        float waveW = clamp(0.52 + 0.40 * wrapCurve + 0.34 * (max(sL, sR) - sOut), 0.38, 0.96);
                        float3 rimCol = mix(envOut, sideCol, waveW);
                        float rimLum = dot(rimCol, LUMA);
                        rimTint = clamp(mix(float3(rimLum), rimCol, 1.62), 0.0, 1.0);
                        float3 rimDelta = abs(rimTint - mid);
                        float chromaContrast = max(rimDelta.r, max(rimDelta.g, rimDelta.b));
                        focus = smoothstep(0.014, 0.22, max(lumRange, chromaContrast * 0.98));
                        pastelGuard = 1.0 - smoothstep(0.64, 0.94, lMid) * 0.72;
                        if (power > 0.0) {
                            float shapeDisp = mix(0.46 + 0.52 * turn, 0.98, 1.0 - slab);
                            float dispReach = mix(11.0, 22.0, clamp(0.35 + 0.45 * turn + 0.25 * sceneHot, 0.0, 1.0)) * mix(0.48, 1.0, compactScale);
                            if (d < dispReach) {
                                float span = min(3.2, rLen * 0.10 + 0.26 * slope) * (0.78 + 0.38 * sceneHot);
                                float skew = dot(a / halfSize, tang);
                                float2 offset = (rn + 0.28 * skew * tang) * span;
                                float3 disp = spectrum(mid, readSharp(q + offset * 0.88), readSharp(q - offset * 1.08));
                                float shoulder = (1.0 - smoothstep(0.35, dispReach, d)) * smoothstep(0.02, 0.24, slope);
                                scene += disp * power * 0.52 * shoulder * shapeDisp * (0.74 + 0.50 * focus) * (1.0 - 0.35 * frostLevel);
                            }
                            float maxLipW = mix(6.0, 22.0, compactScale);
                            float lipFadeW = 1.0 - smoothstep(maxLipW * 0.45, maxLipW, d);
                            float tubeW = (3.8 + 3.8 * wrapCurve + 2.0 * sceneHot) * rimScale;
                            float rimBand = exp(-d / max(1.2, tubeW)) * lipFadeW;
                            float wrapAmt = power * rimBand * focus * pastelGuard * smallGlow * (0.38 + 0.44 * wrapCurve) * (0.58 + 0.42 * sceneHot) * (1.0 - veil * 0.45);
                            scene = mix(scene, rimTint, wrapAmt);
                            light = power * rimTint * peak((d - 1.4 * rimScale) / max(1.8, tubeW)) * smallGlow * (0.15 + 0.32 * sceneHot) * (0.42 + 0.58 * focus) * (0.68 + 0.42 * turn) * pastelGuard;
                            finish = power * focus * smallGlow * (0.20 + 0.32 * sceneHot + 0.20 * turn);
                        }
                    }

                    float3 veilCol = darkMode > 0.5
                        ? mix(float3(0.984, 0.984, 0.996), float3(0.11, 0.17, 0.29), frostLevel * 0.72)
                        : float3(0.980, 0.988, 1.000);
                    rgb = mix(scene, veilCol, veil) + light;

                    // Optical Tinted Liquid Glass (Primary CTA & selected pills)
                    if (tintRgba.a > 0.001) {
                        float bgLuma = dot(scene, LUMA);
                        float3 opticalTint = tintRgba.rgb * (0.82 + 0.42 * bgLuma) + scene * 0.20;
                        float edgeGlow = exp(-d / 5.5) * 0.24;
                        rgb = mix(rgb, clamp(opticalTint, 0.0, 1.0), tintRgba.a);
                        rgb = mix(rgb, clamp(tintRgba.rgb * 1.45 + float3(0.24), 0.0, 1.0), edgeGlow);
                    }

                    if (d < 22.0) {
                        float pixel = 1.0 / density;
                        float specBroad = pow(clamp(abs(dot(n, localLightDir) + along * 0.22), 0.0, 1.0), 5.5);
                        float specPin = pow(clamp(abs(dot(n, localLightDir) + along * 0.18), 0.0, 1.0), 20.0);
                        float cushionW = mix(2.2, 5.6, clamp(0.25 + 0.45 * turn + 0.30 * sceneHot, 0.0, 1.0)) * mix(0.30, 1.0, compactScale);
                        float lipFade = 1.0 - smoothstep(mix(2.2, 7.0, compactScale), mix(5.5, 16.0, compactScale), d);
                        float innerGlow = exp(-d / max(1.0, cushionW)) * lipFade;
                        float contact = (d - 1.35) / max(0.62 * pixel, 0.88);
                        float line = (d - 0.56) / max(0.50 * pixel, 0.52);
                        float linePeak = exp(-line * line);
                        float shadeCut = (0.035 + 0.065 * max(0.0, n.y)) * mix(1.42, 1.0, compactScale) * (1.0 - 0.55 * sceneHot * compactScale) * exp(-contact * contact);
                        rgb *= 1.0 - shadeCut;
                        float tintRimBoost = tintRgba.a > 0.001 ? 0.30 : 0.0;
                        float brightLine = bgBright * mix(0.45 + 0.55 * pastelGuard, 1.0, compactScale);
                        float hairline = linePeak * clamp(0.14 + tintRimBoost + 0.14 * max(0.0, -n.y) + 0.42 * brightLine + 0.50 * specBroad * (0.32 + 0.68 * sceneHot) + 0.38 * specPin * (0.38 + 0.62 * bgBright) + finish, 0.0, 0.98);
                        float cushion = innerGlow * pastelGuard * mix(0.28, 1.0, compactScale) * (0.022 + 0.13 * sceneHot * (0.42 + 0.58 * turn) + 0.08 * specBroad * (0.28 + 0.72 * bgBright));
                        float3 specColor = tintRgba.a > 0.001
                            ? mix(float3(1.0), clamp(tintRgba.rgb * 1.45 + 0.35, 0.0, 1.0), 0.35)
                            : mix(float3(1.0), clamp(rimTint * 1.18 + 0.14, 0.0, 1.0), 0.66 * power * focus);
                        rgb = mix(rgb, specColor, clamp(hairline + cushion, 0.0, 0.96));
                        rgb += specColor * (specPin * linePeak * (0.24 + 0.36 * sceneHot) * mix(0.65, 1.0, compactScale) * (1.0 - veil * 0.32));
                    }
                } else {
                    // Exact Prism selection() / knob() crystal lens (clear refracting rim + luminous core, ZERO shell!)
                    float bevel = min(0.80 * r, selection ? 16.0 : 24.0);
                    float f = sat(1.0 - d / max(0.5, bevel));
                    float2 v;
                    if (knob) {
                        v = a * float2(0.24, 0.44) * peak(len / max(r, 0.001));
                    } else {
                        float2 bend = n * meniscusOffset(f, bevel, 1.0, 1.75, 0.58);
                        v = bend + 0.13 * a;
                    }
                    float2 q = clamp(p - v, float2(0.5), max(float2(0.5), size - 0.5));
                    float3 light = readSharp(q);
                    float facet = peak((d - 1.44) / 5.55);
                    if (facet > 0.001 && power > 0.0) {
                        float2 shift = v * min(0.17, 2.6 / max(0.001, length(v)));
                        light += spectrum(light, readSharp(q + shift), readSharp(q - shift)) * power * facet * 0.92;
                    }
                    float norm = smoothstep(0.2, 8.0, d);
                    float3 tint = mix(float3(0.976, 0.990, 1.0), float3(0.324, 0.444, 0.610), darkMode);
                    float carry = mix(0.268, 0.245, darkMode);
                    rgb = mix(light, tint, carry * (0.43 + 0.57 * norm));
                    float glint = pow(sat(abs(dot(n, baseDir) + 0.22 * along)), 5.5);
                    float line = smoothLine(d - 0.52, 0.46);
                    float lower = smoothLine(d - 1.34, 0.89);
                    float glimmer = 0.107 + 0.34 * glint + 0.117 * max(-n.y, 0.0) + 0.065 * dot(light, LUMA);
                    rgb *= 1.0 - lower * (0.037 + 0.074 * max(0.0, n.y));
                    rgb = mix(rgb, float3(1.0), clamp(line * glimmer + 0.031 * glint * gauss(d / 4.0), 0.0, 1.0));
                }
                return half4(rgb, 1.0);
            }
            """);

        // Exact Prism analytical vector-sharp crystal slider (premultiplied alpha, 0 offscreen bitmaps)
        private final RuntimeShader sliderShader = new RuntimeShader("""
            uniform shader backdrop;
            uniform float4 bounds;
            uniform float density;
            uniform float value;
            uniform float4 accentCol;
            uniform float darkMode;
            uniform float contrast;

            float sat(float x) { return clamp(x, 0.0, 1.0); }
            float gauss(float x) { return exp(-x * x); }
            float peak(float x) { float v = max(0.0, 1.0 - x * x); return v * v; }
            float cov(float sd) { return 1.0 - smoothstep(-0.76, 0.76, sd * density); }
            float smoothLine(float v, float w) { return gauss(v / max(0.62 / density, w)); }
            float boxDist(float2 a, float2 h, float r) {
                float2 e = abs(a) - h + r;
                return length(max(e, 0.0)) + min(0.0, max(e.x, e.y)) - r;
            }
            float railAt(float2 p, float startX, float endX, float cy, float rad) {
                return cov(length(float2(p.x - clamp(p.x, startX, endX), p.y - cy)) - rad);
            }

            half4 main(float2 position) {
                float2 p = (position - bounds.xy) / density;
                float2 sz = bounds.zw / density;
                float cy = sz.y * 0.5;
                float2 h = float2(24.0, 15.8);
                float left = h.x;
                float right = max(left + 1.0, sz.x - h.x);
                float at = mix(left, right, value);
                float2 thumb = float2(at, cy);
                float2 a = p - thumb;
                float r = h.y;
                float2 edge = a - clamp(a, -h + r, h - r);
                float len = length(edge);
                float2 n = edge / max(0.001, len);
                float sd = len + min(max(abs(a.x) - h.x + r, abs(a.y) - h.y + r), 0.0) - r;
                float d = max(0.0, -sd);

                float fieldOut = railAt(p, left, right, cy, 3.1);
                float fillOut = railAt(p, left, at, cy, 3.1) * smoothstep(0.0, 1.0, at - left);
                float3 muted = mix(float3(0.05, 0.17, 0.29), float3(0.94, 0.966, 1.0), darkMode);
                float castDist = boxDist(a - float2(0.0, 2.0), h, r);
                float shadow = 0.22 * peak(max(0.0, castDist) / 6.5) * (1.0 - 0.72 * fieldOut);

                float mA = (0.20 + 0.09 * darkMode) * fieldOut;
                float4 pm = float4(muted * mA, mA);
                pm = float4(accentCol.rgb * fillOut, fillOut) + pm * (1.0 - fillOut);
                pm = float4(0.0, 0.0, 0.0, shadow) + pm * (1.0 - shadow);

                float tCov = cov(sd);
                if (tCov <= 0.001) {
                    return half4(pm);
                }

                float gain = peak(len / r);
                float2 q = p - a * float2(0.24, 0.44) * gain;
                float3 rawPlate = backdrop.eval(bounds.xy + q * density).rgb;
                float3 cardVeil = darkMode > 0.5 ? float3(0.984, 0.984, 0.996) : float3(0.980, 0.988, 1.000);
                float3 plate = mix(rawPlate, cardVeil, darkMode > 0.5 ? 0.14 : 0.20);

                float field = railAt(q, left, right, cy, 3.1);
                float fillAt = railAt(q, left, at, cy, 3.1) * smoothstep(0.0, 1.0, at - left);
                float3 outer = mix(plate, muted, (0.20 + 0.09 * darkMode) * field);
                outer = mix(outer, accentCol.rgb, fillAt);

                float3 glass = mix(outer, mix(float3(1.0), float3(0.60, 0.73, 0.88), darkMode), (0.34 - 0.075 * darkMode) * (1.0 - 0.64 * field));
                float f = peak(d / 4.6);
                float ring = smoothLine(d - 0.52, 0.46);
                float flare = pow(sat(abs(dot(n, float2(0.56, 0.83)))), 4.0);
                if (contrast < 0.5) {
                    float fR = railAt(q + a * 0.045, left, at, cy, 3.1);
                    float fB = railAt(q - a * 0.045, left, at, cy, 3.1);
                    glass.rb = mix(glass.rb, mix(plate.rb, accentCol.rb, float2(fR, fB)), 0.42 * f);
                }

                glass *= 1.0 - 0.076 * f;
                glass = mix(glass, float3(1.0), clamp(ring * (0.40 + 0.52 * flare), 0.0, 1.0));
                glass += f * 0.08 * flare;

                float4 outPm = float4(glass * tCov, tCov) + pm * (1.0 - tCov);
                return half4(outPm);
            }
            """);

        // Exact Prism Day/Night Eclipse crystal toggle switch (premultiplied alpha, sin(pi*t) spring stretch)
        private final RuntimeShader switchShader = new RuntimeShader("""
            uniform shader backdrop;
            uniform float4 bounds;
            uniform float density;
            uniform float t;
            uniform float4 accentCol;
            uniform float darkMode;
            uniform float contrast;

            float sat(float x) { return clamp(x, 0.0, 1.0); }
            float gauss(float x) { return exp(-x * x); }
            float peak(float x) { float v = max(0.0, 1.0 - x * x); return v * v; }
            float cov(float sd) { return 1.0 - smoothstep(-0.76, 0.76, sd * density); }
            float smoothLine(float v, float w) { return gauss(v / max(0.62 / density, w)); }
            float boxDist(float2 a, float2 h, float r) {
                float2 e = abs(a) - h + r;
                return length(max(e, 0.0)) + min(0.0, max(e.x, e.y)) - r;
            }
            float meniscusOffset(float f, float bevel, float lip, float pExp, float capRatio) {
                if (f <= 0.0) return 0.0;
                float s = pow(f, pExp) * 0.90;
                float c = sqrt(max(0.0, 1.0 - s * s));
                float st = s / 1.50, ct = sqrt(max(0.0, 1.0 - st * st));
                float bend = (s * ct - c * st) / max(0.001, c * ct + s * st);
                float raw = 1.947368 * bevel * lip * (0.48 + 0.52 * c) * bend;
                float cap = max(0.5, capRatio * bevel);
                return raw * cap * inversesqrt(raw * raw + cap * cap);
            }

            float3 evalTrack(float2 p, float2 sz, float2 trH, float tVal, float darkM) {
                float2 a = p - sz * 0.5;
                float r = trH.y;
                float2 e = a - clamp(a, -trH + r, trH - r);
                float len = length(e);
                float2 n = e / max(0.001, len);
                float sd = len + min(max(abs(a.x) - trH.x + r, abs(a.y) - trH.y + r), 0.0) - r;
                float d = max(0.0, -sd);
                float f = sat(1.0 - d / r);
                float2 q = p - n * meniscusOffset(f, r, 1.25, 1.38, 0.52);
                float3 rawBg = backdrop.eval(bounds.xy + q * density).rgb;
                float3 cardVeil = darkM > 0.5 ? float3(0.984, 0.984, 0.996) : float3(0.980, 0.988, 1.000);
                float3 bg = mix(rawBg, cardVeil, darkM > 0.5 ? 0.12 : 0.18);

                float3 offTint = mix(float3(0.56, 0.64, 0.75), float3(0.26, 0.35, 0.49), darkM);
                float3 trackCol = mix(offTint, accentCol.rgb, tVal);
                float trackAlpha = mix(0.28, 0.62, tVal);
                float3 c = mix(bg, trackCol, trackAlpha);
                c += mix(0.04, 0.02, darkM) * max(0.0, -a.y / r);
                float line = smoothLine(d - 0.50, 0.46);
                float flare = pow(sat(abs(dot(n, float2(0.56, 0.83)))), 4.5);
                c = mix(c, float3(1.0), clamp(line * (0.24 + 0.52 * flare), 0.0, 0.90));
                return c;
            }

            half4 main(float2 position) {
                float2 p = (position - bounds.xy) / density;
                float2 sz = bounds.zw / density;
                float2 center = sz * 0.5;
                float2 trH = float2(30.0, 15.5);
                float trSd = boxDist(p - center, trH, trH.y);
                float trCov = cov(trSd);
                float outDist = boxDist(p - center - float2(0.0, 1.4), trH, trH.y);
                float outShadow = 0.11 * peak(max(0.0, outDist) / 4.2);
                if (trCov <= 0.001) {
                    return half4(0.0, 0.0, 0.0, outShadow);
                }

                float3 base = evalTrack(p, sz, trH, t, darkMode);

                float pulse = sin(3.14159265 * t);
                float2 thH = float2(14.5 + 1.8 * pulse, 12.6 + 0.35 * pulse);
                float travel = trH.x - thH.x - 2.6;
                float2 thCenter = center + float2(mix(-travel, travel, t), 0.0);
                float2 a = p - thCenter;
                float r = thH.y;
                float2 e = a - clamp(a, -thH + r, thH - r);
                float len = length(e);
                float2 n = e / max(0.001, len);
                float sd = len + min(max(abs(a.x) - thH.x + r, abs(a.y) - thH.y + r), 0.0) - r;
                float d = max(0.0, -sd);

                float shade = boxDist(a - float2(0.0, 1.6), thH, r);
                float shadow = 0.15 * peak(max(0.0, shade) / 5.2) + 0.055 * smoothLine(sd - 0.55, 1.1);
                base *= 1.0 - shadow;

                if (sd * density <= 0.76) {
                    float bevel = min(0.88 * r, 12.0);
                    float f = sat(1.0 - d / bevel);
                    float2 bend = n * meniscusOffset(f, bevel, 1.22, 1.58, 0.62);
                    float2 v = bend + 0.16 * a;
                    float2 q = p - v;
                    float3 light = evalTrack(q, sz, trH, t, darkMode);
                    float facet = peak((d - 1.3) / 4.8);
                    if (facet > 0.001 && contrast < 0.5) {
                        float2 shift = v * min(0.20, 2.4 / max(0.001, length(v)));
                        float3 lR = evalTrack(q + shift, sz, trH, t, darkMode);
                        float3 lB = evalTrack(q - shift, sz, trH, t, darkMode);
                        light.r = mix(light.r, lR.r, facet * 0.58);
                        light.b = mix(light.b, lB.b, facet * 0.58);
                    }
                    float norm = smoothstep(0.2, 6.8, d);
                    float3 crystalTint = mix(float3(0.985, 0.994, 1.0), float3(0.86, 0.94, 1.0), darkMode);
                    float carry = mix(0.46, 0.36, darkMode);
                    float3 chip = mix(light, crystalTint, carry * (0.28 + 0.72 * norm));

                    float2 lDir = normalize(float2(0.56, 0.83));
                    float glint = pow(sat(abs(dot(n, lDir) + 0.22 * dot(a / thH, float2(-n.y, n.x)))), 5.0);
                    float line = smoothLine(d - 0.50, 0.46);
                    float lower = smoothLine(d - 1.25, 0.85);
                    float glimmer = 0.24 + 0.58 * glint + 0.16 * max(-n.y, 0.0);
                    chip *= 1.0 - lower * (0.042 + 0.078 * max(0.0, n.y));
                    chip = mix(chip, float3(1.0), clamp(line * glimmer + 0.055 * glint * gauss(d / 3.8), 0.0, 1.0));

                    base = mix(base, chip, cov(sd));
                }
                float4 outPm = float4(base * trCov, trCov) + float4(0.0, 0.0, 0.0, outShadow) * (1.0 - trCov);
                return half4(outPm);
            }
            """);

        void sources(Shader sharp, Shader mist, Shader frosted, Shader light) {
            shader.setInputShader("sharp", sharp);
            shader.setInputShader("mist", mist);
            shader.setInputShader("frosted", frosted);
            shader.setInputShader("illumination", light);
            sliderShader.setInputShader("backdrop", sharp);
            switchShader.setInputShader("backdrop", sharp);
        }

        Shader bind(Canvas canvas, RectF b, float density, float r, float amount, float frostLevel,
                    int tintColor, float tintAlpha, Role role, boolean contrast, boolean darkMode) {
            shader.setFloatUniform("paneRect", b.left, b.top, b.width(), b.height());
            shader.setFloatUniform("sceneSize", canvas.getWidth(), canvas.getHeight());
            shader.setFloatUniform("density", density);
            shader.setFloatUniform("corner", r / density);
            shader.setFloatUniform("veil", amount);
            shader.setFloatUniform("frostLevel", frostLevel);
            shader.setFloatUniform("tintRgba",
                Color.red(tintColor) / 255f, Color.green(tintColor) / 255f, Color.blue(tintColor) / 255f, tintAlpha);
            shader.setFloatUniform("role", (float) role.ordinal());
            shader.setFloatUniform("contrast", contrast ? 1f : 0f);
            shader.setFloatUniform("darkMode", darkMode ? 1f : 0f);
            return shader;
        }

        Shader bindSlider(RectF b, float density, float value01, int accentColor, boolean darkMode, boolean contrast) {
            sliderShader.setFloatUniform("bounds", b.left, b.top, b.width(), b.height());
            sliderShader.setFloatUniform("density", density);
            sliderShader.setFloatUniform("value", value01);
            sliderShader.setFloatUniform("accentCol",
                Color.red(accentColor) / 255f, Color.green(accentColor) / 255f, Color.blue(accentColor) / 255f, 1f);
            sliderShader.setFloatUniform("darkMode", darkMode ? 1f : 0f);
            sliderShader.setFloatUniform("contrast", contrast ? 1f : 0f);
            return sliderShader;
        }

        Shader bindSwitch(RectF b, float density, float t01, int accentColor, boolean darkMode, boolean contrast) {
            switchShader.setFloatUniform("bounds", b.left, b.top, b.width(), b.height());
            switchShader.setFloatUniform("density", density);
            switchShader.setFloatUniform("t", t01);
            switchShader.setFloatUniform("accentCol",
                Color.red(accentColor) / 255f, Color.green(accentColor) / 255f, Color.blue(accentColor) / 255f, 1f);
            switchShader.setFloatUniform("darkMode", darkMode ? 1f : 0f);
            switchShader.setFloatUniform("contrast", contrast ? 1f : 0f);
            return switchShader;
        }
    }
}
