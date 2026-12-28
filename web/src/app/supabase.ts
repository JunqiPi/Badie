import { createClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { t, type Locale } from './i18n';
import type { Gender } from './gender';
import { day } from './time';
import type { Daypart, UsualTime, Windowed } from './usual';

const url = import.meta.env.PUBLIC_SUPABASE_URL as string | undefined;
// 只用 publishable key（sb_publishable_…）；secret key 绝不进前端
const key = import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY as string | undefined;

// PKCE：Google / Apple 登录跳回来时只带一次性的 code，令牌不出现在网址里
export const supabase = url && key ? createClient(url, key, { auth: { flowType: 'pkce' } }) : undefined;

/** 开了哪些第三方登录：用本机记下的上一次结果，按钮不用等网络就能显示（第一次默认 Google 和 Apple 都开着） */
export function knownProviders(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem('badie.providers') ?? 'null');
    if (Array.isArray(saved)) return saved;
  } catch {}
  return ['google', 'apple'];
}

/** 问服务器开了哪些，并记下来；网络不通就还用上一次的结果 */
export async function enabledProviders(): Promise<string[]> {
  try {
    const response = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key! } });
    if (!response.ok) return knownProviders();
    const settings = (await response.json()) as { external?: Record<string, boolean> };
    const names = Object.entries(settings.external ?? {}).filter(([, on]) => on).map(([name]) => name);
    try {
      localStorage.setItem('badie.providers', JSON.stringify(names));
    } catch {}
    return names;
  } catch {
    return knownProviders();
  }
}

/** 照片头像的地址（公开桶，文件名随机） */
export const avatarUrl = (path: string) => supabase!.storage.from('avatars').getPublicUrl(path).data.publicUrl;

export interface Profile {
  id: string;
  nickname: string;
  /** 昵称后面的编号（昵称#0042）：昵称可以重名，昵称 + 编号不会 */
  tag: number;
  /** 加球友链接里的码（badie.rsvp/add/<码>/），可以重置 */
  friend_code: string;
  country_code: string | null;
  /** 3.67 = 4−；没做问卷是 3 */
  rating: number;
  assessed_at: string | null;
  /** 定级问卷的答案（题目 id → 选项序号），用来重新算打法 */
  assessment?: Record<string, number> | null;
  /** 注册时从哪个链接来的（?ref=card）、自己选的“从哪里知道 Badie” */
  ref?: string | null;
  heard_from?: HeardFrom | null;
  show_on_boards: boolean;
  challenge_policy: 'everyone' | 'similar' | 'friends' | 'nobody';
  /** 别人可以按昵称搜到我 */
  discoverable: boolean;
  /** 在收藏了同一家球馆的人那里显示为常客 */
  show_as_regular: boolean;
  show_searching: boolean;
  /** 同球群的人可以给我发消息请求 */
  allow_message_requests: boolean;
  /** 公开的报名页上只显示名字首字母 */
  public_initials?: boolean;
  /** 约球消息也发邮件（默认关，主要靠推送） */
  email_alerts: boolean;
  /** 照片头像在 avatars 桶里的位置（App 里上传） */
  avatar_path: string | null;
  /** 首页卡片：没传背景照片时用的颜色（null = 按用户 ID 给的默认色） */
  card_color: string | null;
  /** 卡片背景照片（也在 avatars 桶里，和头像分开） */
  card_photo_path: string | null;
  /** 高水平认证（管理员审核通过后才有） */
  verified_kind: VerificationKind | null;
  verified_rating: number | null;
  /** 通知和邮件用的语言 */
  locale: Locale;
  /** 偏好单打还是双打（常在附近的卡片上显示）；null = 都行 */
  preferred_mode?: Mode | null;
  /** 空闲时间：卡片和资料上显示，别人点一下就能约 */
  usual_times?: UsualTime[] | null;
  /** 只用来定级和匹配（男女等级分开算）；老用户没填时打开 App 会先问 */
  gender: Gender | null;
}

