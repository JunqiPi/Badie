package com.badie.app.design

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.core.content.edit
import com.badie.app.l10n.tr

/**
 * 第一次用到某个功能时的一句提示。对应 iPhone 的 DesignSystem/TipBanner.swift，名字一样。
 * 看过（点了“知道了”，或者做过那件事、调了 [Tips.done]）就记在这台设备上，不再出现。
 */
enum class Tip(val key: String) {
    DiscoverSwipe("discoverSwipe"), DiscoverTime("discoverTime"), DiscoverDay("discoverDay"),
    MatchSetup("matchSetup"), MatchWaiting("matchWaiting"), MatchOffer("matchOffer"),
    GroupsWhat("groupsWhat"), GroupJoin("groupJoin"), GroupWaitlist("groupWaitlist"), GroupShare("groupShare"),
    NightRun("nightRun"), NightPay("nightPay"),
    TournamentFormat("tournamentFormat"), TournamentQR("tournamentQR"), TournamentScore("tournamentScore"),
}

object Tips {
    private var prefs: SharedPreferences? = null
    private val seen = mutableStateMapOf<Tip, Boolean>()

    /** App 启动时调一次。没调（比如截图测试）就当全都看过，不出提示 */
    fun init(context: Context) {
        val p = context.getSharedPreferences("tips", Context.MODE_PRIVATE)
        prefs = p
        Tip.entries.forEach { seen[it] = p.getBoolean(it.key, false) }
    }

    fun isDone(tip: Tip): Boolean = seen[tip] ?: true

    fun done(tip: Tip) {
        if (isDone(tip)) return
        seen[tip] = true
        prefs?.edit { putBoolean(tip.key, true) }
    }
}

/**
 * 一句话的横幅，右边一个“知道了”。
 * 同一页有几条时用 [after] 排队：前一条在这次打开页面之前就看过了，这一条才出现。每次打开最多出一条新的。
 */
@Composable
fun TipBanner(tip: Tip, text: String, modifier: Modifier = Modifier, after: Tip? = null) {
    val ready = remember { after == null || Tips.isDone(after) }
    if (!ready || Tips.isDone(tip)) return
    NoticeBanner(Sym.infoCircleFill, text, modifier, actionTitle = tr("知道了"), action = { Tips.done(tip) })
}
