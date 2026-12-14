import SwiftUI

// MARK: - 新手引导：带着点一遍

enum TourStep {
    case welcome, swipe, plus, quickMatch, groups, match, finish

    /// 在“约一场”菜单里的三步
    var isInMenu: Bool { self == .quickMatch || self == .groups || self == .match }
}

/// 引导的状态：看过没有记在本机（tour.done），进行到哪一步只放内存
@MainActor
final class Tour: ObservableObject {
    static let doneKey = "tour.done"

    @Published private(set) var step: TourStep?

    private var isDone: Bool {
        get { UserDefaults.standard.bool(forKey: Self.doneKey) }
        set { UserDefaults.standard.set(newValue, forKey: Self.doneKey) }
    }

    /// 还没看过：出欢迎卡（调用方保证在发现页、上面没有别的弹窗）
    func welcomeIfNeeded() {
        guard step == nil, !isDone else { return }
        step = .welcome
    }

    /// 我的 › 新手引导：不再问，直接从滑卡开始
    func replay() { step = .swipe }

    func go(_ next: TourStep) { step = next }

    /// 跳过、跳过、走完：以后不再自动出现
    func end() {
        isDone = true
        step = nil
    }

    /// 退出登录等：只收起，不算看过
    func stop() { step = nil }

    /// 菜单里点了一行：是亮着的那一行就进下一步。返回 true 表示这次点击归引导，不跳转
    func tapMenu(_ action: CreateAction) -> Bool {
        guard let step, step.isInMenu else { return false }
        switch (step, action) {
        case (.quickMatch, .quickMatch): self.step = .groups
        case (.groups, .groups): self.step = .match
        case (.match, .match): self.step = .finish
        default: break
        }
        return true
    }
}

// MARK: - 目标的位置

/// 在目标上挂 `.tourTarget(.plus)`，遮罩按它的真实位置挖洞
struct TourTargetKey: PreferenceKey {
    static let defaultValue: [TourStep: Anchor<CGRect>] = [:]

    static func reduce(value: inout [TourStep: Anchor<CGRect>], nextValue: () -> [TourStep: Anchor<CGRect>]) {
        value.merge(nextValue()) { $1 }
    }
}

extension View {
    /// 我是第几步的目标（nil 表示不是）
    func tourTarget(_ step: TourStep?) -> some View {
        anchorPreference(key: TourTargetKey.self, value: .bounds) { (anchor: Anchor<CGRect>) -> [TourStep: Anchor<CGRect>] in
            guard let step else { return [:] }
            return [step: anchor]
        }
    }
}

// MARK: - 遮罩

/// 整屏暗下来，挖一个圆角洞亮出真的按钮，旁边一个提示框。
/// 主界面和“约一场”菜单（单独弹出的一层）各挂一个，`steps` 是这一层管的步骤
struct TourOverlay: View {
    let steps: Set<TourStep>
    let targets: [TourStep: Anchor<CGRect>]

    @EnvironmentObject private var tour: Tour

    /// 提示框深浅模式都用深底浅字，一眼看得出不是 App 里的按钮
    static let ink = Color(hex: 0x17140F)
    static let light = Color(hex: 0xF5F0E6)

    private var active: TourStep? {
        guard let step = tour.step, steps.contains(step) else { return nil }
        return step
    }

    var body: some View {
        GeometryReader { proxy in
            if let step = active {
                content(step, proxy: proxy)
                    .id(step)
                    .transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.25), value: tour.step)
        .allowsHitTesting(active != nil)
    }

    @ViewBuilder
    private func content(_ step: TourStep, proxy: GeometryProxy) -> some View {
        let size = proxy.size
        let inset = proxy.safeAreaInsets
        let hole = targets[step].map { proxy[$0].insetBy(dx: -6, dy: -6) }
        let radius = step == .plus ? (hole?.width ?? 0) / 2 : 22
        // 加号、菜单行：洞里的点击给真按钮；最后一步不穿透
        let passesThrough = step != .finish
        // 暗层铺满整屏（包括安全区），它的坐标从屏幕左上角算
        let dimHole = hole?.offsetBy(dx: inset.leading, dy: inset.top)

        ZStack(alignment: .topLeading) {
            TourDimShape(hole: dimHole, radius: radius)
                .fill(Self.ink.opacity(0.62), style: FillStyle(eoFill: true))
                .contentShape(TourDimShape(hole: passesThrough ? dimHole : nil, radius: radius), eoFill: true)
                .onTapGesture {}
                .ignoresSafeArea()
                .accessibilityHidden(true)

            if let hole {
                RoundedRectangle(cornerRadius: radius + 3, style: .continuous)
                    .strokeBorder(AppTheme.Colors.lime, lineWidth: 3)
                    .frame(width: hole.width + 6, height: hole.height + 6)
                    .offset(x: hole.minX - 3, y: hole.minY - 3)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }

            switch step {
            case .welcome:
                welcomeCard
                    .frame(width: size.width, height: size.height)
            case .swipe:
                VStack(spacing: AppTheme.Spacing.xl) {
                    TourSampleCard { tour.go(.plus) }
                        .padding(.horizontal, AppTheme.Spacing.sm)
                    tipBox(step)
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 16)
                .padding(.top, max(64, size.height * 0.1))
                .frame(width: size.width, height: size.height, alignment: .top)
            default:
                placedTip(step, hole: hole, size: size)
            }

            if step != .welcome && step != .finish {
                skipButton
                    .frame(width: size.width, alignment: .trailing)
            }
        }
        .frame(width: size.width, height: size.height, alignment: .topLeading)
    }

