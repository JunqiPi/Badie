import Foundation

// MARK: - 球群（固定局）：建群、加入、每周场次、报名 / 候补 / 递补、群聊

extension MockBackend {

    // MARK: Queries

    func group(id: String) -> PlayGroup? {
        refreshRemoteGroupIfStale(id)
        return db.groups[id]
    }

    func group(code: String) -> PlayGroup? {
        let normalized = Room.normalize(code)
        return db.groups.values.first { $0.inviteCode == normalized }
    }

    /// 我加入的球群
    func myGroups() -> [PlayGroup] {
        guard let me = currentUserId else { return [] }
        return db.groups.values.filter { $0.isMember(me) }.sorted { $0.name < $1.name }
    }

    /// 某个球馆的球群（群里任何一个球馆是这家就算）
    func groups(atVenue venueId: String) -> [PlayGroup] {
        guard let target = venue(id: venueId) else { return [] }
        if isRemote {
            loadRemoteGroupsNear(target.location, radiusKm: 5)
            return sortedByActivity(db.groups.values.filter { $0.venueIds.contains(venueId) })
        }
        return sortedByActivity(db.groups.values.filter { group in
            group.venueIds.contains { id in venue(id: id).map { VenueCluster.same($0, target) } ?? false }
        })
    }

    /// 附近的球群（按真实活跃度排序）
    func groups(near center: Coordinate, radiusKm: Double) -> [PlayGroup] {
        sortedByActivity(nearestGroups(to: center, radiusKm: radiusKm))
    }

    /// 附近的球群，近的在前：群里任何一个球馆在范围内就算，按最近的那个球馆算距离（正式后端由服务器排好）
    func nearestGroups(to center: Coordinate, radiusKm: Double) -> [PlayGroup] {
        if isRemote {
            loadRemoteGroupsNear(center, radiusKm: radiusKm)
            return (remoteNearbyGroups?.ids ?? []).compactMap { db.groups[$0] }
        }
        let blocked = blockedIds()
        let matches: [(group: PlayGroup, distance: Double)] = db.groups.values.compactMap { group -> (group: PlayGroup, distance: Double)? in
            guard !blocked.contains(group.ownerId), let distance = distanceKm(of: group, from: center), distance <= radiusKm else { return nil }
            return (group: group, distance: distance)
        }
        return matches.sorted { $0.distance < $1.distance }.map { $0.group }
    }

    /// 球群离某处多远：取最近的一个球馆（公里）
    func distanceKm(of group: PlayGroup, from center: Coordinate) -> Double? {
        group.venueIds.compactMap { venue(id: $0)?.distance(from: center) }.min()
    }

    /// 按近 30 天场次数降序（每个群只统计一次）
    private func sortedByActivity(_ groups: [PlayGroup]) -> [PlayGroup] {
        groups
            .map { (group: $0, sessions: activity(of: $0.id).sessionsLast30Days) }
            .sorted { $0.sessions > $1.sessions }
            .map { $0.group }
    }

    /// 近 30 天开了几场、平均每场几人（对外只显示这个，不显示成员总数）
    func activity(of groupId: String, now: Date = Date()) -> GroupActivity {
        if isRemote { return remoteGroupActivity[groupId] ?? GroupActivity(sessionsLast30Days: 0, averageTurnout: 0) }
        let recent = db.groupSessions.values.filter { session in
            session.groupId == groupId && !session.isCancelled
                && session.slot.endTime <= now && now.timeIntervalSince(session.slot.endTime) <= 30 * 86400
        }
        guard !recent.isEmpty else { return GroupActivity(sessionsLast30Days: 0, averageTurnout: 0) }
        let turnout = Double(recent.reduce(0) { $0 + $1.signedUp.count }) / Double(recent.count)
        return GroupActivity(sessionsLast30Days: recent.count, averageTurnout: turnout)
    }

    /// 未来 14 天的场次（按需生成）
    func upcomingSessions(groupId: String, now: Date = Date()) -> [GroupSession] {
        guard let group = db.groups[groupId] else { return [] }
        if !isRemote { materializeSessions(for: group, from: now, days: GroupSession.daysAhead) }
        return db.groupSessions.values
            .filter { $0.groupId == groupId && $0.isUpcoming(now: now) }
            .sorted { $0.slot.startTime < $1.slot.startTime }
    }

