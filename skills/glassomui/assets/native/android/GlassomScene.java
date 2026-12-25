package dev.glassomui;

import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.Build;

/**
 * Turnkey Android scene builder for GlassOptics (works with both Jetpack Compose and Android Views).
 * Generates and caches coordinate-matched sharp, mist (2.35dp), frosted (9.5dp for top-most Layer 2
 * overlapping sheets/nested glass), and illumination (5.2dp) BitmapShaders with linear filtering
 * and theme-calibrated exposure grading so real AGSL refraction works out of the box.
 */
public final class GlassomScene {
    public enum Preset { AZURE, GRAPHITE, CRYSTAL, PASTEL }

    private final float density;
    private Bitmap backdropBitmap;
    private Bitmap mistBitmap;
    private Bitmap frostedBitmap;
    private Bitmap lightBitmap;
    private BitmapShader sharpShader;
    private BitmapShader mistShader;
    private BitmapShader frostedShader;
    private BitmapShader lightShader;
    private int width;
    private int height;
    private boolean lightMode;
    private final Paint backdropPaint = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final Paint tintPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF tintRect = new RectF();

    public GlassomScene(float density) {
        if (!(density > 0f)) throw new IllegalArgumentException("density must be positive");
        this.density = density;
    }

    /** Build from a user/app wallpaper Bitmap (center-cropped to cover width x height). */
    public void buildFromBitmap(int width, int height, Bitmap source, boolean lightMode) {
        if (width <= 0 || height <= 0) return;
        if (source == null || source.isRecycled()) {
            buildPreset(width, height, Preset.AZURE, lightMode);
            return;
        }
        release();
        this.width = width;
        this.height = height;
        this.lightMode = lightMode;

        // 1. Render full-bleed center-cropped raw photo
        Bitmap raw = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas rc = new Canvas(raw);
        float scale = Math.max((float) width / source.getWidth(), (float) height / source.getHeight());
        float dw = source.getWidth() * scale;
        float dh = source.getHeight() * scale;
        RectF dst = new RectF((width - dw) * 0.5f, (height - dh) * 0.5f, (width + dw) * 0.5f, (height + dh) * 0.5f);
        rc.drawBitmap(source, null, dst, new Paint(Paint.FILTER_BITMAP_FLAG | Paint.DITHER_FLAG));

        // 2. Grade sharp scene for Dark or Light readability without chalky over-blur
        Bitmap graded = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas gc = new Canvas(graded);
        gc.drawBitmap(raw, 0f, 0f, null);
        applyThemeGrade(gc, width, height, lightMode);

        // 3. Build illumination source:
        //    - Dark mode: pre-grade raw photo preserves vivid specular highlights for TIR rims.
        //    - Light mode: graded base (before top/bottom wash) avoids neon chroma overshoot.
        Bitmap lightSource;
        if (lightMode) {
            lightSource = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
            Canvas lc = new Canvas(lightSource);
            lc.drawBitmap(raw, 0f, 0f, null);
            Paint lift = new Paint();
            lift.setColor(Color.argb(122, 232, 241, 255));
            lc.drawRect(0f, 0f, width, height, lift);
        } else {
            lightSource = raw;
        }

        finalizeShaders(graded, lightSource);
        if (lightSource != raw) lightSource.recycle();
        raw.recycle();
    }

    /**
     * Build a built-in optical light-field backdrop when the app has no wallpaper photo.
     * Deliberately includes calibrated luminous ribbons and tonal depth so 4-shape Snell
     * refraction and contour-following TIR waveguides stay vivid even on Light / Crystal themes.
     */
    public void buildPreset(int width, int height, Preset preset, boolean lightMode) {
        if (width <= 0 || height <= 0) return;
        release();
        this.width = width;
        this.height = height;
        this.lightMode = lightMode;

        Bitmap base = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(base);
        drawPresetBackdrop(c, width, height, preset == null ? Preset.AZURE : preset, lightMode);
        finalizeShaders(base, base);
    }

