package com.badie.app.features.tour

import androidx.activity.compose.BackHandler
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.badie.app.design.AppTheme
import com.badie.app.design.BrutalButton
import com.badie.app.design.ButtonKind
import com.badie.app.design.LightColors
import com.badie.app.design.Sym
import com.badie.app.design.Symbol
import com.badie.app.design.TagPill
import com.badie.app.design.pressable
import com.badie.app.design.card
import com.badie.app.design.reduceMotion
import com.badie.app.design.rememberHaptics
import com.badie.app.design.sticker
import com.badie.app.l10n.tr
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

// 深色模式也用深底浅字：一眼看得出不是 App 里的按钮
private val TipInk = LightColors.ink
private val TipText = LightColors.canvas

/** 遮罩：墨色 62% */
val TourScrim = LightColors.ink.copy(alpha = 0.62f)

/** 主界面上的几步（菜单里那三步画在菜单里，见 [TourMenuLayer]）。[visible]：在发现页、上面没有别的弹层 */
@Composable
fun TourOverlay(visible: Boolean) {
    val step = Tour.step?.takeIf { visible && !it.inMenu }
    BackHandler(step != null) { Tour.end() }
    Crossfade(step, Modifier.fillMaxSize(), label = "tour") { current ->
        Box(Modifier.fillMaxSize()) {
            when (current) {
                TourStep.Welcome -> TourLayer(null, 0.dp) { WelcomeCard() }
                TourStep.Swipe -> SwipeStep()
                TourStep.Plus -> TourLayer(Tour.targets[TourStep.Plus], 35.dp, passThrough = true) {
                    TipBox(progress(2, tr("约球")), tr("约球、建球群、办比赛，都从这里开始。"), footer = tr("点加号继续。"))
                }
                TourStep.Finish -> TourLayer(Tour.targets[TourStep.Finish], 20.dp) {
                    TipBox(null, tr("就这些。以后想再看，在“我的”里找“新手引导”。")) {
                        BrutalButton(tr("开始找球友"), { Tour.end() })
                    }
                }
                else -> Unit
            }
            // 欢迎和最后一步不需要跳过
            if (current == TourStep.Swipe || current == TourStep.Plus) {
                SkipButton({ Tour.end() }, Modifier.align(Alignment.TopEnd).statusBarsPadding().padding(top = AppTheme.Spacing.sm, end = AppTheme.Spacing.lg))
            }
        }
    }
}

/**
 * “约一场”菜单里的三步：亮出那一行。点击由菜单自己判断（[Tour.tapMenu]），这里不拦，菜单还能下滑关掉。
 * [onSkip]：结束引导并关菜单
 */
@Composable
fun BoxScope.TourMenuLayer(onSkip: () -> Unit) {
    val step = Tour.step?.takeIf { it.inMenu }
    Crossfade(step, Modifier.matchParentSize(), label = "tourMenu") { current ->
        if (current == null) return@Crossfade
        val (tip, text) = when (current) {
            TourStep.QuickMatch -> progress(2, tr("约球")) to tr("选好哪天、几点和球馆，有人对得上会通知你。")
            TourStep.Groups -> progress(3, tr("球群")) to tr("每周固定时间打的局，在这里建群。成员自己报名每一场，满了排候补。")
            else -> progress(4, tr("比赛")) to tr("办循环赛或淘汰赛。录完比分，积分榜和下一场自动更新。")
        }
        TourLayer(Tour.targets[current], 24.dp, blocks = false) {
            TipBox(tip, text, footer = tr("点亮起来的那一项继续。"))
        }
        MenuSkip(onSkip)
    }
}

/** 右上角的“跳过”：墨色胶囊、浅色字 */
@Composable
private fun SkipButton(onSkip: () -> Unit, modifier: Modifier = Modifier) {
    Box(
        modifier
            .defaultMinSize(minHeight = 44.dp)
            .pressable(onClick = onSkip)
            .background(TipInk, CircleShape)
            .padding(horizontal = AppTheme.Spacing.lg),
        contentAlignment = Alignment.Center,
    ) {
        Text(tr("跳过"), style = AppTheme.Typography.subheadlineBold, color = TipText)
    }
}

/** 菜单是单独的窗口，盖在主界面上面：跳过用一个小弹窗放到屏幕右上角（状态栏下面） */
@Composable
private fun MenuSkip(onSkip: () -> Unit) {
    val density = LocalDensity.current
    val top = WindowInsets.statusBars.getTop(density) + with(density) { AppTheme.Spacing.sm.roundToPx() }
    val margin = with(density) { AppTheme.Spacing.lg.roundToPx() }
    val position = remember(top, margin) {
        object : PopupPositionProvider {
            override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection, popupContentSize: IntSize) =
                IntOffset(windowSize.width - popupContentSize.width - margin, top)
        }
    }
    Popup(popupPositionProvider = position) { SkipButton(onSkip) }
}