/** 注册时“你从哪里知道 Badie 的”（可以不选）；和数据库的约束一致 */
export const heardFromOptions = ['friend', 'level_card', 'social', 'search', 'app_store', 'club', 'other'] as const;
export type HeardFrom = (typeof heardFromOptions)[number];

/** 认证用的证据：赛事成绩、全国排名 / 运动员等级证书、BWF 世界排名 */
export type VerificationKind = 'tournament' | 'national' | 'bwf';

export interface Venue {
  id: string;
  name: string;
  aliases: string[];
  street: string;
  unit: string | null;
  city: string;
  region: string;
  postal_code: string;
  country_code: string;
  time_zone_id: string | null;
  court_count: number | null;
  pricing: { perPerson?: number; perCourtHour?: number } | null;
  phone: string | null;
  website: string | null;
  status: 'verified' | 'confirmed' | 'unconfirmed';
  source: string;
  attribution: string | null;
  location_approximate: boolean;
  kind: 'dedicated' | 'multi_sport' | 'rec_center' | 'school' | 'community_hall' | 'outdoor' | null;
  play_times: string | null;
  lat: number;
  lon: number;
}

export interface NearbyVenue {
  venue: Venue;
  distance_m: number;
}

// 约球（数据都来自数据库函数，只含本人能看的内容）

export type Mode = 'singles' | 'doubles';
export type Player = { id: string; nickname: string; rating: number; team: 1 | 2; me: boolean; checked_in?: boolean; reviewed?: boolean; paid?: boolean };
type Place = { id: string; name: string; city: string; street?: string; tz?: string | null };

export interface Ticket {
  id: string;
  mode: Mode;
  starts_at: string;
  ends_at: string;
  status: 'searching' | 'offered' | 'matched' | 'paused' | 'expired' | 'cancelled';
  skill_tolerance: 1 | 2 | 8;
  auto_accept: boolean;
  /** 开赛前 2.5 小时内发起：只配此刻也在找的人，确认期限短 */
  last_minute: boolean;
  /** 只和男生 / 女生打（只能是自己的性别）；null = 不限 */
  play_with: Gender | null;
  /** 混双：两男两女，每边一男一女 */
  mixed: boolean;
  game_id: string | null;
  venues: Place[];
  offer: null | {
    id: string;
    starts_at: string;
    ends_at: string;
    respond_by: string;
    my_response: 'pending' | 'accepted';
    venue: Place;
    accepted: number;
    players: Player[];
  };
}

/** 首页按天看人：这天附近在找人、我能约的请求（day_candidates） */
export interface DayCandidate {
  ticket: string;
  mode: Mode;
  mixed: boolean;
  play_with: Gender | null;
  starts_at: string;
  ends_at: string;
  user: {
    id: string; nickname: string; tag: number | null; rating: number; gender: Gender | null; recent_no_shows: number | null;
    avatar: string | null; card_color: string | null; card_photo: string | null;
  };
  venues: { id: string; name: string; km?: number }[] | null;
}

/** 卡片上的人（day_candidates、nearby_players 里的 user） */
export type CandidateUser = DayCandidate['user'];

/** 附近的人（nearby_players）：定了级、常去我附近球馆、愿意被看到的人，不分日期 */
export interface NearbyPlayer {
  user: InviteUser;
  /** TA 常去的、在我附近的球馆，近的在前 */
  venues: { id: string; name: string; km?: number }[] | null;
  /** 和我常去的球馆有几家一样 */
  shared_venues: number;
  is_friend: boolean;
  /** sent = 我申请了，received = TA 申请了我 */
  friend_request: 'sent' | 'received' | null;
}

/** 卡片和邀请里的人：多了偏好的项目和空闲时间 */
export type InviteUser = CandidateUser & { preferred_mode?: Mode | null; usual_times?: UsualTime[] | null };

/** 球馆页上的人（venue_people）：最近 30 天在这打过的、常客，各最多 20 位 */
export interface VenuePeople {
  recent: InviteUser[];
  regulars: InviteUser[];
}