    /// 我报名（或候补）的未来场次
    func mySessions(now: Date = Date()) -> [GroupSession] {
        guard let me = currentUserId else { return [] }
        if !isRemote {
            for group in myGroups() { materializeSessions(for: group, from: now, days: GroupSession.daysAhead) }
        }
        return db.groupSessions.values
            .filter { $0.isUpcoming(now: now) && $0.status(of: me) != .none }
            .sorted { $0.slot.startTime < $1.slot.startTime }
    }

    func session(id: String) -> GroupSession? { db.groupSessions[id] }

    // MARK: Create / join / leave

    @discardableResult
    func createGroup(name: String, venueId: String, schedules: [GroupSchedule], levelRange: ClosedRange<Int>,
                     joinPolicy: PlayGroup.JoinPolicy, summary: String, coached: Bool = false, now: Date = Date()) throws -> PlayGroup {
        try createGroup(name: name, venueIds: [venueId], schedules: schedules, levelRange: levelRange, joinPolicy: joinPolicy,
                        summary: summary, coached: coached, now: now)
    }

    /// 建群：venueIds 是 1–5 个球馆，第一个是主球馆；场次的球馆必须是其中之一
    @discardableResult
    func createGroup(name: String, venueIds: [String], schedules: [GroupSchedule], levelRange: ClosedRange<Int>,
                     joinPolicy: PlayGroup.JoinPolicy, summary: String, coached: Bool = false, now: Date = Date()) throws -> PlayGroup {
        let me = try requireUser()
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard PlayGroup.nameLimit.contains(trimmed.count) else { throw BackendError.groupNameInvalid }
        let courts = try validGroupVenueIds(venueIds)
        guard GroupSchedule.areValid(schedules, coached: coached) else { throw BackendError.groupScheduleInvalid }
        guard schedules.allSatisfy({ schedule in schedule.venueId.map { courts.contains($0) } ?? true }) else {
            throw BackendError.groupScheduleInvalid
        }
        let existingCodes = Set(db.groups.values.map(\.inviteCode)).union(db.rooms.values.map(\.code))
        let group = PlayGroup(
            id: "grp-" + UUID().uuidString.prefix(8).lowercased(),
            name: trimmed,
            venueId: courts[0],
            ownerId: me.id,
            organizerIds: [me.id],
            memberIds: [me.id],
            pendingIds: [],
            summary: String(summary.trimmingCharacters(in: .whitespacesAndNewlines).prefix(120)),
            levelRange: levelRange,
            schedules: schedules,
            joinPolicy: joinPolicy,
            inviteCode: Room.generateCode(excluding: existingCodes),
            createdAt: now,
            coached: coached,
            otherVenueIds: courts.count > 1 ? Array(courts.dropFirst()) : nil
        )
        db.groups[group.id] = group
        ensureGroupThread(for: group, at: now)
        materializeSessions(for: group, from: now, days: GroupSession.daysAhead)
        scheduleSave()
        emit(.groupsChanged)
        emit(.threadsChanged)
        return group
    }

    /// 加入：直接加入的群立即成为成员；需要同意的群进入待审批
    @discardableResult
    func joinGroup(id: String) throws -> PlayGroup {
        let me = try requireUser()
        guard var group = db.groups[id] else { throw BackendError.groupNotFound }
        guard !isBlockedEitherWay(me.id, group.ownerId) else { throw BackendError.groupNotFound }
        guard !group.isMember(me.id) else { return group }
        // 教练带课的群，水平范围只作提示
        guard group.isCoached || group.levelRange.contains(me.displayLevel) else {
            throw BackendError.levelOutOfRange(String(localized: "这个球群适合 \(group.levelText)，你目前是 \(me.displayTier.text)"))
        }
        switch group.joinPolicy {
        case .open:
            group.memberIds.append(me.id)
            group.pendingIds.removeAll { $0 == me.id }
            db.groups[id] = group
            ensureGroupThread(for: group)
        case .approval:
            guard !group.pendingIds.contains(me.id) else { return group }
            group.pendingIds.append(me.id)
            db.groups[id] = group
            // 模拟：组织者稍后同意
            if isBot(group.ownerId) {
                simulate(after: Double.random(in: 5...12)) { [weak self] in
                    try? self?.approveMember(me.id, groupId: id, asOrganizer: group.ownerId)
                }
            }
        }
        scheduleSave()
        emit(.groupsChanged)
        emit(.threadsChanged)
        return group
    }