/** 进度行：数字原样拼，后面是这一部分的名字 */
private fun progress(index: Int, name: String) = "$index / 4 · $name"

/**
 * 暗下来的一层，挖个洞亮出 [hole]（窗口坐标，还没拿到就不挖），洞外一圈黄绿描边；提示框放在洞的上方或下方，哪边地方大放哪边。
 * [blocks] 拦下洞外的点击；[passThrough] 洞里的点击交给下面真的按钮
 */
@Composable
private fun TourLayer(
    hole: Rect?,
    radius: Dp,
    modifier: Modifier = Modifier.fillMaxSize(),
    cut: Boolean = true,
    blocks: Boolean = true,
    passThrough: Boolean = false,
    tip: @Composable () -> Unit,
) {
    var origin by remember { mutableStateOf(Offset.Zero) }
    val pad = with(LocalDensity.current) { 4.dp.toPx() }
    val local = hole?.translate(-origin)?.inflate(pad)
    val lime = AppTheme.colors.lime
    Box(modifier.onGloballyPositioned { origin = it.positionInWindow() }) {
        Canvas(Modifier.matchParentSize()) {
            val corner = CornerRadius(radius.toPx())
            val path = Path().apply {
                fillType = PathFillType.EvenOdd
                addRect(Rect(Offset.Zero, size))
                if (local != null && cut) addRoundRect(RoundRect(local, corner))
            }
            drawPath(path, TourScrim)
            if (local != null && cut) {
                val w = 3.dp.toPx()
                drawRoundRect(
                    lime, local.topLeft - Offset(w / 2, w / 2), Size(local.width + w, local.height + w),
                    CornerRadius(radius.toPx() + w / 2), style = Stroke(w),
                )
            }
        }
        if (blocks) Blockers(if (passThrough) local else null)
        TipPlacement(local, tip)
    }
}

/** 拦下点击的几块：没有洞就整屏；有洞就洞的上、下、左、右四块 */
@Composable
private fun BoxScope.Blockers(hole: Rect?) {
    val block = Modifier.pointerInput(Unit) {
        awaitPointerEventScope {
            while (true) awaitPointerEvent().changes.forEach { it.consume() }
        }
    }
    Layout({ repeat(if (hole == null) 1 else 4) { Box(block) } }, Modifier.matchParentSize()) { measurables, constraints ->
        val w = constraints.maxWidth
        val h = constraints.maxHeight
        val boxes = if (hole == null) {
            listOf(IntRect(0, 0, w, h))
        } else {
            val l = hole.left.roundToInt().coerceIn(0, w)
            val r = hole.right.roundToInt().coerceIn(l, w)
            val t = hole.top.roundToInt().coerceIn(0, h)
            val b = hole.bottom.roundToInt().coerceIn(t, h)
            listOf(
                IntRect(0, 0, w, t), IntRect(0, b, w, h),
                IntRect(0, t, l, b), IntRect(r, t, w, b),
            )
        }
        val placeables = measurables.zip(boxes).map { (m, box) -> m.measure(Constraints.fixed(box.width, box.height)) to box }
        layout(w, h) { placeables.forEach { (p, box) -> p.place(box.left, box.top) } }
    }
}

/** 提示框左右离屏幕边 16，放在洞的上方或下方；没有洞就居中 */
@Composable
private fun BoxScope.TipPlacement(hole: Rect?, tip: @Composable () -> Unit) {
    Layout(tip, Modifier.matchParentSize()) { measurables, constraints ->
        val margin = 16.dp.roundToPx()
        val gap = 14.dp.roundToPx()
        val width = max(0, constraints.maxWidth - margin * 2)
        val placeable = measurables.first().measure(Constraints(minWidth = width, maxWidth = width, maxHeight = constraints.maxHeight))
        val h = constraints.maxHeight
        val y = when {
            hole == null -> (h - placeable.height) / 2
            h - hole.bottom >= hole.top -> hole.bottom.roundToInt() + gap
            else -> hole.top.roundToInt() - gap - placeable.height
        }
        layout(constraints.maxWidth, h) { placeable.place(margin, y.coerceIn(0, max(0, h - placeable.height))) }
    }
}

/** 提示框：墨色底、米白字、黄绿虚线边，进度行在最上面 */
@Composable
private fun TipBox(
    progress: String?,
    text: String,
    footer: String? = null,
    action: (@Composable () -> Unit)? = null,
) {
    val lime = AppTheme.colors.lime
    Column(
        Modifier
            .background(TipInk, RoundedCornerShape(16.dp))
            .drawBehind {
                val w = 2.dp.toPx()
                drawRoundRect(
                    lime, Offset(w / 2, w / 2), Size(size.width - w, size.height - w), CornerRadius(16.dp.toPx() - w / 2),
                    style = Stroke(w, pathEffect = PathEffect.dashPathEffect(floatArrayOf(7.dp.toPx(), 5.dp.toPx()))),
                )
            }
            .padding(AppTheme.Spacing.lg),
        verticalArrangement = Arrangement.spacedBy(AppTheme.Spacing.sm),
    ) {
        if (progress != null) Text(progress, style = AppTheme.Typography.footnoteBold, color = lime)
        Text(text, style = AppTheme.Typography.headline, color = TipText)
        if (footer != null) Text(footer, style = AppTheme.Typography.footnote, color = TipText.copy(alpha = 0.7f))
        action?.invoke()
    }
}