/** 服务器按两人的空闲时间建议的窗口（suggest_invite_window） */
export interface InviteSuggestion {
  window_start: string;
  window_end: string;
  daypart: Daypart | null;
  venue_id: string | null;
  venue_name: string | null;
}

/** 邀请局（房间）上的邀请：谁约谁、轮到谁回 */
export interface RoomInvite {
  from: InviteUser;
  to: InviteUser;
  /** 说好、不了、过期以后是 null */
  awaiting_id: string | null;
  awaiting_me: boolean;
  /** 谁说的不了（没人说不了是 null） */
  declined_by?: string | null;
  /** 换过几次时间 */
  rounds: number;
  /** 过了这个时间没回，邀请就关了 */
  answer_by: string;
}

export type Outcome = 'team1' | 'team2' | 'friendly';

export interface Game extends Windowed {
  id: string;
  mode: Mode;
  starts_at: string;
  ends_at: string;
  status: 'scheduled' | 'cancelled';
  venue: Place & { lat: number; lon: number; pricing: Venue['pricing']; country: string };
  /** 房间开的局才有发起人：可以替所有人标 AA 付没付 */
  host_id: string | null;
  my_team: 1 | 2;
  checked_in: boolean;
  my_report: { outcome: Outcome | null; score: string | null; team1_games?: number | null; team2_games?: number | null } | null;
  /** 最近一次填的比分 */
  score: string | null;
  /** 确认过的局数（一场常常打好几局） */
  rounds?: { team1: number; team2: number } | null;
  result: { status: 'awaiting' | 'verified' | 'disputed' | 'unsure' | 'expired'; outcome: Outcome | null };
  review_until: string;
  players: Player[];
  /** 没定时间时：过了这个时间还没定，这场自动取消 */
  set_time_by?: string | null;
}

/** 本月胜率：只算双方确认、分出胜负的比赛；满 5 场才对别人公开 */
export interface WinRate {
  games: number;
  wins: number;
  /** 按局：打了几局、赢了几局（胜率按局算） */
  rounds?: number;
  round_wins?: number;
  opponents: number;
  /** 对手平均比我方强多少级（负数 = 偏弱） */
  gap: number;
  public: boolean;
}

export interface PlayRecord extends WinRate {
  losses: number;
  games_played: number;
  no_shows: number;
  late_cancels: number;
}

// 社交

export interface PlayerCard {
  id: string;
  nickname: string;
  tag?: number;
  /** 近 180 天爽约次数（多数人说没来、没签到） */
  recent_no_shows?: number;
  /** 不能约球到什么时候；永久是 'infinity' */
  suspended_until?: string | null;
  rating: number;
  assessed: boolean;
  games_band: string;
  new_player: boolean;
  reliable: boolean;
  tags: string[];
  relationship: 'self' | 'friend' | 'requested' | 'incoming' | 'blocked' | 'none';
  games_together: number;
  last_game: { starts_at: string; venue: string; tz: string | null } | null;
  mutual_friends: number;
  win_rate: WinRate | null;
  /** 'available'、'hidden'（不显示按钮）或不能挑战的原因 */
  challenge: string;
  /** 能不能私信：request = 同球群，可以发一条消息请求 */
  message: { status: 'friends' | 'open' | 'requested' | 'request' | 'new_account' | 'none'; group?: string };
  verified: VerificationKind | null;
  /** 照片头像在 avatars 桶里的位置 */
  avatar: string | null;
  gender: Gender | null;
  card_color: string | null;
  card_photo: string | null;
  usual_times?: UsualTime[] | null;
}

/** 收藏了同一家球馆、愿意被看到的常客 */
export interface Regular {
  id: string;
  nickname: string;
  rating: number;
  venue: { id: string; name: string };
}

// 榜单与约战

export type BoardEntry = { id: string; nickname: string; rating: number; rank: number; points?: number; games: number; wins: number; me: boolean };

