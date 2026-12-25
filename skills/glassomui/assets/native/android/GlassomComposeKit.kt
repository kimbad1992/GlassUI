package dev.glassomui

import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas as AndroidCanvas
import android.graphics.Paint as AndroidPaint
import android.graphics.RectF
import android.graphics.Shader
import android.os.Build
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.roundToInt

/**
 * GlassomUI 3.4 Official Jetpack Compose Design System Kit.
 *
 * Assembly-First Lock:
 * - Wrap every screen in [GlassomBackdrop]. It automatically creates and binds [GlassomScene]
 *   and [GlassOptics] (real hardware-accelerated AGSL RuntimeShader on API 33+).
 * - Assemble screens strictly from the official components below ([GlassomTopBar], [GlassomCard],
 *   [GlassomHeroBanner], [GlassomPillNav], [GlassomButton], [GlassomIconButton], [GlassomSegment],
 *   [GlassomChoicePill], [GlassomQuickTile], [GlassomSlider], [GlassomSwitch], [GlassomInputPill],
 *   [GlassomSheet], [GlassomRow], [GlassomMeter], [GlassomBadge]).
 * - Do NOT fake glassmorphism with Brush.linearGradient, Color.White.copy(alpha), or white inner
 *   borders, and never size interactive touch targets below 44.dp.
 */

/** Allowed Brand Accent Slots (the ONLY color overrides permitted by GlassomUI). */
@Immutable
data class GlassomBrandSlots(
    val accentLight: Color? = null,
    val accentDark: Color? = null,
    val progressLight: Color? = null,
    val progressDark: Color? = null,
)

@Immutable
data class GlassomPalette(
    val isDark: Boolean,
    val ink: Color,
    val muted: Color,
    val accent: Color,
    val progress: Color,
    val success: Color,
    val warning: Color,
    val danger: Color,
    val highlight: Color,
    val tonal: Color,
    val border: Color,
    val paper: Color,
    val pageInk: Color,
    val backdrop: Color,
    val chart1: Color,
    val chart2: Color,
    val chart3: Color,
) {
    companion object {
        fun of(darkTheme: Boolean, brand: GlassomBrandSlots = GlassomBrandSlots()): GlassomPalette =
            if (darkTheme) {
                GlassomPalette(
                    isDark = true,
                    ink = Color(GlassomTokens.Dark.INK),
                    muted = Color(GlassomTokens.Dark.MUTED),
                    accent = brand.accentDark ?: Color(GlassomTokens.Dark.ACCENT),
                    progress = brand.progressDark ?: Color(GlassomTokens.Dark.PROGRESS),
                    success = Color(GlassomTokens.Dark.SUCCESS),
                    warning = Color(GlassomTokens.Dark.WARNING),
                    danger = Color(GlassomTokens.Dark.DANGER),
                    highlight = Color(GlassomTokens.Dark.HIGHLIGHT),
                    tonal = Color(GlassomTokens.Dark.TONAL),
                    border = Color(GlassomTokens.Dark.BORDER),
                    paper = Color(GlassomTokens.Dark.PAPER),
                    pageInk = Color(GlassomTokens.Dark.PAGE_INK),
                    backdrop = Color(GlassomTokens.Dark.BACKDROP),
                    chart1 = Color(GlassomTokens.Dark.CHART_1),
                    chart2 = Color(GlassomTokens.Dark.CHART_2),
                    chart3 = Color(GlassomTokens.Dark.CHART_3),
                )
            } else {
                GlassomPalette(
                    isDark = false,
                    ink = Color(GlassomTokens.Light.INK),
                    muted = Color(GlassomTokens.Light.MUTED),
                    accent = brand.accentLight ?: Color(GlassomTokens.Light.ACCENT),
                    progress = brand.progressLight ?: Color(GlassomTokens.Light.PROGRESS),
                    success = Color(GlassomTokens.Light.SUCCESS),
                    warning = Color(GlassomTokens.Light.WARNING),
                    danger = Color(GlassomTokens.Light.DANGER),
                    highlight = Color(GlassomTokens.Light.HIGHLIGHT),
                    tonal = Color(GlassomTokens.Light.TONAL),
                    border = Color(GlassomTokens.Light.BORDER),
                    paper = Color(GlassomTokens.Light.PAPER),
                    pageInk = Color(GlassomTokens.Light.PAGE_INK),
                    backdrop = Color(GlassomTokens.Light.BACKDROP),
                    chart1 = Color(GlassomTokens.Light.CHART_1),
                    chart2 = Color(GlassomTokens.Light.CHART_2),
                    chart3 = Color(GlassomTokens.Light.CHART_3),
                )
            }
    }
}