    /** Bind sharp, mist, frosted (Layer 2), and illumination shaders directly into GlassOptics. */
    public void bindTo(GlassOptics optics) {
        if (optics == null || sharpShader == null || mistShader == null) return;
        optics.setScene(
            sharpShader,
            mistShader,
            frostedShader != null ? frostedShader : mistShader,
            lightShader != null ? lightShader : mistShader
        );
    }

    /** Draw the graded backdrop aligned 1:1 with GlassOptics canvas coordinates. */
    public void drawBackdrop(Canvas canvas) {
        if (backdropBitmap != null && !backdropBitmap.isRecycled()) {
            canvas.drawBitmap(backdropBitmap, 0f, 0f, backdropPaint);
        }
    }

    /**
     * Optional subtle inset dark-mode legibility wash (keeps outer 1.5dp TIR rim razor-bright).
     * Mirrors Web optics.md readability wash (#07152A in dark mode, 0 in normal light mode).
     */
    public void drawReadabilityTint(Canvas canvas, RectF bounds, float radiusPx, int opacityPercent,
                                    boolean highContrast) {
        if (bounds.isEmpty()) return;
        float veil = Math.max(0f, Math.min(100, opacityPercent)) / 100f;
        float alpha;
        int rgb;
        if (lightMode) {
            if (!highContrast) return;
            alpha = Math.min(0.45f, 0.24f + 0.14f * veil);
            rgb = 0x00F3F9FF;
        } else {
            alpha = highContrast
                ? Math.max(0.24f, 0.44f - 0.18f * veil)
                : Math.max(0.10f, 0.24f * (1f - 0.55f * veil));
            rgb = 0x0007152A;
        }
        float inset = 1.5f * density;
        if (bounds.width() <= inset * 2f || bounds.height() <= inset * 2f) return;
        tintRect.set(bounds.left + inset, bounds.top + inset, bounds.right - inset, bounds.bottom - inset);
        float half = 0.5f * Math.min(tintRect.width(), tintRect.height());
        float r = radiusPx > 0f ? Math.min(Math.max(0f, radiusPx - inset), half) : half;
        tintPaint.setColor((Math.round(alpha * 255f) << 24) | rgb);
        canvas.drawRoundRect(tintRect, r, r, tintPaint);
    }

    public Bitmap getBackdropBitmap() { return backdropBitmap; }
    public BitmapShader getSharpShader() { return sharpShader; }
    public BitmapShader getFrostedShader() { return frostedShader; }
    public int getWidth() { return width; }
    public int getHeight() { return height; }
    public boolean isLightMode() { return lightMode; }
    public boolean isReady() { return sharpShader != null && mistShader != null; }

    public void release() {
        sharpShader = null;
        mistShader = null;
        frostedShader = null;
        lightShader = null;
        if (backdropBitmap != null) { backdropBitmap.recycle(); backdropBitmap = null; }
        if (mistBitmap != null) { mistBitmap.recycle(); mistBitmap = null; }
        if (frostedBitmap != null) { frostedBitmap.recycle(); frostedBitmap = null; }
        if (lightBitmap != null) { lightBitmap.recycle(); lightBitmap = null; }
    }

    private void finalizeShaders(Bitmap sharpBmp, Bitmap lightSrc) {
        this.backdropBitmap = sharpBmp;

        // Downsampled separable 3-pass Gaussian approximation (~20ms on QHD, smooth with LINEAR filter)
        int mw = Math.max(1, Math.round(width * 0.5f));
        int mh = Math.max(1, Math.round(height * 0.5f));
        this.mistBitmap = Bitmap.createScaledBitmap(sharpBmp, mw, mh, true);
        int mistRad = Math.max(1, Math.round(GlassomTokens.Optics.SOFT_BLUR_DP * density * 0.5f));
        fastBlur3Pass(this.mistBitmap, mistRad);

        // Layer 2 top-most overlapping frosted glass (9.5dp @ 0.25x resolution, ~4ms once)
        int fw = Math.max(1, Math.round(width * 0.25f));
        int fh = Math.max(1, Math.round(height * 0.25f));
        this.frostedBitmap = Bitmap.createScaledBitmap(sharpBmp, fw, fh, true);
        int frostRad = Math.max(2, Math.round(GlassomTokens.Optics.FROSTED_BLUR_DP * density * 0.25f));
        fastBlur3Pass(this.frostedBitmap, frostRad);

        int lw = Math.max(1, Math.round(width * 0.25f));
        int lh = Math.max(1, Math.round(height * 0.25f));
        this.lightBitmap = Bitmap.createScaledBitmap(lightSrc, lw, lh, true);
        int lightRad = Math.max(2, Math.round(GlassomTokens.Optics.LIGHT_BLUR_DP * density * 0.25f));
        fastBlur3Pass(this.lightBitmap, lightRad);

        this.sharpShader = makeLinearShader(this.backdropBitmap, 1f, 1f);
        this.mistShader = makeLinearShader(this.mistBitmap, (float) width / mw, (float) height / mh);
        this.frostedShader = makeLinearShader(this.frostedBitmap, (float) width / fw, (float) height / fh);
        this.lightShader = makeLinearShader(this.lightBitmap, (float) width / lw, (float) height / lh);
    }