export interface WeeklyBoard {
  /** 男子榜或女子榜 */
  gender: Gender;
  week_starts: string;
  entries: BoardEntry[];
  me: { rank: number; points: number } | null;
  progress: { games: number; opponents: number; points: number } | null;
  eligible: boolean;
}

export interface VenueBoard {
  /** 男子榜或女子榜 */
  gender: Gender;
  venue: { id: string; name: string; city: string };
  bands: { band: number; entries: BoardEntry[] }[];
}

type ChallengeBase = {
  id: string;
  mode: Mode;
  /** 双打：发起人带的搭档 */
  partner: { id: string; nickname: string; rating: number } | null;
  starts_at: string;
  ends_at: string;
  venue: { name: string; tz: string | null };
  player: { id: string; nickname: string; rating: number };
};

export interface MyChallenges {
  incoming: (ChallengeBase & { message: string; expires_at: string })[];
  outgoing: (ChallengeBase & { status: 'pending' | 'accepted' | 'not_happening'; game_id: string | null })[];
}

export type ThreadKind = 'game' | 'group' | 'dm';

export interface ThreadSummary extends Windowed {
  kind: ThreadKind;
  id: string;
  starts_at: string | null;
  venue: string | null;
  tz: string | null;
  /** 球群名或私信对象的昵称 */
  name: string | null;
  access: ThreadAccess;
  /** 还没接受的消息请求：incoming = 对方发给我的 */
  request: 'incoming' | 'outgoing' | null;
  last: { body: string; created_at: string; mine: boolean } | null;
  unread: number;
}

/** request = 可以发一条消息请求，requested = 已发出，等对方接受 */
export type ThreadAccess = 'open' | 'closed' | 'request' | 'requested';

export interface Thread {
  access: ThreadAccess;
  friend: boolean;
  request: 'incoming' | 'outgoing' | null;
  /** 可以发请求时：你们共同的球群 */
  group_name: string | null;
  game: ({ starts_at: string; ends_at: string; venue: string; tz: string | null } & Windowed) | null;
  group: { name: string; venue: string } | null;
  members: { id: string; nickname: string; me: boolean }[];
  messages: { id: number; body: string; created_at: string; sender: string; mine: boolean }[];
}

// 球群

/** venue：在球群的哪个球馆（id），null = 主球馆 */
/** price：每人每场，0 = 免费，null = 没写 */
export type Schedule = { weekday: number; start: number; end: number; capacity: number; fee: string | null; venue?: string | null; price?: number | null };

export type GroupCourt = { id: string; name: string; city: string; tz: string | null };

export interface GroupSummary {
  id: string;
  name: string;
  summary: string;
  level_min: number;
  level_max: number;
  join_policy: 'open' | 'approval';
  /** 只限男生 / 女生；null = 不限 */
  gender: Gender | null;
  /** 教练带课：每场 1–40 人，水平范围只作提示 */
  coached?: boolean;
  /** 主球馆（venues 的第一个） */
  venue: GroupCourt;
  /** 全部球馆（1–5 个），第一个是主球馆 */
  venues: GroupCourt[];
  schedules: Schedule[];
  activity: { sessions: number; average: number };
  my_role: 'owner' | 'organizer' | 'member' | 'pending' | null;
}

export interface GroupSession {
  id: string;
  starts_at: string;
  ends_at: string;
  capacity: number;
  /** 这一场每人多少钱：0 = 免费，null = 没写 */
  price?: number | null;
  /** 这一场在哪个球馆（id） */
  venue: string;
  cancelled: boolean;
  confirmed: number;
  waitlist: number;
  /** 'confirmed' 或 'waitlisted:2' */
  my_status: string | null;
  /** 访客的 id 是这一行报名的 id（移出时用） */
  players: { id: string; nickname: string; waitlisted: boolean; guest?: boolean; signed_up_at?: string }[] | null;
  /** 开场前 2 小时内退出的人（只有组织者拿得到） */
  late_cancels?: { nickname: string; guest: boolean }[] | null;
}

