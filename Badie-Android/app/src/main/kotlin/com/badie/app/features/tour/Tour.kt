package com.badie.app.features.tour

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.core.content.edit
import com.badie.app.shell.CreateAction

/** 新手引导的步骤，顺序固定 */
enum class TourStep {
    Welcome, Swipe, Plus, QuickMatch, Groups, Match, Finish;

    /** 在“约一场”菜单里的三步 */
    val inMenu: Boolean get() = this == QuickMatch || this == Groups || this == Match
}

/**
 * 新手引导：带着点一遍发现、加号、约一场菜单。
 * 看过（走完、跳过、跳过）记在这台设备上；进行到哪一步只放内存。
 */
object Tour {
    private const val DONE_KEY = "tour.done"
    private var prefs: SharedPreferences? = null

    /** 没初始化（截图测试）当看过，不出引导 */
    var isDone by mutableStateOf(true)
        private set
    var step by mutableStateOf<TourStep?>(null)

    /** 每一步要亮出来的东西在窗口里的位置 */
    val targets = mutableStateMapOf<TourStep, Rect>()

    /** App 打开时调一次（MainActivity） */
    fun init(context: Context) {
        val p = context.getSharedPreferences("settings", Context.MODE_PRIVATE)
        prefs = p
        isDone = p.getBoolean(DONE_KEY, false)
        step = null
    }

    /** “我的 › 新手引导”：不再问，直接从滑卡开始 */
    fun replay() {
        step = TourStep.Swipe
    }

    /** 走完、跳过、跳过 */
    fun end() {
        step = null
        isDone = true
        prefs?.edit { putBoolean(DONE_KEY, true) }
    }

    /** 菜单里点了一行：是亮着的那一行才往下走（不跳转）。走到最后一行返回 true，要关菜单 */
    fun tapMenu(action: CreateAction): Boolean {
        val (expected, next) = when (step) {
            TourStep.QuickMatch -> CreateAction.QuickMatch to TourStep.Groups
            TourStep.Groups -> CreateAction.Groups to TourStep.Match
            TourStep.Match -> CreateAction.Match to TourStep.Finish
            else -> return false
        }
        if (action != expected) return false
        step = next
        return next == TourStep.Finish
    }
}

/** 标在引导某一步要亮出来的东西上 */
fun Modifier.tourTarget(step: TourStep): Modifier = onGloballyPositioned {
    val bounds = it.boundsInWindow()
    if (Tour.targets[step] != bounds) Tour.targets[step] = bounds
}