    func joinGroup(code: String) throws -> PlayGroup {
        guard let group = group(code: code) else { throw BackendError.groupNotFound }
        return try joinGroup(id: group.id)
    }

    /// 组织者同意加入申请
    func approveMember(_ userId: String, groupId: String, asOrganizer organizerId: String? = nil) throws {
        guard var group = db.groups[groupId] else { throw BackendError.groupNotFound }
        let approver = organizerId ?? currentUserId ?? ""
        guard group.isOrganizer(approver) else { throw BackendError.notRoomOwner }
        guard group.pendingIds.contains(userId) else { return }
        group.pendingIds.removeAll { $0 == userId }
        group.memberIds.append(userId)
        db.groups[groupId] = group
        ensureGroupThread(for: group)
        addInbox(InboxItem(kind: .groupUpdate, title: String(localized: "已加入「\(group.name)」"),
                           body: String(localized: "组织者同意了你的申请，现在可以报名固定场次了。"), relatedId: groupId), to: userId)
        scheduleSave()
        emit(.groupsChanged)
        emit(.threadsChanged)
    }

    /// 组织者婉拒加入申请（和正式后端一样，对方不会收到通知）
    func declineMember(_ userId: String, groupId: String) throws {
        guard var group = db.groups[groupId] else { throw BackendError.groupNotFound }
        guard group.isOrganizer(currentUserId ?? "") else { throw BackendError.notRoomOwner }
        guard group.pendingIds.contains(userId) else { return }
        group.pendingIds.removeAll { $0 == userId }
        db.groups[groupId] = group
        scheduleSave()
        emit(.groupsChanged)
    }

    /// 群主编辑球群（演示环境：直接改，以后的场次按新的每周安排生成）。
    /// venueIds 为 nil 时球馆不变；删掉的球馆上的场次回到主球馆
    func updateGroup(id: String, name: String, schedules: [GroupSchedule], levelRange: ClosedRange<Int>,
                     joinPolicy: PlayGroup.JoinPolicy, summary: String, coached: Bool? = nil, venueIds: [String]? = nil,
                     now: Date = Date()) throws {
        let me = try requireUser()
        guard var group = db.groups[id] else { throw BackendError.groupNotFound }
        guard group.ownerId == me.id else { throw BackendError.notOrganizer }
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard PlayGroup.nameLimit.contains(trimmed.count) else { throw BackendError.groupNameInvalid }
        let oldCourts = group.venueIds
        var courts = oldCourts
        if let venueIds { courts = try validGroupVenueIds(venueIds) }
        guard GroupSchedule.areValid(schedules, coached: coached ?? group.isCoached) else { throw BackendError.groupScheduleInvalid }
        var schedules = schedules
        for index in schedules.indices {
            guard let court = schedules[index].venueId, !courts.contains(court) else { continue }
            // 删掉的球馆：回到主球馆；从来不是这个群的球馆：不行
            guard oldCourts.contains(court) else { throw BackendError.groupScheduleInvalid }
            schedules[index].venueId = nil
        }
        group.coached = coached ?? group.coached
        group.name = trimmed
        group.summary = String(summary.trimmingCharacters(in: .whitespacesAndNewlines).prefix(120))
        group.levelRange = levelRange
        group.joinPolicy = joinPolicy
        group.venueIds = courts
        group.schedules = schedules
        db.groups[id] = group
        // 已经生成的场次跟着场次的球馆走
        for session in db.groupSessions.values where session.groupId == id && session.isUpcoming(now: now) {
            guard let schedule = schedules.first(where: { $0.id == session.scheduleId }) else { continue }
            db.groupSessions[session.id]?.venueId = schedule.effectiveVenueId(in: group)
        }
        scheduleSave()
        emit(.groupsChanged)
    }

    /// 球群的球馆：去掉重复后 1–5 个，都在球馆库里（合并过的换成合并后的那家）。第一个是主球馆
    private func validGroupVenueIds(_ ids: [String]) throws -> [String] {
        var courts: [String] = []
        for id in ids {
            guard let court = venue(id: id) else { throw BackendError.venueNotFound }
            if !courts.contains(court.id) { courts.append(court.id) }
        }
        guard (1...PlayGroup.maxVenues).contains(courts.count) else { throw BackendError.groupVenuesInvalid }
        return courts
    }