    /// 提示框放在洞的上方或下方，哪边地方大放哪边；还没拿到位置就放中间
    @ViewBuilder
    private func placedTip(_ step: TourStep, hole: CGRect?, size: CGSize) -> some View {
        VStack(spacing: 0) {
            if let hole {
                if hole.midY > size.height / 2 {
                    Spacer(minLength: 0)
                    tipBox(step)
                    Color.clear
                        .frame(height: max(0, size.height - hole.minY + 14))
                        .allowsHitTesting(false)
                } else {
                    Color.clear
                        .frame(height: max(0, hole.maxY + 14))
                        .allowsHitTesting(false)
                    tipBox(step)
                    Spacer(minLength: 0)
                }
            } else {
                Spacer(minLength: 0)
                tipBox(step)
                Spacer(minLength: 0)
            }
        }
        .padding(.horizontal, 16)
        .frame(width: size.width, height: size.height)
    }

    private var welcomeCard: some View {
        VStack(alignment: .leading, spacing: AppTheme.Spacing.lg) {
            Text("带你看一遍怎么用，大约半分钟。")
                .font(AppTheme.Typography.title3)
                .foregroundStyle(AppTheme.Colors.ink)
                .fixedSize(horizontal: false, vertical: true)
            Button("开始") { tour.go(.swipe) }
                .buttonStyle(.brutal(.primary))
            Button("跳过") { tour.end() }
                .buttonStyle(TextActionStyle())
                .frame(maxWidth: .infinity)
        }
        .card(AppTheme.Colors.surface, padding: AppTheme.Spacing.xl)
        .padding(.horizontal, AppTheme.Spacing.screen)
    }

    private func tipBox(_ step: TourStep) -> some View {
        VStack(alignment: .leading, spacing: AppTheme.Spacing.sm) {
            if let progress = progress(step) {
                Text(verbatim: progress)
                    .font(AppTheme.Typography.footnoteBold)
                    .foregroundStyle(AppTheme.Colors.lime)
            }
            Text(message(step))
                .font(AppTheme.Typography.bodyBold)
                .foregroundStyle(Self.light)
                .fixedSize(horizontal: false, vertical: true)
            if step == .plus {
                Text("点加号继续。")
                    .font(AppTheme.Typography.footnote)
                    .foregroundStyle(Self.light.opacity(0.75))
            } else if step.isInMenu {
                Text("点亮起来的那一项继续。")
                    .font(AppTheme.Typography.footnote)
                    .foregroundStyle(Self.light.opacity(0.75))
            }
            if step == .finish {
                Button("开始找球友") { tour.end() }
                    .buttonStyle(.brutal(.primary, size: .medium))
                    .padding(.top, AppTheme.Spacing.xs)
            }
        }
        .padding(AppTheme.Spacing.lg)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Self.ink))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(AppTheme.Colors.lime, style: StrokeStyle(lineWidth: 2, dash: [6, 4]))
        )
        .accessibilityElement(children: .contain)
    }

    private var skipButton: some View {
        Button("跳过") { tour.end() }
            .buttonStyle(.plain)
            .font(AppTheme.Typography.subheadlineBold)
            .foregroundStyle(Self.light)
            .padding(.horizontal, AppTheme.Spacing.lg)
            .frame(minHeight: 44)
            .background(Capsule().fill(Self.ink))
            .overlay(Capsule().strokeBorder(Self.light.opacity(0.4), lineWidth: 1.5))
            .padding(.top, AppTheme.Spacing.sm)
            .padding(.trailing, 16)
    }

    /// 进度行：数字原样拼，后面的名字用已有的字
    private func progress(_ step: TourStep) -> String? {
        switch step {
        case .swipe: return "1 / 4 · " + String(localized: "附近")
        case .plus, .quickMatch: return "2 / 4 · " + String(localized: "约球")
        case .groups: return "3 / 4 · " + String(localized: "球群")
        case .match: return "4 / 4 · " + String(localized: "比赛")
        case .welcome, .finish: return nil
        }
    }

    private func message(_ step: TourStep) -> LocalizedStringKey {
        switch step {
        case .welcome: return "带你看一遍怎么用，大约半分钟。"
        case .swipe: return "右滑约 TA，左滑跳过。试着滑一下这张示例卡。"
        case .plus: return "约球、建球群、办比赛，都从这里开始。"
        case .quickMatch: return "选好哪天、几点和球馆，有人对得上会通知你。"
        case .groups: return "每周固定时间打的局，在这里建群。成员自己报名每一场，满了排候补。"
        case .match: return "办循环赛或淘汰赛。录完比分，积分榜和下一场自动更新。"
        case .finish: return "就这些。以后想再看，在“我的”里找“新手引导”。"
        }
    }
}