    private static BitmapShader makeLinearShader(Bitmap bmp, float sx, float sy) {
        BitmapShader s = new BitmapShader(bmp, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        if (sx != 1f || sy != 1f) {
            Matrix m = new Matrix();
            m.setScale(sx, sy);
            s.setLocalMatrix(m);
        }
        if (Build.VERSION.SDK_INT >= 33) {
            s.setFilterMode(BitmapShader.FILTER_MODE_LINEAR);
        }
        return s;
    }

    private static void applyThemeGrade(Canvas c, int w, int h, boolean lightMode) {
        Paint p = new Paint();
        if (lightMode) {
            // Luminous airy lift matching Web light-mode grade while preserving sharp silhouettes
            p.setShader(new LinearGradient(
                0f, 0f, 0f, h,
                new int[]{0x9CF2F7FF, 0x72EBF3FF, 0x5CECF3FF},
                new float[]{0f, 0.36f, 1f},
                Shader.TileMode.CLAMP
            ));
        } else {
            p.setShader(new LinearGradient(
                0f, 0f, 0f, h,
                new int[]{0x75051327, 0x3A061124, 0x45061124},
                new float[]{0f, 0.42f, 1f},
                Shader.TileMode.CLAMP
            ));
        }
        c.drawRect(0f, 0f, w, h, p);
    }

    private static void drawPresetBackdrop(Canvas c, int w, int h, Preset preset, boolean light) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.DITHER_FLAG);
        int[] baseCols;
        if (preset == Preset.GRAPHITE) {
            baseCols = light
                ? new int[]{0xFFE2E9F5, 0xFFC8D6EB, 0xFFDCE4F2}
                : new int[]{0xFF0A1220, 0xFF16243B, 0xFF0F1829};
        } else if (preset == Preset.PASTEL || preset == Preset.CRYSTAL) {
            baseCols = light
                ? new int[]{0xFFFFDCD6, 0xFF93B4FF, 0xFF7FA3FF, 0xFFFFE5EB}
                : new int[]{0xFF112252, 0xFF1A4696, 0xFF472A7D, 0xFF7B2B5E};
        } else {
            // AZURE (official GlassomUI optical default)
            baseCols = light
                ? new int[]{0xFFD6E6FF, 0xFF8EB8FF, 0xFFC5B4FF, 0xFFFFD8E4}
                : new int[]{0xFF091A42, 0xFF103B8A, 0xFF3E2978, 0xFF84295F};
        }
        p.setShader(new LinearGradient(0f, 0f, w, h, baseCols, null, Shader.TileMode.CLAMP));
        c.drawRect(0f, 0f, w, h, p);

        // Luminous depth orbs & diagonal caustic ribbon so glass visibly refracts even without a photo
        drawOrb(c, w * 0.16f, h * 0.18f, w * 0.62f,
            light ? 0xE6FFFFFF : 0xB83AE0FF, light ? 0x00FFFFFF : 0x003AE0FF);
        drawOrb(c, w * 0.86f, h * 0.36f, w * 0.58f,
            light ? 0xD8FFCEE4 : 0xB8FF6AA8, light ? 0x00FFCEE4 : 0x00FF6AA8);
        drawOrb(c, w * 0.45f, h * 0.78f, w * 0.65f,
            light ? 0xD0B6DCFF : 0xA05D5BFF, light ? 0x00B6DCFF : 0x005D5BFF);