    /// 群主解散球群
    func disbandGroup(id: String) throws {
        let me = try requireUser()
        guard let group = db.groups[id] else { throw BackendError.groupNotFound }
        guard group.ownerId == me.id else { throw BackendError.notOrganizer }
        db.groups[id] = nil
        db.groupSessions = db.groupSessions.filter { $0.value.groupId != id }
        scheduleSave()
        emit(.groupsChanged)
        emit(.threadsChanged)
    }

    func leaveGroup(id: String, now: Date = Date()) throws {
        let me = try requireUser()
        guard var group = db.groups[id] else { throw BackendError.groupNotFound }
        guard group.ownerId != me.id else { throw BackendError.ownerCannotLeave }
        group.memberIds.removeAll { $0 == me.id }
        group.organizerIds.removeAll { $0 == me.id }
        group.pendingIds.removeAll { $0 == me.id }
        db.groups[id] = group
        // 退出未来场次（不算临时取消：退群不该被惩罚，但会让出名额）
        for session in db.groupSessions.values where session.groupId == id && session.isUpcoming(now: now) {
            removeFromSession(session.id, userId: me.id, now: now, countsAsLate: false)
        }
        ensureGroupThread(for: group)
        scheduleSave()
        emit(.groupsChanged)
        emit(.threadsChanged)
    }

    // MARK: Sign up

    enum SignupResult: Equatable {
        case confirmed
        case waitlisted(position: Int)
    }

    /// 报名一场：有名额直接报上，满了进候补
    @discardableResult
    func signUp(sessionId: String, now: Date = Date()) throws -> SignupResult {
        let me = try requireUser()
        guard var session = db.groupSessions[sessionId], session.isUpcoming(now: now),
              session.slot.startTime > now else { throw BackendError.sessionClosed }
        guard let group = db.groups[session.groupId], group.isMember(me.id) else { throw BackendError.notGroupMember }
        guard me.attendance.standing != .suspended else { throw BackendError.matchingSuspended }
        switch session.status(of: me.id) {
        case .signedUp: return .confirmed
        case .waitlisted(let position): return .waitlisted(position: position)
        case .none: break
        }
        let result: SignupResult
        if session.isFull {
            session.waitlist.append(me.id)
            result = .waitlisted(position: session.waitlist.count)
        } else {
            session.signedUp.append(me.id)
            result = .confirmed
        }
        db.groupSessions[sessionId] = session
        scheduleSave()
        emit(.groupsChanged)
        return result
    }

    /// 取消报名：开场前 2 小时内退出算临时取消；候补第一位自动递补
    func cancelSignup(sessionId: String, now: Date = Date()) throws {
        let me = try requireUser()
        guard let session = db.groupSessions[sessionId], session.isUpcoming(now: now) else { throw BackendError.sessionClosed }
        guard session.status(of: me.id) != .none else { return }
        removeFromSession(sessionId, userId: me.id, now: now, countsAsLate: true)
        scheduleSave()
        emit(.groupsChanged)
    }

    private func removeFromSession(_ sessionId: String, userId: String, now: Date, countsAsLate: Bool) {
        guard var session = db.groupSessions[sessionId] else { return }
        if let index = session.signedUp.firstIndex(of: userId) {
            session.signedUp.remove(at: index)
            if countsAsLate, session.slot.startTime.timeIntervalSince(now) < GroupSession.lateCancellationWindow,
               var user = db.users[userId] {
                user.attendance.lateCancellations += 1
                db.users[userId] = user
                emit(.userUpdated(user))
            }
            // 候补递补
            if !session.waitlist.isEmpty {
                let promoted = session.waitlist.removeFirst()
                session.signedUp.append(promoted)
                if let group = db.groups[session.groupId] {
                    addInbox(InboxItem(kind: .groupUpdate, title: String(localized: "候补转正：\(group.name)"),
                                       body: String(localized: "\(session.slot.formattedFull) 有人退出，你已自动报上。去不了记得提前取消。"),
                                       relatedId: group.id), to: promoted)
                }
            }
        } else {
            session.waitlist.removeAll { $0 == userId }
        }
        db.groupSessions[sessionId] = session
    }

    // MARK: 访客报名（演示环境：直接改，链接码随机生成）