export interface GroupDetail extends GroupSummary {
  invite_code: string | null;
  sessions: GroupSession[];
  members: { id: string; nickname: string; rating: number; role: 'owner' | 'organizer' | 'member' }[] | null;
  pending: { id: string; nickname: string; rating: number }[] | null;
  /** 访客报名（只有组织者能看到）：开没开、每场最多几个（null = 名额的一半）、报名链接的码 */
  guests_allowed?: boolean | null;
  guest_limit?: number | null;
  guest_code?: string | null;
}

/** 不用注册的报名页（guest_group_page）：报名的人只有名字 */
export interface GuestSession {
  id: string;
  starts_at: string;
  ends_at: string;
  capacity: number;
  cancelled: boolean;
  /** 这一场在哪个球馆（名字） */
  venue: string;
  city: string;
  tz: string | null;
  /** 每人多少钱：0 = 免费，null = 没写 */
  price?: number | null;
  /** 还能报几个访客 */
  guest_spots: number;
  /** me：这台设备上报的 */
  players: { name: string; guest: boolean; waitlisted: boolean; me: boolean }[];
}

export interface GuestGroup {
  group_id: string;
  name: string;
  summary: string;
  organizer: string | null;
  /** 主球馆 */
  venue: { name: string; city: string };
  sessions: GuestSession[];
}

export interface MyGroups {
  groups: GroupSummary[];
  /** venue 是这一场实际的球馆名字 */
  sessions: { id: string; group_id: string; group: string; venue: string; venue_id: string; tz: string | null; starts_at: string; ends_at: string; waitlisted: boolean }[];
}

/** 附近的球群（groups_near）：distance_m 是到最近那个球馆的距离 */
export type NearbyGroup = GroupSummary & { distance_m: number };

// 球局（房间）：有场地缺人时发起

export type RoomTag = 'beginner_friendly' | 'casual' | 'competitive' | 'women_friendly' | 'coaching';

export interface RoomSummary extends Windowed {
  id: string;
  mode: Mode;
  visibility: 'public' | 'private';
  status: 'open' | 'started' | 'closed';
  closed_reason: 'expired' | 'owner_closed' | 'start_time_passed' | 'declined' | null;
  game_id: string | null;
  /** 私密局可以先不定时间和球馆 */
  starts_at: string | null;
  ends_at: string | null;
  level_min: number;
  level_max: number;
  tags: RoomTag[];
  note: string;
  /** 只限男生 / 女生；null = 不限 */
  gender: Gender | null;
  /** 混双：男女各两个位子 */
  mixed: boolean;
  capacity: number;
  going: number;
  /** 混双局男女各有几个人（不算候补） */
  mixed_going: { male: number; female: number } | null;
  waitlist: number;
  owner: { id: string; nickname: string; rating: number };
  venue: { id: string; name: string; city: string; street: string; tz: string | null } | null;
  my_status: 'owner' | 'member' | 'waitlisted' | 'invited' | null;
  /** 附近的人发来的邀请局才有 */
  invite?: RoomInvite | null;
}

export interface RoomDetail extends RoomSummary {
  /** 只有房间里的人和受邀的人看得到 */
  code: string | null;
  members: { id: string; nickname: string; rating: number; waitlisted: boolean; me: boolean }[] | null;
}

export type Friend = { id: string; nickname: string; rating: number; created_at?: string };
/** 按昵称搜到的球友 */
export type FoundPlayer = Friend & { tag: number; mutual_friends: number; relationship: 'friend' | 'requested' | 'incoming' | 'none' };
export type InboxCounts = { messages: number; updates: number; requests: number };

export interface Update {
  id: number;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  created_at: string;
  read_at: string | null;
}