@Stable
class GlassomBackdropState(
    val optics: GlassOptics,
    val scene: GlassomScene,
) {
    var darkTheme by mutableStateOf(true)
    var opacityPercent by mutableIntStateOf(GlassomTokens.Optics.APP_OPACITY)
    var highContrast by mutableStateOf(false)
    var reduceTransparency by mutableStateOf(false)
    var rootOrigin by mutableStateOf(Offset.Zero)
    var sceneRevision by mutableIntStateOf(0)
}

val LocalGlassomPalette = compositionLocalOf { GlassomPalette.of(darkTheme = true) }
val LocalGlassomBackdrop = compositionLocalOf<GlassomBackdropState?> { null }

/**
 * Root backdrop container that renders the graded optical scene and automatically supplies live
 * AGSL refraction to every descendant GlassomUI component.
 */
@Composable
fun GlassomBackdrop(
    modifier: Modifier = Modifier,
    darkTheme: Boolean = true,
    opacityPercent: Int = GlassomTokens.Optics.APP_OPACITY,
    wallpaper: Bitmap? = null,
    preset: GlassomScene.Preset = GlassomScene.Preset.AZURE,
    brand: GlassomBrandSlots = GlassomBrandSlots(),
    highContrast: Boolean = false,
    reduceTransparency: Boolean = false,
    content: @Composable BoxScope.() -> Unit,
) {
    val density = LocalDensity.current.density
    val state = remember(density) {
        GlassomBackdropState(GlassOptics(density), GlassomScene(density))
    }
    var sizePx by remember { mutableStateOf(Pair(0, 0)) }

    state.darkTheme = darkTheme
    state.opacityPercent = opacityPercent.coerceIn(0, 100)
    state.highContrast = highContrast
    state.reduceTransparency = reduceTransparency

    LaunchedEffect(sizePx, darkTheme, wallpaper, preset) {
        val (w, h) = sizePx
        if (w > 0 && h > 0) {
            if (wallpaper != null && !wallpaper.isRecycled) {
                state.scene.buildFromBitmap(w, h, wallpaper, !darkTheme)
            } else {
                state.scene.buildPreset(w, h, preset, !darkTheme)
            }
            state.scene.bindTo(state.optics)
            state.sceneRevision++
        }
    }

    DisposableEffect(state) {
        onDispose { state.scene.release() }
    }

    val palette = remember(darkTheme, brand) { GlassomPalette.of(darkTheme, brand) }

    CompositionLocalProvider(
        LocalGlassomPalette provides palette,
        LocalGlassomBackdrop provides state,
        LocalContentColor provides palette.ink,
    ) {
        Box(
            modifier = modifier
                .fillMaxSize()
                .background(palette.backdrop)
                .onSizeChanged { sizePx = Pair(it.width, it.height) }
                .onGloballyPositioned { state.rootOrigin = it.positionInRoot() }
                .drawBehind {
                    @Suppress("UNUSED_VARIABLE")
                    val rev = state.sceneRevision
                    drawIntoCanvas { canvas ->
                        state.scene.drawBackdrop(canvas.nativeCanvas)
                    }
                },
            content = content,
        )
    }
}

/**
 * Binds real hardware-accelerated GlassOptics AGSL refraction to any GlassomUI surface.
 * Uses root-relative coordinates so every pane refracts the exact scene behind it.
 */