    func setGuestSignup(groupId: String, allowed: Bool, limit: Int?) throws {
        let me = try requireUser()
        guard var group = db.groups[groupId] else { throw BackendError.groupNotFound }
        guard group.isOrganizer(me.id) else { throw BackendError.notOrganizer }
        let code = group.guestSignup?.code ?? (allowed ? Self.newGuestCode() : nil)
        group.guestSignup = GuestSignup(allowed: allowed, limit: limit, code: code)
        db.groups[groupId] = group
        scheduleSave()
        emit(.groupsChanged)
    }

    func resetGuestLink(groupId: String) throws {
        let me = try requireUser()
        guard let group = db.groups[groupId], var guests = group.guestSignup else { throw BackendError.groupNotFound }
        guard group.isOrganizer(me.id) else { throw BackendError.notOrganizer }
        guests.code = Self.newGuestCode()
        db.groups[groupId]?.guestSignup = guests
        scheduleSave()
        emit(.groupsChanged)
    }

    /// 组织者把访客移出某一场：和移出成员一样，候补递补
    func removeGuest(_ guestId: String, sessionId: String, now: Date = Date()) throws {
        let me = try requireUser()
        guard let session = db.groupSessions[sessionId], session.isUpcoming(now: now) else { throw BackendError.sessionClosed }
        guard db.groups[session.groupId]?.isOrganizer(me.id) == true else { throw BackendError.notOrganizer }
        removeFromSession(sessionId, userId: guestId, now: now, countsAsLate: false)
        db.groupSessions[sessionId]?.guests?[guestId] = nil
        scheduleSave()
        emit(.groupsChanged)
    }

    private static func newGuestCode() -> String {
        String((0..<8).map { _ in "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789".randomElement()! })
    }

    /// 组织者取消某一场
    func cancelSession(_ sessionId: String) throws {
        let me = try requireUser()
        guard var session = db.groupSessions[sessionId], let group = db.groups[session.groupId] else {
            throw BackendError.sessionClosed
        }
        guard group.isOrganizer(me.id) else { throw BackendError.notRoomOwner }
        session.isCancelled = true
        db.groupSessions[sessionId] = session
        for userId in session.signedUp + session.waitlist where userId != me.id {
            addInbox(InboxItem(kind: .groupUpdate, title: String(localized: "「\(group.name)」这场取消了"),
                               body: String(localized: "\(session.slot.formattedFull) 由组织者取消，不影响你的记录。"), relatedId: group.id), to: userId)
        }
        let thread = ensureGroupThread(for: group)
        appendMessage(Message(threadId: thread.id, senderId: "system", content: String(localized: "\(session.slot.formattedFull) 这场取消了"),
                              deliveredAt: Date(), kind: .system),
                      participants: thread.participantIds, countsAsUnread: false)
        scheduleSave()
        emit(.groupsChanged)
    }

    // MARK: Sessions

    /// 生成某段时间内的场次（已有的不重复生成）；模拟球友按确定性规则报名
    func materializeSessions(for group: PlayGroup, from start: Date, days: Int) {
        guard !isRemote else { return }
        let calendar = Calendar.current
        let firstDay = calendar.startOfDay(for: start)
        for offset in 0..<max(1, days) {
            guard let day = calendar.date(byAdding: .day, value: offset, to: firstDay) else { continue }
            for schedule in group.schedules {
                guard let slot = schedule.slot(on: day, calendar: calendar) else { continue }
                let id = GroupSession.makeId(groupId: group.id, scheduleId: schedule.id, day: day, calendar: calendar)
                guard db.groupSessions[id] == nil else { continue }
                // 模拟球友：每人每场约六成概率报名
                var rng = SeededGenerator(id)
                let bots = group.memberIds.filter { isBot($0) }.filter { _ in Double.random(in: 0..<1, using: &rng) < 0.6 }
                let signed = Array(bots.prefix(schedule.capacity))
                let waitlist = Array(bots.dropFirst(schedule.capacity))
                db.groupSessions[id] = GroupSession(id: id, groupId: group.id, scheduleId: schedule.id, slot: slot,
                                                    capacity: schedule.capacity, signedUp: signed, waitlist: waitlist,
                                                    venueId: schedule.effectiveVenueId(in: group), price: schedule.price)
            }
        }
    }

    // MARK: World seeding

