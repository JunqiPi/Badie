import SwiftUI

/// 主框架：四个标签页各自一条导航栈 + 悬浮标签栏 + 中间“+”创建按钮
struct MainTabView: View {
    @EnvironmentObject private var appState: AppState
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var matchManager: MatchManager
    @EnvironmentObject private var messageManager: MessageManager
    @EnvironmentObject private var friendManager: FriendManager
    @EnvironmentObject private var surveyManager: SurveyManager
    @EnvironmentObject private var roomManager: RoomManager
    @EnvironmentObject private var locationManager: LocationManager
    @EnvironmentObject private var inboxManager: InboxManager
    @EnvironmentObject private var tour: Tour
    @Environment(\.scenePhase) private var scenePhase

    @State private var pendingCreateAction: CreateAction?
    /// 正在弹的重要通知，和这次打开 App 已经弹过的（划掉不算看过，下次打开再弹）
    @State private var urgentItems: [InboxItem] = []
    @State private var urgentShown: Set<String> = []

    var body: some View {
        ZStack(alignment: .bottom) {
            ForEach(MainTab.allCases) { tab in
                NavigationStack(path: router.binding(for: tab)) {
                    rootView(for: tab)
                        .screenChrome()
                        .navigationDestination(for: Route.self) { route in
                            RouteDestination(route: route)
                                .screenChrome()
                        }
                }
                .opacity(router.selectedTab == tab ? 1 : 0)
                .allowsHitTesting(router.selectedTab == tab)
                .accessibilityHidden(router.selectedTab != tab)
            }

            if router.isTabBarVisible {
                FloatingTabBar(badges: badges) {
                    router.isCreateMenuPresented = true
                }
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(AppTheme.Motion.standard, value: router.isTabBarVisible)
        .ignoresSafeArea(.keyboard, edges: .bottom)
        // 新手引导：主界面上的几步（菜单里的三步在 CreateMenuSheet 里）
        .overlayPreferenceValue(TourTargetKey.self) { targets in
            TourOverlay(steps: [.welcome, .swipe, .plus, .finish], targets: targets)
        }
        .onChange(of: tourCanWelcome, initial: true) { _, ready in
            if ready { tour.welcomeIfNeeded() }
        }
        // 点了加号、菜单打开：进菜单里的三步；菜单被划掉：退回加号
        .onChange(of: router.isCreateMenuPresented) { _, shown in
            if shown, tour.step == .plus {
                tour.go(.quickMatch)
            } else if !shown, tour.step?.isInMenu == true {
                tour.go(.plus)
            }
        }
        .sheet(isPresented: $router.isCreateMenuPresented, onDismiss: runPendingCreateAction) {
            CreateMenuSheet { action in
                pendingCreateAction = action
                router.isCreateMenuPresented = false
            }
            .presentationDetents([.height(616)])
            .presentationDragIndicator(.visible)
            .presentationCornerRadius(28)
        }
        // 点了“修改请求”又没改就关掉：下次发新请求时不再停在“正在修改”
        .sheet(isPresented: $router.isMatchSetupPresented, onDismiss: { matchManager.draft.replacingTicketId = nil }) {
            MatchSetupView()
                .showsToasts()
                .presentationDragIndicator(.visible)
                .presentationCornerRadius(28)
        }
        .fullScreenCover(isPresented: $matchManager.isFlowPresented) {
            MatchFlowView()
                .showsToasts()
        }
        // 全屏的匹配流程里点了私信、看球局等：先关掉它，新页面才看得见
        .onChange(of: router.navigations) { _, _ in
            if matchManager.isFlowPresented { matchManager.isFlowPresented = false }
        }
        // 以前注册、还没选定级用的性别：先补上（男女等级分开算，匹配要用）
        .fullScreenCover(isPresented: .constant(appState.isRemote && appState.currentUser?.gender == .unspecified)) {
            GenderPromptView()
        }
        .sheet(isPresented: Binding(get: { !urgentItems.isEmpty }, set: { if !$0 { urgentItems = [] } })) {
            UrgentNoticeSheet(items: urgentItems) { item in
                urgentItems = []
                InboxNavigator(router: router, inboxManager: inboxManager, roomManager: roomManager, surveyManager: surveyManager,
                               appState: appState, matchManager: matchManager).open(item)
            } onDone: {
                urgentItems.forEach { inboxManager.markRead($0) }
                urgentItems = []
            }
            .presentationDetents([.medium, .large])
            .presentationDragIndicator(.visible)
            .presentationCornerRadius(28)
        }
        .onChange(of: inboxManager.items) { _, _ in showUrgent() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                urgentShown = []
                showUrgent()
            }
        }
        // 新记了一次爽约：说明会怎样、可以申诉
        .sheet(isPresented: $appState.showsStrikes) {
            StrikesSheet()
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
                .presentationCornerRadius(28)
        }
        .sheet(item: $appState.presentedPlayer) { item in
            PlayerProfileSheet(userId: item.id)
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
                .presentationCornerRadius(28)
        }
        .onChange(of: matchManager.notice) { _, notice in
            // 请求在后台有进展（约成了 / 等你确认）
            guard let notice else { return }
            appState.showToast(notice, style: .success)
            matchManager.notice = nil
        }
        .onChange(of: roomManager.startedGameId) { _, gameId in
            guard let gameId else { return }
            appState.showToast(String(localized: "球局已开始组队，查看详情"), style: .success)
            router.show(.game(id: gameId), in: .games)
            roomManager.startedGameId = nil
        }
        .onChange(of: roomManager.notice) { _, notice in
            guard let notice else { return }
            appState.showToast(notice)
            roomManager.notice = nil
        }
        .onChange(of: locationManager.preferences.travelRadiusKm) { _, radius in
            roomManager.radiusKm = radius
            roomManager.reload()
        }
        .onAppear {
            showUrgent()
            roomManager.radiusKm = locationManager.preferences.travelRadiusKm
            roomManager.reload()
        }
    }

    @ViewBuilder
    private func rootView(for tab: MainTab) -> some View {
        switch tab {
        case .home: DiscoverView()
        case .games: GamesView()
        case .messages: MessagesView()
        case .profile: ProfileView()
        }
    }

    /// 欢迎卡：在发现页的根页面、上面没有别的弹窗时才出
    private var tourCanWelcome: Bool {
        router.selectedTab == .home && router.isTabBarVisible
            && !router.isCreateMenuPresented && !router.isMatchSetupPresented && !matchManager.isFlowPresented
            && urgentItems.isEmpty && !appState.showsStrikes && appState.presentedPlayer == nil
            && !(appState.isRemote && appState.currentUser?.gender == .unspecified)
    }

    private var badges: [MainTab: Int] {
        [
            .games: surveyManager.pendingSurveys.count,
            .messages: messageManager.unreadCount + friendManager.incomingRequests.count
        ]
    }

    private func showUrgent() {
        let pending = inboxManager.items.filter { !$0.isRead && $0.kind.isUrgent && !urgentShown.contains($0.id) }
        guard !pending.isEmpty, urgentItems.isEmpty else { return }
        urgentShown.formUnion(pending.map(\.id))
        urgentItems = pending
    }

    private func runPendingCreateAction() {
        guard let action = pendingCreateAction else { return }
        pendingCreateAction = nil
        switch action {
        case .quickMatch:
            router.isMatchSetupPresented = true
        case .createRoom:
            router.open(.createRoom(nil, invitee: nil), in: .games)
        case .groups:
            router.open(.groups, in: .games)
        case .match:
            router.open(.createMatch(sessionId: nil), in: .games)
        case .joinRoom:
            router.open(.joinRoom(code: nil), in: .games)
        }
    }
}

// MARK: - 悬浮标签栏

struct FloatingTabBar: View {
    @EnvironmentObject private var router: Router
    let badges: [MainTab: Int]
    let onCreate: () -> Void