/** 调用数据库函数；页面可见时定时（默认 30 秒）、切回页面时自动刷新（别人确认了、约成了能及时看到）。fn 为空时不调用 */
export function useLive<T>(fn: string, { args, every = 30_000 }: { args?: Record<string, unknown>; every?: number } = {}) {
  // 记下结果对应的参数：换了参数（另一个人、上一周）就不再显示旧数据
  const [result, setResult] = useState<{ key: string; data: T }>();
  const [failed, setFailed] = useState(false);
  const key = JSON.stringify(args ?? {});
  // 换了参数后，旧参数晚到的结果直接丢掉
  const latest = useRef(key);
  latest.current = key;
  const refresh = useCallback(async () => {
    if (!fn) return;
    const { data, error } = await supabase!.rpc(fn, JSON.parse(key));
    if (latest.current !== key) return;
    setFailed(Boolean(error));
    if (!error) setResult({ key, data: data as T });
  }, [fn, key]);
  useEffect(() => {
    refresh();
    const visible = () => document.visibilityState === 'visible' && refresh();
    const timer = setInterval(visible, every);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [refresh, every]);
  return { data: result?.key === key ? result.data : undefined, failed, refresh };
}

/** 数据库函数报的错 → 给人看的话 */
const problems: Record<string, string> = {
  suspended: 'You can’t join games right now because of missed games. Details are on your Me page.',
  invalid_appeal: 'Say what happened in a few words.',
  appeal_closed: 'Appeals close 48 hours after a missed game.',
  too_soon: 'Pick a start at least 30 minutes from now.',
  too_far: 'You can plan up to 30 days ahead.',
  invalid_slot: 'That time window doesn’t work. Matches can be up to 16 hours, posted games up to 8.',
  invalid_venues: 'Pick 1 to 3 courts.',
  too_many_requests: 'You have 5 open requests already. Cancel one first.',
  invalid_feedback: 'Add a few more words about what happened.',
  too_much_feedback: 'That’s a lot for one day. Try again tomorrow, or email us.',
  overlapping: 'You already have a request or game at that time.',
  offer_closed: 'This match is no longer open.',
  not_available: 'They’re already matched or can’t be invited right now.',
  not_active: 'This request has already ended.',
  not_paused: 'This request can’t be resumed anymore.',
  cannot_cancel: 'This game can’t be cancelled anymore.',
  cannot_check_in: 'Check-in opens 30 minutes before the start.',
  cannot_report: 'Results can be reported from the start until 7 days after the game.',
  result_locked: 'Both sides already agreed on this result.',
  retake_too_soon: 'You can retake the quiz 90 days after your last one.',
  cannot_review: 'Reviews are open for 48 hours after the game.',
  already_reviewed: 'You’ve already reviewed this player.',
  chat_closed: 'This chat is closed.',
  invalid_message: 'Type a message first (up to 1,000 characters).',
  too_many_messages: 'You’re sending messages too fast. Wait a minute.',
  not_allowed: 'You can only do this with players you’ve been matched with.',
  blocked: 'Unblock this player first.',
  no_request: 'This friend request is no longer open.',
  invalid_schedule: 'Each weekly session needs to be 1–12 hours and end the same day, with 4–40 spots. Up to 7 sessions.',
  no_contact_info: 'Leave out phone numbers and links.',
  invalid_partner: 'Pick a friend who’s free then as your partner.',
  invalid_evidence: 'This link isn’t the right kind of page for this evidence. Check it and try again.',
  invalid_level: 'That level isn’t available for this evidence.',
  invalid_name: 'Enter the name shown on the results or certificate.',
  verification_pending: 'You already have a request under review.',
  too_many_verifications: 'You can apply up to 3 times in 30 days.',
  request_not_found: 'This request was already handled.',
  request_pending: 'You already sent a message request. Wait for them to accept.',
  too_many_message_requests: 'You’ve sent a lot of message requests today. Try again tomorrow.',
  too_many_groups: 'You’ve reached the limit for groups.',
  group_not_found: 'Group not found.',
  level_out_of_range: 'Your level is outside the range they accept.',
  gender_restricted: 'This one is only for men or only for women.',
  invalid_event: 'Mixed doubles needs a doubles game and your gender set in Settings.',
  mixed_side_full: 'This mixed doubles game already has two players of your gender.',
  objectionable_content: 'Offensive words aren’t allowed. Try different words.',
  owner_cannot_leave: 'The owner can’t leave their own group.',
  not_organizer: 'Only organizers can do this.',
  not_member: 'Join the group first.',
  session_closed: 'This session is closed.',
  challenge_closed: 'This challenge is no longer open.',
  friends_only: 'They only accept challenges from friends.',
  already_pending: 'You’ve already challenged them. Wait for their answer.',
  cooldown: 'You can challenge them again a week after the last one.',
  too_many_outgoing: 'You can have 3 open challenges at a time.',
  daily_limit: 'You’ve used today’s challenges.',
  target_busy: 'They have too many open challenges. Try later.',
  admin_account: 'Admin accounts can’t be deleted here. Ask another admin to remove your access first.',
  already_started: 'Pick a start time that hasn’t passed.',
  missing_details: 'Public games need a court and a time.',
  invalid_level_range: 'The lowest level can’t be above the highest.',
  too_many_rooms: 'You have too many open games. Finish or cancel one first.',
  room_not_found: 'Game not found. Check the code.',
  room_closed: 'This game is no longer open.',
  room_full: 'This game is full.',
  not_room_owner: 'Only the host can do this.',
  not_enough_players: 'Start when every spot is filled.',
  too_many_invites: 'Invite up to 10 friends at a time.',
  too_many_searches: 'You’re searching too fast. Try again in a few minutes.',
  invalid_score: 'Scores can only have numbers, like 21:18 19:21.',
  invalid_games: 'Enter how many games each side won.',
  invite_limit: 'You’ve used today’s 10. Try again tomorrow.',
  already_invited: 'You already have an open invite with them.',
  not_your_turn: 'Waiting for the other player to answer.',
  invite_expired: 'This invite has expired.',
  time_already_set: 'The time is already set.',
  invalid_window: 'That time doesn’t leave 2 hours to play. Pick another.',
  not_visible: 'Let players nearby see you too',
  guests_off: 'This link doesn’t work anymore. Ask the organizer for the new link.',
  guest_spots_full: 'Guest spots for this day are taken. Ask the organizer.',
  too_many_signups: 'Too many sign-ups from this network. Try again in an hour.',
  invalid_guest_name: 'Enter your name (2–20 characters).',
  invalid_email: 'Check the email address.',
  captcha_failed: 'The security check didn’t go through. Refresh the page and try again.',
  signup_not_found: 'You’re not on this list anymore.',
  invalid_guest_limit: 'Pick 1 to 40 guests.',
  // 球馆名单
  invalid_guest_level: 'Pick a level from 1 to 6.',
  too_many_courts: 'You’re on as many lists as we allow. Take your name off one first.',
  // 当晚：排场、比赛、收款
  court_changed: 'This court was already changed. Refreshed.',
  not_waiting: 'That player isn’t waiting right now.',
  nothing_to_undo: 'Too late to undo.',
  night_closed: 'This only works on the day of the session.',
  not_attending: 'Helpers need to be registered players who are here tonight.',
  too_many_helpers: 'Up to 3 helpers.',
  invalid_courts: 'Pick 1 to 12 courts.',
  score_taken: 'Someone already entered this score.',
  score_changed: 'The score was just changed. Refreshed.',
  score_invalid: 'That score doesn’t look right.',
  game_cancelled: 'This game was cancelled.',
  match_running: 'A match is already running.',
  invalid_player_count: 'This format needs a different number of players.',
  invalid_match_name: 'Give the match a name (up to 40 characters).',
  invalid_match: 'Check the match settings.',
  invalid_teams: 'Each pair needs exactly 2 players.',
  duplicate_player: 'That player is already in.',
  player_not_found: 'That player can’t be added.',
  cannot_add_player: 'Only rotating partners can add players after the start.',
  knockout_started: 'The knockout games have already started.',
  invalid_qualifiers: 'Pick who goes through.',
  venue_not_found: 'Venue not found.',
  invalid_amount: 'Enter an amount up to $1,000.',
  reminded_recently: 'You already sent a reminder in the last 12 hours.',
  invalid_venmo: 'That Venmo username doesn’t look right.',
  invalid_cashapp: 'That Cash App $cashtag doesn’t look right.',
  invalid_paypal: 'That PayPal.me username doesn’t look right.',
  invalid_zelle: 'Enter an email or phone number for Zelle.',
  not_enough_points: 'You don’t have enough points for that.',
  // 买点数
  price_changed: 'The price has changed. Check it and try again.',
  too_many_purchases: 'That’s 5 purchases in a day, the most we allow. Try again tomorrow.',
  checkout_failed: 'Couldn’t open the payment page. Nothing was charged. Try again.',
  other_account: 'This payment came from another account. The points are there.',
  not_refundable: 'These points have been used, or it’s been more than 14 days.',
  already_refunded: 'This was already refunded.',
  refund_failed: 'The refund didn’t go through and your points are back. Write to support@badie.rsvp.',
  refund_unsure: 'Couldn’t confirm the refund. Try again in a minute.',
  no_profile: 'Finish setting up your profile first.',
};
/** 一次爽约：第 1 次警告、第 2 次 7 天不能约球、第 3 次永久；48 小时内可以申诉 */
export interface Strike {
  id: number;
  level: 1 | 2 | 3;
  status: 'active' | 'appealed' | 'upheld' | 'overturned';
  created_at: string;
  seen: boolean;
  can_appeal: boolean;
  /** 那场球的开始时间和球馆时区 */
  game_starts_at: string;
  tz: string | null;
  venue: string | null;
}
export interface MyStrikes { suspended_until: string | null; recent: number; strikes: Strike[] }

/** “不能约球到 11月2日” / 永久 */
export const suspendedText = (until: string) =>
  until === 'infinity' ? t('Can’t join games') : t('Can’t join games until {date}', { date: day(until) });

/** 昵称后面显示的编号：#0042 */
export const tagText = (tag: number) => `#${String(tag).padStart(4, '0')}`;
/** 我的加球友链接 */
export const friendLink = (code: string) => `${location.origin}/add/${code}/`;

export const problem = (error: { message: string }) => t(problems[error.message] ?? 'Something went wrong. Try again.');

/** guest-signup 函数的错误：数据库报的错原样转回来（{ message: 'guest_spots_full' }） */
export async function signupProblem(error: unknown) {
  const response = (error as { context?: unknown }).context;
  const body = response instanceof Response ? await response.json().catch(() => null) : null;
  return problem({ message: body?.message ?? '' });
}

/** 胜率按局算：赢的局数 ÷ 打的局数（老数据没有局数就按每场一局）；没打过返回 null */
export function winPercent(rate: WinRate | null | undefined) {
  const played = rate?.rounds ?? rate?.games ?? 0;
  const won = rate?.round_wins ?? rate?.wins ?? 0;
  return played ? Math.round((won / played) * 100) : null;
}

/** 每局比分（“21:18 19:21”，前面是我方）数出两边各赢了几局；一局都数不出来返回 null */
export function gamesFromScore(score: string) {
  let mine = 0;
  let theirs = 0;
  // 每局至少有一边到 11 分才算（“2:1”这种是局数，不是比分）
  for (const [, a, b] of score.matchAll(/(?<!\d)(\d{1,2})\s*[:/-]\s*(\d{1,2})(?!\d)/g)) {
    if (Math.max(Number(a), Number(b)) < 11) continue;
    if (Number(a) > Number(b)) mine += 1;
    else if (Number(b) > Number(a)) theirs += 1;
  }
  return mine + theirs ? { mine, theirs } : null;
}

/** 照片文件夹里没在用的文件（以前没删成的、被管理员撤下的）：传新照片前、注销前清掉 */
export async function cleanPhotoFolder(userId: string, keep: (string | null)[]) {
  const { data } = await supabase!.storage.from('avatars').list(userId, { limit: 100 });
  const stale = (data ?? []).map((f) => `${userId}/${f.name}`).filter((path) => !keep.includes(path));
  if (stale.length) await supabase!.storage.from('avatars').remove(stale);
}