    /// 模拟世界里的球群：在离世界中心最近的两家球馆各有一个，由模拟球友组织，附带过去 30 天的场次
    func ensureGroups(now: Date = Date()) {
        guard !isRemote else { return }
        let venues = worldVenues.sorted { $0.distance(from: db.worldCenter) < $1.distance(from: db.worldCenter) }
        guard venues.count >= 2 else { return }
        let hasNearby = db.groups.values.contains { group in
            venue(id: group.venueId).map { $0.distance(from: db.worldCenter) <= 30 } ?? false
        }
        guard !hasNearby else { return }
        let templates: [(name: String, owner: String, members: [String], venue: BadmintonCourt, range: ClosedRange<Int>,
                         policy: PlayGroup.JoinPolicy, summary: String, schedules: [GroupSchedule])] = [
            (Self.demoText("周四晚双打群", "Thursday Night Doubles"), "bot-1", ["bot-1", "bot-2", "bot-5", "bot-6", "bot-7", "bot-9", "bot-11", "bot-12", "bot-14", "bot-16"],
             venues[0], 3...6, .open,
             Self.demoText("下班后来打双打，轮换上场，新手友好。球馆按人头收费，自己在前台付。",
                           "Doubles after work, rotating courts, beginner-friendly. The gym charges per person at the front desk."),
             [GroupSchedule(id: "thu", weekday: 5, startMinutes: 19 * 60 + 30, endMinutes: 22 * 60, capacity: 12,
                            feeNote: Self.demoText("场地按人头收费", "Pay per person")),
              GroupSchedule(id: "sun", weekday: 1, startMinutes: 14 * 60, endMinutes: 17 * 60, capacity: 16,
                            feeNote: Self.demoText("场地按人头收费", "Pay per person"))]),
            (Self.demoText("周末早场·中高级", "Weekend Mornings · Intermediate+"), "bot-5", ["bot-5", "bot-3", "bot-8", "bot-10", "bot-13", "bot-15", "bot-17"],
             venues[1], 5...8, .approval,
             Self.demoText("节奏偏快，适合 Lv.5 以上。第一次来请先在群里打个招呼。", "Fast-paced, best for Lv.5 and up. Say hi in the group chat before your first visit."),
             [GroupSchedule(id: "sat", weekday: 7, startMinutes: 9 * 60, endMinutes: 12 * 60, capacity: 12,
                            feeNote: Self.demoText("AA 场地费", "Split the court fee"))])
        ]
        for (index, template) in templates.enumerated() {
            let members = template.members.filter { db.bots[$0] != nil }
            guard let owner = members.first else { continue }
            let group = PlayGroup(
                id: "grp-world-\(index)-\(template.venue.id)",
                name: template.name,
                venueId: template.venue.id,
                ownerId: owner,
                organizerIds: [owner],
                memberIds: members,
                pendingIds: [],
                summary: template.summary,
                levelRange: template.range,
                schedules: template.schedules,
                joinPolicy: template.policy,
                inviteCode: Room.generateCode(excluding: Set(db.groups.values.map(\.inviteCode))),
                createdAt: now.addingTimeInterval(-90 * 86400)
            )
            db.groups[group.id] = group
            // 过去 30 天的场次（用于展示真实活跃度）
            if let past = Calendar.current.date(byAdding: .day, value: -30, to: now) {
                materializeSessions(for: group, from: past, days: 30 + GroupSession.daysAhead)
            }
            let thread = ensureGroupThread(for: group, at: now.addingTimeInterval(-3 * 86400))
            seedGroupChat(thread: thread, group: group, now: now)
        }
    }

    private func seedGroupChat(thread: MessageThread, group: PlayGroup, now: Date) {
        let lines: [(Int, String, TimeInterval)] = [
            (0, "这周照常，名额在 App 里报，满了自动候补～", -26 * 3600),
            (1, "我这周能来，带一筒球", -20 * 3600),
            (2, "新人第一次来，在哪个场地集合？", -5 * 3600),
            (0, "进门右手边，找穿黄衣服的我就行 👋", -4 * 3600)
        ]
        var messages = db.messages[thread.id] ?? []
        var last = thread.lastMessage
        for (index, text, offset) in lines {
            guard group.memberIds.indices.contains(index) else { continue }
            let date = now.addingTimeInterval(offset)
            let message = Message(threadId: thread.id, senderId: group.memberIds[index], content: text,
                                  sentAt: date, deliveredAt: date, readAt: date)
            messages.append(message)
            last = message
        }
        db.messages[thread.id] = messages
        var updated = thread
        updated.lastMessage = last
        updated.lastActivityAt = last?.sentAt ?? thread.lastActivityAt
        db.threads[thread.id] = updated
    }
}