    var body: some View {
        HStack(spacing: 0) {
            tabButton(.home)
            tabButton(.games)
            createButton
            tabButton(.messages)
            tabButton(.profile)
        }
        .padding(.horizontal, AppTheme.Spacing.sm)
        .frame(height: 68)
        .sticker(AppTheme.Colors.surface, radius: 26, shadow: CGSize(width: 0, height: 4))
        .padding(.horizontal, AppTheme.Spacing.lg)
        .padding(.bottom, AppTheme.Spacing.sm)
        .background { scrim }
    }

    /// 标签栏后方实色铺到屏幕底边，上方渐隐，避免滚动内容从标签栏四周露出
    private var scrim: some View {
        AppTheme.Colors.canvas
            .ignoresSafeArea(edges: .bottom)
            .overlay(alignment: .top) {
                LinearGradient(colors: [AppTheme.Colors.canvas.opacity(0), AppTheme.Colors.canvas],
                               startPoint: .top, endPoint: .bottom)
                    .frame(height: 36)
                    .offset(y: -36)
                    .allowsHitTesting(false)
            }
            .accessibilityHidden(true)
    }

    private func tabButton(_ tab: MainTab) -> some View {
        let selected = router.selectedTab == tab
        return Button {
            Haptics.selection()
            router.select(tab)
        } label: {
            VStack(spacing: 3) {
                Image(systemName: selected ? tab.selectedIcon : tab.icon)
                    .font(.system(size: 20, weight: .semibold))
                    .overlay(alignment: .topTrailing) {
                        if let count = badges[tab], count > 0 {
                            CountBadge(count: count)
                                .offset(x: 12, y: -8)
                        }
                    }
                Text(tab.title)
                    .font(.system(size: 11, weight: .bold, design: .rounded))
                Circle()
                    .fill(selected ? AppTheme.Colors.ink : Color.clear)
                    .frame(width: 5, height: 5)
            }
            .foregroundStyle(selected ? AppTheme.Colors.ink : AppTheme.Colors.inkTertiary)
            .frame(maxWidth: .infinity, minHeight: 56)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressableStyle(scale: 0.9))
        .accessibilityLabel(tab.title)
        .accessibilityValue(badges[tab].map { $0 > 0 ? String(localized: "\($0) 条未处理") : "" } ?? "")
        .accessibilityAddTraits(selected ? [.isSelected, .isButton] : .isButton)
        // 新手引导最后一步亮出“我的”
        .tourTarget(tab == .profile ? .finish : nil)
    }