fun Modifier.glassomPane(
    radiusDp: Dp = GlassomTokens.RadiusDp.CARD_COMPACT.dp,
    role: GlassOptics.Role = GlassOptics.Role.PANE,
    opacityOverride: Int? = null,
    includeDarkTint: Boolean = true,
): Modifier = composed {
    val state = LocalGlassomBackdrop.current
    val density = LocalDensity.current
    var originInRoot by remember { mutableStateOf(Offset.Zero) }
    val rect = remember { RectF() }

    this
        .onGloballyPositioned { coords ->
            if (state != null) {
                originInRoot = coords.positionInRoot() - state.rootOrigin
            }
        }
        .drawBehind {
            if (state == null || !state.scene.isReady) return@drawBehind
            @Suppress("UNUSED_VARIABLE")
            val rev = state.sceneRevision
            val ox = originInRoot.x
            val oy = originInRoot.y
            rect.set(ox, oy, ox + size.width, oy + size.height)
            val radPx = if (radiusDp >= 500.dp) 0f else with(density) { radiusDp.toPx() }
            val op = opacityOverride ?: state.opacityPercent

            drawIntoCanvas { canvas ->
                val nc = canvas.nativeCanvas
                nc.save()
                // Translate back to backdrop root coordinates so GlassOptics samples exact pixels
                nc.translate(-ox, -oy)
                state.optics.draw(
                    nc,
                    rect,
                    radPx,
                    op,
                    role,
                    state.highContrast,
                    state.reduceTransparency,
                    !state.darkTheme,
                )
                if (includeDarkTint && role != GlassOptics.Role.SELECTION && role != GlassOptics.Role.KNOB) {
                    state.scene.drawReadabilityTint(nc, rect, radPx, op, state.highContrast)
                }
                nc.restore()
            }
        }
}

/** Official Top Bar (.xg-topbar): bold Display title + circular 44dp+ action buttons. */
@Composable
fun GlassomTopBar(
    title: String,
    modifier: Modifier = Modifier,
    leading: (@Composable () -> Unit)? = null,
    actions: @Composable RowScope.() -> Unit = {},
) {
    val palette = LocalGlassomPalette.current
    Row(
        modifier = modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(horizontal = GlassomTokens.SpacingDp.PAGE_PAD.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (leading != null) leading()
        Text(
            text = title,
            color = palette.pageInk,
            fontSize = GlassomTokens.TypographySp.DISPLAY.sp,
            fontWeight = FontWeight.ExtraBold,
            letterSpacing = (-1.1).sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Row(
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically,
            content = actions,
        )
    }
}

/** Official 1-level Glass Card (.xg-card): 24dp mobile / 28dp tablet radius, no nested glass boxes. */
@Composable
fun GlassomCard(
    modifier: Modifier = Modifier,
    compact: Boolean = true,
    contentPadding: PaddingValues = PaddingValues(GlassomTokens.SpacingDp.CARD_PAD.dp),
    content: @Composable ColumnScope.() -> Unit,
) {
    val radius = if (compact) GlassomTokens.RadiusDp.CARD_COMPACT.dp else GlassomTokens.RadiusDp.CARD.dp
    val shape = RoundedCornerShape(radius)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .glassomPane(radiusDp = radius, role = GlassOptics.Role.PANE)
            .clip(shape)
            .padding(contentPadding),
        verticalArrangement = Arrangement.spacedBy(GlassomTokens.SpacingDp.S3.dp),
        content = content,
    )
}

/** Official Capsule Hero Status Banner (.xg-hero). */
@Composable
fun GlassomHeroBanner(
    title: String,
    subtitle: String,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    badge: @Composable () -> Unit,
) {
    val palette = LocalGlassomPalette.current
    Row(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 92.dp)
            .glassomPane(radiusDp = GlassomTokens.RadiusDp.PILL.dp, role = GlassOptics.Role.PANE)
            .clip(CircleShape)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        badge()
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = title,
                color = palette.ink,
                fontSize = GlassomTokens.TypographySp.TITLE.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = subtitle,
                color = palette.muted,
                fontSize = GlassomTokens.TypographySp.CAPTION.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (actionLabel != null && onAction != null) {
            GlassomButton(text = actionLabel, onClick = onAction, variant = GlassomButtonVariant.Default)
        }
    }
}

enum class GlassomButtonVariant { Default, Primary, Ink, Ghost }

/**
 * Official Locked Pill Button (.xg-btn):
 * - Guaranteed >= 44.dp touch target and full capsule radius.
 * - Primary uses solid palette.progress (NEVER arbitrary blue linear gradients).
 */