        // Subtle crisp optical ribbon across diagonal so Snell displacement is unmistakably legible
        Paint ribbon = new Paint(Paint.ANTI_ALIAS_FLAG);
        ribbon.setShader(new LinearGradient(
            0f, h * 0.62f, w, h * 0.22f,
            light
                ? new int[]{0x004B8BFF, 0x553B82F6, 0x99FFFFFF, 0x55A855F7, 0x00EC4899}
                : new int[]{0x0038BDF8, 0x5538BDF8, 0xAA93F5FF, 0x66C084FC, 0x00F472B6},
            new float[]{0f, 0.36f, 0.50f, 0.64f, 1f},
            Shader.TileMode.CLAMP
        ));
        c.save();
        c.rotate(-18f, w * 0.5f, h * 0.45f);
        c.drawRect(-w * 0.2f, h * 0.36f, w * 1.2f, h * 0.54f, ribbon);
        c.restore();
    }

    private static void drawOrb(Canvas c, float cx, float cy, float r, int centerColor, int edgeColor) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new RadialGradient(cx, cy, Math.max(1f, r), centerColor, edgeColor, Shader.TileMode.CLAMP));
        c.drawCircle(cx, cy, r, p);
    }

    /** Fast O(W*H) 3-pass separable box blur (converges closely to Gaussian). */
    public static void fastBlur3Pass(Bitmap bmp, int radius) {
        int w = bmp.getWidth(), h = bmp.getHeight();
        if (radius < 1 || w < 2 || h < 2) return;
        int[] a = new int[w * h];
        int[] b = new int[w * h];
        bmp.getPixels(a, 0, w, 0, 0, w, h);
        for (int pass = 0; pass < 3; pass++) {
            boxH(a, b, w, h, radius);
            boxV(b, a, w, h, radius);
        }
        bmp.setPixels(a, 0, w, 0, 0, w, h);
    }

    private static void boxH(int[] src, int[] dst, int w, int h, int r) {
        int div = 2 * r + 1;
        for (int y = 0; y < h; y++) {
            int row = y * w;
            int sr = 0, sg = 0, sb = 0;
            for (int i = -r; i <= r; i++) {
                int p = src[row + Math.max(0, Math.min(w - 1, i))];
                sr += (p >> 16) & 0xFF;
                sg += (p >> 8) & 0xFF;
                sb += p & 0xFF;
            }
            for (int x = 0; x < w; x++) {
                dst[row + x] = 0xFF000000 | ((sr / div) << 16) | ((sg / div) << 8) | (sb / div);
                int pOut = src[row + Math.max(0, x - r)];
                int pIn = src[row + Math.min(w - 1, x + r + 1)];
                sr += ((pIn >> 16) & 0xFF) - ((pOut >> 16) & 0xFF);
                sg += ((pIn >> 8) & 0xFF) - ((pOut >> 8) & 0xFF);
                sb += (pIn & 0xFF) - (pOut & 0xFF);
            }
        }
    }

    private static void boxV(int[] src, int[] dst, int w, int h, int r) {
        int div = 2 * r + 1;
        for (int x = 0; x < w; x++) {
            int sr = 0, sg = 0, sb = 0;
            for (int i = -r; i <= r; i++) {
                int p = src[Math.max(0, Math.min(h - 1, i)) * w + x];
                sr += (p >> 16) & 0xFF;
                sg += (p >> 8) & 0xFF;
                sb += p & 0xFF;
            }
            for (int y = 0; y < h; y++) {
                dst[y * w + x] = 0xFF000000 | ((sr / div) << 16) | ((sg / div) << 8) | (sb / div);
                int pOut = src[Math.max(0, y - r) * w + x];
                int pIn = src[Math.min(h - 1, y + r + 1) * w + x];
                sr += ((pIn >> 16) & 0xFF) - ((pOut >> 16) & 0xFF);
                sg += ((pIn >> 8) & 0xFF) - ((pOut >> 8) & 0xFF);
                sb += (pIn & 0xFF) - (pOut & 0xFF);
            }
        }
    }
}