    private var createButton: some View {
        Button {
            Haptics.impact()
            onCreate()
        } label: {
            Image(systemName: "plus")
                .font(.system(size: 26, weight: .black))
                .foregroundStyle(AppTheme.Colors.onAccent)
                .frame(width: 62, height: 62)
                .background(Circle().fill(AppTheme.Colors.lime))
                .overlay(Circle().strokeBorder(AppTheme.Colors.stroke, lineWidth: AppTheme.Stroke.width))
                .background(Circle().fill(AppTheme.Colors.shadow).offset(y: 4))
        }
        .buttonStyle(PressableStyle(scale: 0.92))
        .tourTarget(.plus)
        .offset(y: -18)
        .frame(maxWidth: .infinity)
        .accessibilityLabel("约球")
        .accessibilityHint("快速匹配、发起球局或输入房间码")
    }
}

// MARK: - “+”创建菜单

enum CreateAction {
    case quickMatch, createRoom, groups, match, joinRoom
}

struct CreateMenuSheet: View {
    let onSelect: (CreateAction) -> Void

    @EnvironmentObject private var tour: Tour
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: AppTheme.Spacing.md) {
            Text("约一场")
                .font(AppTheme.Typography.title)
                .foregroundStyle(AppTheme.Colors.ink)
                .padding(.top, AppTheme.Spacing.xl)
            option(icon: "bolt.fill", tint: AppTheme.Colors.lime, title: String(localized: "快速匹配"), action: .quickMatch)
            option(icon: "sportscourt.fill", tint: AppTheme.Colors.peach, title: String(localized: "发起球局"), action: .createRoom)
            option(icon: "person.3.fill", tint: AppTheme.Colors.sky, title: String(localized: "固定局 · 球群"), action: .groups)
            option(icon: "trophy.fill", tint: AppTheme.Colors.butter, title: String(localized: "比赛 · 循环赛、淘汰赛"), action: .match)
            option(icon: "number", tint: AppTheme.Colors.lavender, title: String(localized: "输入房间码 / 群号"), action: .joinRoom)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, AppTheme.Spacing.screen)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(AppTheme.Colors.canvas.ignoresSafeArea())
        // 新手引导：菜单是单独弹出的一层，这三步的遮罩挂在这里
        .overlayPreferenceValue(TourTargetKey.self) { targets in
            TourOverlay(steps: [.quickMatch, .groups, .match], targets: targets)
        }
    }

    private func option(icon: String, tint: Color, title: String, action: CreateAction) -> some View {
        Button {
            Haptics.tap()
            // 引导中点亮着的那一行：不跳转，只进下一步；最后一行点完关掉菜单
            if tour.tapMenu(action) {
                if tour.step == .finish { dismiss() }
                return
            }
            onSelect(action)
        } label: {
            HStack(spacing: AppTheme.Spacing.lg) {
                IconTile(systemName: icon, fill: tint, size: 52)
                Text(title)
                    .font(AppTheme.Typography.headline)
                    .foregroundStyle(AppTheme.Colors.ink)
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(AppTheme.Colors.inkTertiary)
            }
            .padding(AppTheme.Spacing.lg)
            .sticker(AppTheme.Colors.surface, radius: AppTheme.Radius.lg)
        }
        .buttonStyle(PressableStyle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .tourTarget(Self.tourStep(for: action))
    }

    private static func tourStep(for action: CreateAction) -> TourStep? {
        switch action {
        case .quickMatch: return .quickMatch
        case .groups: return .groups
        case .match: return .match
        case .createRoom, .joinRoom: return nil
        }
    }
}