/** 第一步：整屏暗下来，中间一张卡问要不要看 */
@Composable
private fun WelcomeCard() {
    Column(Modifier.card(radius = AppTheme.Radius.xl, padding = AppTheme.Spacing.xl), verticalArrangement = Arrangement.spacedBy(AppTheme.Spacing.md)) {
        Text(tr("带你看一遍怎么用，大约半分钟。"), style = AppTheme.Typography.title3, color = AppTheme.colors.ink)
        Spacer(Modifier.size(AppTheme.Spacing.xs))
        BrutalButton(tr("开始"), { Tour.step = TourStep.Swipe })
        BrutalButton(tr("跳过"), { Tour.end() }, kind = ButtonKind.Secondary)
    }
}

/** 滑卡这一步：引导自己画的一张示例卡（不是发现页真的卡，不调后端），左右滑过一半就飞走 */
@Composable
private fun SwipeStep() {
    Box(Modifier.fillMaxSize()) {
        TourLayer(Tour.targets[TourStep.Swipe], AppTheme.Radius.lg, cut = false) {
            TipBox(progress(1, tr("附近")), tr("右滑约 TA，左滑跳过。试着滑一下这张示例卡。"))
        }
        Column(Modifier.fillMaxSize()) {
            Spacer(Modifier.fillMaxHeight(0.16f))
            SampleCard()
        }
    }
}

@Composable
private fun SampleCard() {
    val colors = AppTheme.colors
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val still = reduceMotion()
    val offset = remember { Animatable(0f) }
    var width by remember { mutableFloatStateOf(1f) }
    var gone by remember { mutableStateOf(false) }
    val likeLabel = tr("约 TA")
    val skipLabel = tr("跳过")

    fun swiped(right: Boolean) {
        if (gone) return
        gone = true
        haptics.selection()
        if (still) {
            Tour.step = TourStep.Plus
            return
        }
        scope.launch {
            offset.animateTo(if (right) width * 1.6f else -width * 1.6f, tween(260))
            Tour.step = TourStep.Plus
        }
    }

    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = AppTheme.Spacing.screen)
            .tourTarget(TourStep.Swipe)
            .onSizeChanged { width = max(1, it.width).toFloat() }
            .graphicsLayer {
                translationX = offset.value
                rotationZ = offset.value / width * 10f
            }
            .pointerInput(Unit) {
                detectHorizontalDragGestures(
                    onDragEnd = {
                        if (abs(offset.value) > width * 0.3f) swiped(offset.value > 0) else scope.launch { offset.animateTo(0f) }
                    },
                    onDragCancel = { scope.launch { offset.animateTo(0f) } },
                ) { change, amount ->
                    change.consume()
                    scope.launch { offset.snapTo(offset.value + amount) }
                }
            }
            // 读屏：两个动作，和左右滑一样
            .semantics(mergeDescendants = true) {
                customActions = listOf(
                    CustomAccessibilityAction(likeLabel) { swiped(true); true },
                    CustomAccessibilityAction(skipLabel) { swiped(false); true },
                )
            }
            // 外圈黄绿描边，跟着卡走
            .drawBehind {
                val w = 3.dp.toPx()
                val inset = 4.dp.toPx() + w / 2
                drawRoundRect(
                    colors.lime, Offset(-inset, -inset), Size(size.width + inset * 2, size.height + inset * 2),
                    CornerRadius(AppTheme.Radius.lg.toPx() + inset), style = Stroke(w),
                )
            }
            .sticker(colors.surface)
            .padding(AppTheme.Spacing.lg),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(AppTheme.Spacing.lg),
    ) {
        Box(Modifier.size(64.dp).sticker(colors.peach, radius = AppTheme.Radius.md, shadow = AppTheme.Elevation.none), contentAlignment = Alignment.Center) {
            Symbol(Sym.figureBadminton, size = 30, tint = colors.onAccent)
        }
        Column(verticalArrangement = Arrangement.spacedBy(AppTheme.Spacing.xs)) {
            Text("Alex", style = AppTheme.Typography.headline, color = colors.ink)
            Text("${tr("周六")} · ${tr("上午")} · ${tr("双打")}", style = AppTheme.Typography.footnoteBold, color = colors.inkSecondary)
        }
        Spacer(Modifier.weight(1f))
        TagPill(tr("示例"), Modifier.align(Alignment.Top), fill = colors.butter)
    }
}