@Composable
fun GlassomButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    variant: GlassomButtonVariant = GlassomButtonVariant.Default,
    fullWidth: Boolean = false,
    enabled: Boolean = true,
    leadingIcon: (@Composable () -> Unit)? = null,
) {
    val palette = LocalGlassomPalette.current
    val bgColor = when (variant) {
        GlassomButtonVariant.Primary -> palette.progress
        GlassomButtonVariant.Ink -> palette.ink
        GlassomButtonVariant.Default -> palette.tonal
        GlassomButtonVariant.Ghost -> Color.Transparent
    }
    val fgColor = when (variant) {
        GlassomButtonVariant.Primary -> if (palette.isDark) Color(0xFF041427) else Color.White
        GlassomButtonVariant.Ink -> if (palette.isDark) Color(0xFF07121E) else Color.White
        GlassomButtonVariant.Default, GlassomButtonVariant.Ghost -> palette.ink
    }
    val minH = GlassomTokens.SpacingDp.TOUCH_MIN.dp
    Row(
        modifier = modifier
            .then(if (fullWidth) Modifier.fillMaxWidth() else Modifier)
            .defaultMinSize(minWidth = minH, minHeight = minH)
            .clip(CircleShape)
            .background(if (enabled) bgColor else bgColor.copy(alpha = 0.45f))
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(horizontal = 20.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CompositionLocalProvider(LocalContentColor provides fgColor) {
            if (leadingIcon != null) leadingIcon()
            Text(
                text = text,
                color = fgColor,
                fontSize = 15.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** Official Circular Icon Button (.xg-icon-btn): 44dp+ disk with real AGSL spherical refraction. */
@Composable
fun GlassomIconButton(
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    size: Dp = GlassomTokens.SpacingDp.TOUCH_MIN.dp,
    glassSurface: Boolean = true,
    icon: @Composable () -> Unit,
) {
    val palette = LocalGlassomPalette.current
    val safeSize = if (size < GlassomTokens.SpacingDp.TOUCH_MIN.dp) GlassomTokens.SpacingDp.TOUCH_MIN.dp else size
    Box(
        modifier = modifier
            .size(safeSize)
            .then(
                if (glassSurface) Modifier.glassomPane(radiusDp = GlassomTokens.RadiusDp.PILL.dp, role = GlassOptics.Role.PANE)
                else Modifier.background(palette.tonal, CircleShape)
            )
            .clip(CircleShape)
            .semantics { this.contentDescription = contentDescription; this.role = Role.Button }
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        CompositionLocalProvider(LocalContentColor provides palette.ink) { icon() }
    }
}

/**
 * Official Choice Pill for preset durations, repeat days, missions, or filters:
 * Enforces >= 44.dp touch target, solid palette.progress active state (no gradients),
 * and subtle palette.tonal inactive state (no harsh outline boxes).
 */
@Composable
fun GlassomChoicePill(
    text: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    circular: Boolean = false,
) {
    val palette = LocalGlassomPalette.current
    val minTouch = GlassomTokens.SpacingDp.TOUCH_MIN.dp
    val bg = if (selected) palette.progress else palette.tonal
    val fg = if (selected) (if (palette.isDark) Color(0xFF041427) else Color.White) else palette.ink
    Box(
        modifier = modifier
            .then(if (circular) Modifier.size(minTouch) else Modifier.defaultMinSize(minWidth = minTouch, minHeight = minTouch))
            .clip(CircleShape)
            .background(bg)
            .semantics { this.selected = selected; this.role = Role.Tab }
            .clickable(onClick = onClick)
            .padding(horizontal = if (circular) 0.dp else 16.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = text,
            color = fg,
            fontSize = 14.sp,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.SemiBold,
            maxLines = 1,
        )
    }
}

/** Official Segmented Control (.xg-segment): 44dp+ full capsule with smooth sliding selection pill. */
@Composable
fun GlassomSegment(
    options: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
    onGlassSurface: Boolean = false,
) {
    if (options.isEmpty()) return
    val palette = LocalGlassomPalette.current
    val safeIdx = selectedIndex.coerceIn(0, options.lastIndex)

    BoxWithConstraints(
        modifier = modifier
            .fillMaxWidth()
            .height(52.dp)
            .then(
                if (onGlassSurface) Modifier.glassomPane(radiusDp = GlassomTokens.RadiusDp.PILL.dp, role = GlassOptics.Role.PANE)
                else Modifier.background(palette.tonal, CircleShape)
            )
            .clip(CircleShape)
            .padding(4.dp),
    ) {
        val segW = maxWidth / options.size
        val indicatorX by animateDpAsState(
            targetValue = segW * safeIdx,
            animationSpec = spring(dampingRatio = 0.78f, stiffness = Spring.StiffnessMediumLow),
            label = "xg_seg_slide",
        )
        Box(
            modifier = Modifier
                .offset(x = indicatorX)
                .width(segW)
                .fillMaxHeight()
                .clip(CircleShape)
                .background(if (palette.isDark) palette.highlight else Color.White.copy(alpha = 0.78f)),
        )
        Row(modifier = Modifier.fillMaxSize()) {
            options.forEachIndexed { idx, label ->
                val isSel = idx == safeIdx
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .clip(CircleShape)
                        .semantics { selected = isSel; role = Role.Tab }
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = { onSelect(idx) },
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = label,
                        color = if (isSel) palette.accent else palette.ink,
                        fontSize = 15.sp,
                        fontWeight = if (isSel) FontWeight.Bold else FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

/** Official Floating Capsule Navigation Bar (.xg-nav): real Role.DOCK glass + sliding selection pill. */
@Composable
fun GlassomPillNav(
    items: List<Pair<String, @Composable () -> Unit>>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (items.isEmpty()) return
    val palette = LocalGlassomPalette.current
    val safeIdx = selectedIndex.coerceIn(0, items.lastIndex)

    BoxWithConstraints(
        modifier = modifier
            .navigationBarsPadding()
            .padding(horizontal = 16.dp, vertical = 12.dp)
            .fillMaxWidth()
            .height(64.dp)
            .glassomPane(radiusDp = GlassomTokens.RadiusDp.PILL.dp, role = GlassOptics.Role.DOCK)
            .clip(CircleShape)
            .padding(6.dp),
    ) {
        val tabW = maxWidth / items.size
        val indicatorX by animateDpAsState(
            targetValue = tabW * safeIdx,
            animationSpec = spring(dampingRatio = 0.76f, stiffness = Spring.StiffnessMediumLow),
            label = "xg_nav_slide",
        )
        Box(
            modifier = Modifier
                .offset(x = indicatorX)
                .width(tabW)
                .fillMaxHeight()
                .clip(CircleShape)
                .background(if (palette.isDark) palette.highlight else Color.White.copy(alpha = 0.62f)),
        )
        Row(modifier = Modifier.fillMaxSize()) {
            items.forEachIndexed { idx, (label, icon) ->
                val isSel = idx == safeIdx
                val fg = if (isSel) palette.accent else palette.ink
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .clip(CircleShape)
                        .semantics { selected = isSel; role = Role.Tab }
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = { onSelect(idx) },
                        ),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
                ) {
                    CompositionLocalProvider(LocalContentColor provides fg) { icon() }
                    Text(
                        text = label,
                        color = fg,
                        fontSize = 13.sp,
                        fontWeight = if (isSel) FontWeight.Bold else FontWeight.SemiBold,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

/** Official Quick Control Circular Tile (.xg-quick-btn + .xg-quick-tile). */
@Composable
fun GlassomQuickTile(
    label: String,
    status: String,
    active: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: @Composable () -> Unit,
) {
    val palette = LocalGlassomPalette.current
    Column(
        modifier = modifier
            .defaultMinSize(minWidth = 44.dp, minHeight = 44.dp)
            .clip(RoundedCornerShape(22.dp))
            .clickable(role = Role.Switch, onClick = onClick)
            .padding(vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        val activeBg = if (palette.isDark) Color.White else palette.accent
        val activeFg = if (palette.isDark) palette.accent else Color.White
        Box(
            modifier = Modifier
                .size(72.dp)
                .then(
                    if (active) Modifier.background(activeBg, CircleShape)
                    else Modifier.glassomPane(radiusDp = GlassomTokens.RadiusDp.PILL.dp, role = GlassOptics.Role.PANE)
                )
                .clip(CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            CompositionLocalProvider(LocalContentColor provides if (active) activeFg else palette.ink) {
                icon()
            }
        }
        Text(text = label, color = palette.pageInk, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1)
        Text(text = status, color = palette.muted, fontSize = 13.sp, maxLines = 1)
    }
}

/**
 * Official Glass Slider (.xg-opacity-bar / [GlassOptics.Role.KNOB]):
 * Renders the track into a dedicated BitmapShader and passes it through [GlassOptics.Role.KNOB]
 * so the progress bar visibly refracts and magnifies inside the moving glass thumb.
 */
@Composable
fun GlassomSlider(
    label: String,
    value: Float,
    onValueChange: (Float) -> Unit,
    modifier: Modifier = Modifier,
    valueRange: ClosedFloatingPointRange<Float> = 0f..100f,
    valueLabel: String = "${value.roundToInt()}%",
    glassBarContainer: Boolean = true,
) {
    val palette = LocalGlassomPalette.current
    val density = LocalDensity.current.density
    val knobOptics = remember(density) { GlassOptics(density) }
    val fraction = ((value - valueRange.start) / (valueRange.endInclusive - valueRange.start).coerceAtLeast(1e-5f))
        .coerceIn(0f, 1f)

    val rowMod = if (glassBarContainer) {
        modifier
            .fillMaxWidth()
            .height(54.dp)
            .glassomPane(radiusDp = GlassomTokens.RadiusDp.PILL.dp, role = GlassOptics.Role.PANE)
            .clip(CircleShape)
            .padding(horizontal = 18.dp)
    } else {
        modifier.fillMaxWidth().height(48.dp)
    }

    Row(
        modifier = rowMod,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(text = label, color = palette.ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        GlassomRefractiveTrack(
            fraction = fraction,
            progressColor = palette.progress,
            trackColor = palette.ink.copy(alpha = 0.22f),
            backdropColor = if (palette.isDark) Color(0xFF15253E) else Color(0xFFE6EFFB),
            darkInk = !palette.isDark,
            knobOptics = knobOptics,
            onFractionChange = { f ->
                onValueChange(valueRange.start + f * (valueRange.endInclusive - valueRange.start))
            },
            modifier = Modifier.weight(1f).height(46.dp),
        )
        Text(
            text = valueLabel,
            color = palette.ink,
            fontSize = 15.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.defaultMinSize(minWidth = 42.dp),
        )
    }
}

@Composable
private fun GlassomRefractiveTrack(
    fraction: Float,
    progressColor: Color,
    trackColor: Color,
    backdropColor: Color,
    darkInk: Boolean,
    knobOptics: GlassOptics,
    onFractionChange: (Float) -> Unit,
    modifier: Modifier = Modifier,
) {
    val density = LocalDensity.current.density
    val state = LocalGlassomBackdrop.current
    val trackBmpHolder = remember { arrayOfNulls<Bitmap>(1) }
    val knobRect = remember { RectF() }
    val trackPaint = remember { AndroidPaint(AndroidPaint.ANTI_ALIAS_FLAG) }
    var trackOrigin by remember { mutableStateOf(Offset.Zero) }
    val srcRect = remember { android.graphics.Rect() }
    val dstRect = remember { RectF() }

    DisposableEffect(Unit) {
        onDispose { trackBmpHolder[0]?.recycle(); trackBmpHolder[0] = null }
    }

    Canvas(
        modifier = modifier
            .onGloballyPositioned { coords ->
                if (state != null) trackOrigin = coords.positionInRoot() - state.rootOrigin
            }
            .pointerInput(onFractionChange) {
                detectTapGestures { pos ->
                    val knobW = 48f * density
                    val span = (size.width - knobW).coerceAtLeast(1f)
                    onFractionChange(((pos.x - knobW * 0.5f) / span).coerceIn(0f, 1f))
                }
            }
            .pointerInput(onFractionChange) {
                detectHorizontalDragGestures { change, _ ->
                    change.consume()
                    val knobW = 48f * density
                    val span = (size.width - knobW).coerceAtLeast(1f)
                    onFractionChange(((change.position.x - knobW * 0.5f) / span).coerceIn(0f, 1f))
                }
            },
    ) {
        val w = size.width.roundToInt().coerceAtLeast(1)
        val h = size.height.roundToInt().coerceAtLeast(1)
        val knobW = 48f * density
        val knobH = 32f * density
        val trackH = 8f * density
        val cy = h * 0.5f
        val startX = knobW * 0.5f
        val endX = (w - knobW * 0.5f).coerceAtLeast(startX + 1f)
        val fillX = startX + (endX - startX) * fraction

        // 1. Draw live backdrop slice + track onto offscreen bitmap so Role.KNOB refracts both smoothly
        var bmp = trackBmpHolder[0]
        if (bmp == null || bmp.width != w || bmp.height != h) {
            bmp?.recycle()
            bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            trackBmpHolder[0] = bmp
        }
        val tc = AndroidCanvas(bmp)
        val bgBmp = state?.scene?.backdropBitmap
        if (bgBmp != null && !bgBmp.isRecycled) {
            val ox = trackOrigin.x.roundToInt().coerceIn(0, (bgBmp.width - 1).coerceAtLeast(0))
            val oy = trackOrigin.y.roundToInt().coerceIn(0, (bgBmp.height - 1).coerceAtLeast(0))
            srcRect.set(ox, oy, (ox + w).coerceAtMost(bgBmp.width), (oy + h).coerceAtMost(bgBmp.height))
            dstRect.set(0f, 0f, w.toFloat(), h.toFloat())
            tc.drawBitmap(bgBmp, srcRect, dstRect, null)
        } else {
            tc.drawColor(backdropColor.toArgb())
        }
        trackPaint.color = trackColor.toArgb()
        tc.drawRoundRect(startX, cy - trackH * 0.5f, endX, cy + trackH * 0.5f, trackH * 0.5f, trackH * 0.5f, trackPaint)
        trackPaint.color = progressColor.toArgb()
        tc.drawRoundRect(startX, cy - trackH * 0.5f, fillX.coerceAtLeast(startX + trackH), cy + trackH * 0.5f, trackH * 0.5f, trackH * 0.5f, trackPaint)

        val shader = BitmapShader(bmp, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
        if (Build.VERSION.SDK_INT >= 33) shader.setFilterMode(BitmapShader.FILTER_MODE_LINEAR)
        knobOptics.setScene(shader, shader, shader)

        // 2. Paint clean track on main canvas, then refractive Role.KNOB lens on top
        drawIntoCanvas { canvas ->
            val nc = canvas.nativeCanvas
            trackPaint.color = trackColor.toArgb()
            nc.drawRoundRect(startX, cy - trackH * 0.5f, endX, cy + trackH * 0.5f, trackH * 0.5f, trackH * 0.5f, trackPaint)
            trackPaint.color = progressColor.toArgb()
            nc.drawRoundRect(startX, cy - trackH * 0.5f, fillX.coerceAtLeast(startX + trackH), cy + trackH * 0.5f, trackH * 0.5f, trackH * 0.5f, trackPaint)

            val kx = (fillX - knobW * 0.5f).coerceIn(0f, (w - knobW).coerceAtLeast(0f))
            knobRect.set(kx, cy - knobH * 0.5f, kx + knobW, cy + knobH * 0.5f)
            knobOptics.draw(
                nc,
                knobRect,
                0f,
                state?.opacityPercent ?: GlassomTokens.Optics.APP_OPACITY,
                GlassOptics.Role.KNOB,
                state?.highContrast ?: false,
                state?.reduceTransparency ?: false,
                darkInk,
            )
        }
    }
}

/** Official Glass Switch ([data-xg-switch]): 62x44dp touch area, palette.progress fill (no hardcoded blue). */
@Composable
fun GlassomSwitch(
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    val palette = LocalGlassomPalette.current
    val pos by animateFloatAsState(
        targetValue = if (checked) 1f else 0f,
        animationSpec = spring(dampingRatio = 0.72f, stiffness = Spring.StiffnessMedium),
        label = "xg_switch",
    )
    Box(
        modifier = modifier
            .size(width = 62.dp, height = GlassomTokens.SpacingDp.TOUCH_MIN.dp)
            .clip(CircleShape)
            .semantics { role = Role.Switch; selected = checked }
            .clickable(onClick = { onCheckedChange(!checked) }),
        contentAlignment = Alignment.CenterStart,
    ) {
        Box(
            modifier = Modifier
                .align(Alignment.Center)
                .size(width = 49.dp, height = 22.dp)
                .clip(CircleShape)
                .background(if (checked) palette.progress else Color(0xFF8291A5)),
        )
        Box(
            modifier = Modifier
                .offset { IntOffset((pos * 25.dp.toPx()).roundToInt(), 0) }
                .size(width = 37.dp, height = 30.dp)
                .clip(CircleShape)
                .background(Color.White.copy(alpha = 0.94f)),
        )
    }
}

/** Official Pill Text Input (.xg-input-pill): 999dp capsule, >= 48dp height, no harsh square borders. */
@Composable
fun GlassomInputPill(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    onGlassSurface: Boolean = true,
    trailing: (@Composable () -> Unit)? = null,
) {
    val palette = LocalGlassomPalette.current
    Row(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .then(
                if (onGlassSurface) Modifier.glassomPane(radiusDp = GlassomTokens.RadiusDp.PILL.dp, role = GlassOptics.Role.PANE)
                else Modifier.background(palette.tonal, CircleShape)
            )
            .clip(CircleShape)
            .padding(start = 20.dp, end = 8.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
            if (value.isEmpty()) {
                Text(text = placeholder, color = palette.muted.copy(alpha = 0.78f), fontSize = 15.sp, maxLines = 1)
            }
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                singleLine = true,
                textStyle = TextStyle(color = palette.ink, fontSize = 15.sp, fontWeight = FontWeight.Medium),
                cursorBrush = SolidColor(palette.progress),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (trailing != null) trailing()
    }
}

/**
 * Official Translucent Liquid-Glass Modal Sheet (.xg-sheet):
 * Renders inside [GlassomBackdrop] using [GlassOptics.Role.DOCK] + 32dp radius so the sheet
 * genuinely refracts the live scene instead of becoming an opaque white Android dialog.
 */
@Composable
fun GlassomSheet(
    visible: Boolean,
    title: String,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    closeIcon: @Composable () -> Unit = { Text("✕", fontSize = 18.sp, fontWeight = FontWeight.Bold) },
    content: @Composable ColumnScope.() -> Unit,
) {
    val palette = LocalGlassomPalette.current
    AnimatedVisibility(
        visible = visible,
        enter = fadeIn() + slideInVertically(initialOffsetY = { it / 6 }),
        exit = fadeOut() + slideOutVertically(targetOffsetY = { it / 6 }),
        modifier = modifier.fillMaxSize(),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color(GlassomTokens.Scrim.SHEET_BACKDROP))
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = onDismiss,
                )
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 16.dp, vertical = 20.dp),
            contentAlignment = Alignment.Center,
        ) {
            val radius = GlassomTokens.RadiusDp.SHEET.dp
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = {},
                    )
                    .glassomPane(radiusDp = radius, role = GlassOptics.Role.DOCK)
                    .clip(RoundedCornerShape(radius))
                    .padding(GlassomTokens.SpacingDp.CARD_PAD.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        text = title,
                        color = palette.ink,
                        fontSize = GlassomTokens.TypographySp.TITLE.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    GlassomIconButton(
                        contentDescription = "닫기",
                        onClick = onDismiss,
                        glassSurface = false,
                        icon = closeIcon,
                    )
                }
                Box(modifier = Modifier.fillMaxWidth().height(1.dp).background(palette.border))
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                    content = content,
                )
            }
        }
    }
}

/** Official List Row (.xg-row): minHeight 56dp with 1dp palette.border divider. */
@Composable
fun GlassomRow(
    label: String,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    showDivider: Boolean = false,
    trailing: @Composable () -> Unit,
) {
    val palette = LocalGlassomPalette.current
    Column(modifier = modifier.fillMaxWidth()) {
        if (showDivider) {
            Box(modifier = Modifier.fillMaxWidth().height(1.dp).background(palette.border))
        }
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                Text(text = label, color = palette.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                if (subtitle != null) {
                    Text(text = subtitle, color = palette.muted, fontSize = 13.sp)
                }
            }
            trailing()
        }
    }
}

/** Official Progress Meter (.xg-meter): 10dp pill bar filled with solid palette.progress. */
@Composable
fun GlassomMeter(
    progress: Float,
    modifier: Modifier = Modifier,
) {
    val palette = LocalGlassomPalette.current
    val clamped = progress.coerceIn(0f, 1f)
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(10.dp)
            .clip(CircleShape)
            .background(palette.border),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth(clamped)
                .fillMaxHeight()
                .clip(CircleShape)
                .background(palette.progress),
        )
    }
}

enum class GlassomBadgeTone { Neutral, Accent, Success, Warning, Danger }

/** Official Status Badge (.xg-badge). */
@Composable
fun GlassomBadge(
    text: String,
    modifier: Modifier = Modifier,
    tone: GlassomBadgeTone = GlassomBadgeTone.Neutral,
) {
    val palette = LocalGlassomPalette.current
    val fg = when (tone) {
        GlassomBadgeTone.Accent -> palette.accent
        GlassomBadgeTone.Success -> palette.success
        GlassomBadgeTone.Warning -> palette.warning
        GlassomBadgeTone.Danger -> palette.danger
        GlassomBadgeTone.Neutral -> palette.ink
    }
    Box(
        modifier = modifier
            .clip(CircleShape)
            .background(palette.tonal)
            .padding(horizontal = 12.dp, vertical = 5.dp),
    ) {
        Text(text = text, color = fg, fontSize = 13.sp, fontWeight = FontWeight.Bold)
    }
}