/// 整屏的暗层，中间挖一个圆角洞（奇偶填充）
private struct TourDimShape: Shape {
    var hole: CGRect?
    var radius: CGFloat

    func path(in rect: CGRect) -> Path {
        var path = Path(rect)
        if let hole {
            path.addRoundedRect(in: hole, cornerSize: CGSize(width: radius, height: radius), style: .continuous)
        }
        return path
    }
}

// MARK: - 引导自己画的示例卡

/// 不是发现页真实的卡，不调后端；左右滑过线就飞走
private struct TourSampleCard: View {
    let onSwiped: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var drag: CGSize = .zero
    @State private var gone = false

    var body: some View {
        VStack(alignment: .leading, spacing: AppTheme.Spacing.md) {
            HStack(alignment: .top) {
                Text(verbatim: "A")
                    .font(AppTheme.Typography.title2)
                    .foregroundStyle(AppTheme.Colors.onAccent)
                    .frame(width: 64, height: 64)
                    .background(Circle().fill(AppTheme.Colors.lavender))
                    .overlay(Circle().strokeBorder(AppTheme.Colors.stroke, lineWidth: AppTheme.Stroke.width))
                Spacer(minLength: 0)
                TagPill(text: String(localized: "示例"), fill: AppTheme.Colors.butter)
            }
            Text(verbatim: "Alex")
                .font(AppTheme.Typography.title2)
                .foregroundStyle(AppTheme.Colors.ink)
            Text(verbatim: String(localized: "周六") + " · " + String(localized: "上午") + " · " + String(localized: "双打"))
                .font(AppTheme.Typography.subheadlineBold)
                .foregroundStyle(AppTheme.Colors.inkSecondary)
            // 色块代替照片
            RoundedRectangle(cornerRadius: AppTheme.Radius.md, style: .continuous)
                .fill(AppTheme.Colors.sky)
                .frame(height: 72)
        }
        .card(AppTheme.Colors.surface, padding: AppTheme.Spacing.xl)
        // 亮出来的一圈
        .overlay(
            RoundedRectangle(cornerRadius: AppTheme.Radius.lg + 6, style: .continuous)
                .strokeBorder(AppTheme.Colors.lime, lineWidth: 3)
                .padding(-6)
                .allowsHitTesting(false)
        )
        .offset(x: drag.width, y: drag.height * 0.2)
        .rotationEffect(.degrees(drag.width / 25))
        .gesture(
            DragGesture()
                .onChanged { if !gone { drag = $0.translation } }
                .onEnded { value in
                    if value.translation.width > 110 { swipe(toRight: true) }
                    else if value.translation.width < -110 { swipe(toRight: false) }
                    else { withAnimation(AppTheme.Motion.standard) { drag = .zero } }
                }
        )
        .accessibilityElement(children: .combine)
        .accessibilityAction(named: Text("约 TA")) { swipe(toRight: true) }
        .accessibilityAction(named: Text("跳过")) { swipe(toRight: false) }
    }

    private func swipe(toRight: Bool) {
        guard !gone else { return }
        gone = true
        Haptics.tap()
        // 减少动态效果：不飞走，直接下一步
        guard !reduceMotion else { return onSwiped() }
        withAnimation(.easeIn(duration: 0.22)) {
            drag = CGSize(width: toRight ? 600 : -600, height: 0)
        }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 220_000_000)
            onSwiped()
        }
    }
}
