// 击球：先看球在哪能打到（够得着、来得及、越早越高越好），再按“想打什么 + 打得怎么样”算出球飞出去的速度。
//
// 玩家只说三件事里的一件：deep（打到后场）、attack（往下压）、soft（放到网前），加一个左右。
// 具体是高远还是挑球、是杀还是平抽，由球当时的高度和位置决定，和真打球一样

import { type Body, type Side, type Spot, ground, power, timeNear, timeTo, toLocal, toWorld, weary, wobble } from './body.ts';
import { COURT, type Flight, type Vec, at, flattest, fly, lob, netHeight, speed } from './physics.ts';
import { type Bed, gain, steady, stray } from './strings.ts';

export type Intent = 'deep' | 'attack' | 'soft';

export type Stroke =
  | 'serve-low' | 'serve-high' | 'clear' | 'smash' | 'jump-smash' | 'drop' | 'drive' | 'push' | 'kill' | 'lift' | 'net' | 'block';

/** 用哪一面、什么姿势够到球 */
export type Grip = 'over' | 'round' | 'back-over' | 'fore' | 'back' | 'fore-net' | 'back-net' | 'under';

/** 每种姿势：髋要转到多少度；人站在球的哪儿（右手球员，lr = 人在球左边多少，ld = 人在球后面多少） */
/**
 * most：伸手、跨步到头，骨盆离球最远多远（米）。照动作库里的真人量的：头顶球最远 1.11，
 * 中场两侧 1.58，网前跨到底 1.47。再远就是人够不着，不许靠“手变长”
 */
export const POSE: Record<Grip, { yaw: number; lr: number; ld: number; reach: number; most: number }> = {
  over: { yaw: 72, lr: 0.36, ld: 0.32, reach: 0.4, most: 1.1 },
  round: { yaw: 84, lr: -0.24, ld: 0.3, reach: 0.34, most: 1 },
  'back-over': { yaw: -118, lr: -0.6, ld: -0.12, reach: 0.4, most: 1.05 },
  fore: { yaw: 34, lr: 0.74, ld: 0.6, reach: 0.62, most: 1.55 },
  back: { yaw: -42, lr: -0.62, ld: 0.66, reach: 0.62, most: 1.55 },
  'fore-net': { yaw: 30, lr: 0.62, ld: 1.12, reach: 0.55, most: 1.47 },
  'back-net': { yaw: -40, lr: -0.52, ld: 1.14, reach: 0.55, most: 1.47 },
  under: { yaw: 0, lr: 0.12, ld: 0.6, reach: 0.4, most: 1.1 },
};

export interface Contact {
  /** 从对方出手算起的时刻 */
  t: number;
  p: Vec;
  /** 来球速度 */
  incoming: number;
  grip: Grip;
  /** 人要站到哪 */
  spot: Spot;
  /** 有多勉强：0 = 早早站好，1 = 刚好够到 */
  stretch: number;
  /** 有富余时间，可以起跳 */
  spare: number;
  /** 封网：球还没飞过去就跳起来截住 */
  cut?: boolean;
  /** 跳起来打的 */
  leap?: boolean;
}

export const REACH_TOP = 2.62;
/** 离网多远算后场。被压到这里来不及到球后面时，职业选手在身侧打（正手蹬跨、反手转身背对网），打法和中场不一样 */
export const REAR = 4.4;
/** 扑出去，从骨盆到拍面最多多远（米）。动作库里真人鱼跃碰球那一下是 1.46–1.58 */
const SPAN = 1.6;
/** 球最多在身后多远还打得到：真人录像里低手球最靠后的一拍，球在骨盆后面六十几厘米。再靠后就得先退到位，手往身后够不着 */
const BEHIND = 0.65;
/** 击球点高过这里，要跳起来才打得到 */
export const airborne = (y: number) => y > REACH_TOP + 0.03;

/** arm：手臂已经伸出去多少（0–1）。球来得太快时手还没伸开，只够得着身边的 */
export const spotFor = (hand: 1 | -1, side: Side, p: Vec, grip: Grip, arm = 1): Spot => {
  const s = toLocal(side, p);
  const o = POSE[grip];
  // 后场在身侧打的球：量过真人，人和球差不多一样深，不退到球后面
  const ld = (grip === 'fore' || grip === 'back') && s.d > REAR ? o.ld + (0.1 - o.ld) * Math.min(1, (s.d - REAR) / 0.8) : o.ld;
  return { r: s.r - hand * o.lr * (0.3 + 0.7 * arm), d: Math.max(0.42, s.d + ld * (0.5 + 0.5 * arm)) };
};

/** 手和拍子从身前伸到最远：先认出来往哪边，再伸开，一共 0.27 秒 */
const stretchOut = (have: number) => Math.min(1, Math.max(0, (have - 0.07) / 0.2)) ** 1.2;

/** 后场左边、胸口以上的球：该用背对网的高位反手 */
const rearBackhand = (b: Body, p: Vec) => {
  const s = toLocal(b.side, p);
  return s.d > REAR && p.y >= 1.5 && p.y <= 1.95 && s.r * b.hand < -0.5 && (s.r - b.r) * b.hand <= 0.24;
};

function grips(b: Body, p: Vec): Grip[] {
  const s = toLocal(b.side, p);
  const lateral = (s.r - b.r) * b.hand;
  if (p.y > 1.95) return s.r * b.hand < -0.5 ? ['round', 'back-over'] : ['over'];
  if (s.d < 2.35) return lateral >= -0.1 ? ['fore-net'] : ['back-net'];
  // 后场左边来不及：真人都是转身背对网、反手举过肩打
  if (rearBackhand(b, p)) return ['back-over', 'back'];
  // 胸前这一块反手好打（真打球接追身也是反手为主）
  return lateral > 0.24 ? ['fore'] : ['back'];
}

/**
 * 在这条来球上选一个打球的时刻：来得及的里面，越早、越高越好。
 * now = 已经过了多久（从对方出手算起），delay = 还要多久才能动（反应）。
 * eager 越大越抢点（等级高的对手）；玩家自己用小一点，多留一点看球的时间。
 * jump = 能跳多高（来得及才跳）；dive = 扑出去能多够多少米；
 * cut = 守在网前、拍子已经举着：从头上过的平球能多跳多少去截
 */
export function plan(b: Body, flight: Flight, now: number, delay: number, eager = 1, jump = 0, dive = 0, cut = 0): Contact | null {
  let best: Contact | null = null;
  let top = -Infinity;
  const last = flight.end - (dive ? 0.02 : 0.05);
  const step = flight.end < 0.7 ? 0.012 : 0.02;
  for (let t = Math.max(now + 0.06, (flight.crossing ?? 0) + 0.01); t <= last; t += step) {
    const { p, v } = at(flight, t);
    const s = toLocal(b.side, p);
    // 截球：身前三米半以内、头顶上飞过去的
    const steal = cut > 0 && s.d < 3.7 && p.y > 1.75;
    const leap = b.legs > 0.3 ? Math.max(jump, steal ? cut : 0) * (0.6 + 0.4 * b.legs) : 0;
    if (s.d < 0.12 || p.y > REACH_TOP + leap || p.y < (dive ? 0.08 : 0.18)) continue;
    // 扑出去的人贴着地，够不到高的球
    if (Math.abs(s.r) > 4.4 || s.d > 8.3 || (dive && p.y > 0.95)) continue;
    // 扑也是人扑：这点时间身子能挪多远，加上伸直的手和拍子，还差一截就是够不着
    if (dive && Math.hypot(s.r - b.r, s.d - b.d) > SPAN + ground(t - now - delay)) continue;
    // 扑和跨到底都是往网前、往两边；落在身后的球没人扑，只能转身退着打
    if (dive && s.d - b.d > 0.5 && s.d - b.d > Math.abs(s.r - b.r) * 0.7) continue;
    const have = t - now - delay;
    if (have < 0.03) continue;
    const arm = steal ? 1 : stretchOut(have);
    const height = Math.min(1, Math.max(0, (p.y - 0.3) / 2.3));
    // 网前冒高的球：抢在它掉下去之前扑
    // 站得到球后面就跳起来打：早一点、高一点，角度大得多
    const rush = (s.d < 1.7 && p.y > 1.6 ? 0.55 : 0) + (steal ? 1.3 : 0) + (airborne(p.y) && s.d > 2.3 ? 0.34 : 0);
    const most = height * 1.7 + rush - (t - now) * (0.55 + 0.75 * eager);
    // 再顺利也比不过已经找到的：不用往下算
    if (most + 0.12 <= top) continue;
    for (const grip of grips(b, p)) {
      const pose = POSE[grip];
      const high = grip === 'over' || grip === 'round' || grip === 'back-over';
      // 头顶的球要抡起来打，来不及引拍就打不了
      if (high && have < (steal ? 0.1 : 0.26)) continue;
      const spot = spotFor(b.hand, b.side, p, grip, arm);
      // 举着拍子截：身子不用全转过去
      const yaw = steal ? pose.yaw * 0.35 : pose.yaw;
      // 先问“舒服地到位”要多久；不行再问“伸长了刚好够到”
      const need = timeTo(b, spot, yaw, have + 0.6);
      let stretch = 0;
      let spare = have - need;
      // 这一拍人往哪走：平常是该站的地方；扑出去、跨到底的，冲着球去
      let stand = spot;
      if (need > have) {
        // 伸手、跨步能多够到的那一段；扑救还能再多一截，但扑出去也要时间
        // 够得再远也是人的胳膊和腿：骨盆离球不超过真人的最远
        const wide = (pose.reach + 0.28) * (0.1 + 0.9 * arm) + dive * Math.min(1, Math.max(0, have - 0.08) / 0.22);
        const off = Math.hypot(spot.r - s.r, spot.d - s.d);
        // 往网前扑，没有真人扑得比最大的上网步还远
        const limit = Math.min(dive && grip !== 'fore-net' && grip !== 'back-net' ? SPAN : pose.most, off + wide);
        // 头顶球要站到球后面。低手的球照样朝该站的地方跑，不用跑到：骨盆离球够近就打得到，从哪边跨过去都行。
        // 扑出去、跨到底的冲着球去，不刹车
        if (dive && !high) stand = { r: s.r, d: Math.max(0.42, s.d) };
        const least = high ? timeTo(b, spot, yaw, have, Math.max(0.1, limit - off)) : timeNear(b, stand, yaw, have, s, limit, BEHIND);
        if (least > have) {
          stand = spot;
          continue;
        }
        stretch = Math.min(1, Math.max(0.12, (need - have) / 0.34));
        spare = 0;
      }
      // 头顶球光赶到不够，还要有工夫停稳、转身、引拍：刚好赶到的，使不出全力。脚下慢的人停稳也慢
      if (high && !steal) stretch = Math.max(stretch, 0.4 * (1 - spare / (0.17 / b.agility)));
      // 跳起来打要先站到球下面
      if (p.y > REACH_TOP && ((!steal && spare < 0.09) || grip === 'back-over')) continue;
      // 扑救：宁可等球再低一点，也不要人闪过去。真人扑出去每秒四米多
      const rushed = dive ? Math.max(0, Math.hypot(spot.r - b.r, spot.d - b.d) / have - 4.2) * 0.4 : 0;
      // 头顶高度的球，反手不如绕头顶；肩膀高度来不及的球只有反手，身前那种反手在后场是最后的办法
      const shy = grip === 'back-over' ? (p.y <= 1.95 ? 0 : !b.backhand ? 0.55 : s.r * b.hand < -1.25 ? -0.12 : 0.25) : grip === 'back' && rearBackhand(b, p) ? 0.2 : 0;
      const score = most - rushed - stretch * 1.15 - shy - (grip === 'round' ? 0.05 : 0);
      if (score > top) {
        top = score;
        best = { t, p, incoming: speed(v), grip, spot: stand, stretch: steal ? Math.min(0.3, stretch) : stretch, spare, cut: steal || undefined };
      }
    }
  }
  return best;
}

export interface Request {
  intent: Intent;
  /** −1 最左 … 1 最右（自己的左右） */
  aim: number;
  /** 打得多干净，0–1 */
  quality: number;
  /** 跳杀的本事，0–1：springOf */
  spring?: number;
  /** 这个人能打多快的杀球（米/秒） */
  smash: number;
  /** 手有多稳：1 = 普通，越小越稳 */
  spread: number;
  /** 手臂和身体的力气，0.5–1.1：后场能不能打到底线全靠它 */
  strength?: number;
  /** 接重球的本事，0–1 */
  defence?: number;
  /** 想打的具体落点（对方的坐标）；不给就按打法的常用落点 */
  target?: Spot;
  /** 高远、挑球打多平：0 = 又高又慢，1 = 又平又快（会被守在网前的人截） */
  flat?: number;
  /** 来球刚滚过网，还在翻跟头 */
  tumbling?: boolean;
  /** 球线和磅数；空着就是 24 磅的普通线 */
  bed?: Bed;
  /** 0–1 的随机数 */
  random: () => number;
}

/** 往边上打，离线留多少（米） */
export const EDGE = 0.3;

/**
 * 跳杀比站着杀强多少，0–1，看弹跳。中羽五级以下的人跳起来杀，力气和角度跟站着差不多，只是白费体力、落地慢；
 * 顶尖的才靠它打死人
 */
export const springOf = (jump: number) => Math.min(1, Math.max(0, (jump - 0.2) / 0.26));

/** 选落点：side −1…1（自己的左右），far −1 近 … 1 远。返回对方的坐标 */
export function spotOf(stroke: Stroke, side: number, far = 0): Spot {
  const span = DEPTH[stroke]!;
  return { r: -side * (COURT.halfSingles - EDGE), d: Math.abs(far) < 0.3 ? span[1] : far < 0 ? span[0] : span[2] };
}

/** 发球的落点（对方的坐标）：斜对角的发球区里，左右、远近都能选。box = 自己站在哪一边 */
export function serveSpot(box: number, high: boolean, side: number, far = 0): Spot {
  const near = 0.35;
  const out = COURT.halfSingles - 0.4;
  const span = high ? [5.2, 6.1, 6.45] : [2.2, 2.2, 3.4];
  return { r: box * (near + (out - near) * (0.5 + 0.5 * Math.max(-1, Math.min(1, -side * box)))), d: Math.abs(far) < 0.3 ? span[1] : far < 0 ? span[0] : span[2] };
}

export interface Shot {
  stroke: Stroke;
  intent: Intent;
  v: Vec;
  flight: Flight;
  /** 本来想打的落点（对方的坐标） */
  target: Spot;
  /** 搓得贴着白带翻过去的球：滚网 */
  cord?: boolean;
}

/** 手上功夫，0–1：从落点散得多开倒推，控球 40 是 0，99 是 1 */
export const hands = (spread: number) => Math.max(0, Math.min(1, (1.5 - spread) / 1.22));

/** 放网能搓成滚网的机会：控球 70 以上才有，100 的人点准了接近一半；人越勉强、越累越难 */
export const cordChance = (spread: number, quality: number, stretch: number, tired = 0) =>
  0.52 * Math.max(0, (hands(spread) - 0.5) / 0.5) ** 1.5 * quality ** 2 * (1 - 0.35 * Math.min(1, stretch)) * (1 - tired);

const gauss = (random: () => number) => {
  const u = Math.max(1e-6, random());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
};

const DEG = Math.PI / 180;

/** 在这个位置、这个高度，想打的球实际会是哪种打法 */
export function strokeFor(intent: Intent, y: number, d: number, leap = false): Stroke {
  if (intent === 'attack') {
    if (d < 2.3) return y > 1.72 ? 'kill' : 'push';
    // 点早了打得高一点，不算跳杀：跳没跳看的是脚
    if (y >= 2.05) return leap ? 'jump-smash' : 'smash';
    return y > 1.0 ? 'drive' : 'push';
  }
  if (intent === 'deep') return y >= 1.9 ? 'clear' : 'lift';
  // 后场在身侧打的球，轻打是吊过去，不是借力挡
  if (d > 2.3 && (y >= 1.9 || (d > REAR && y >= 1))) return 'drop';
  return d < 2.9 ? 'net' : 'block';
}

/** 后场、腰以上、在身侧打：0 不是，1 完全是（离网 4.4–5 米、高 0.8–1.2 米之间渐变） */
export const sideArm = (y: number, d: number) => Math.min(1, Math.max(0, (d - REAR) / 0.6)) * Math.min(1, Math.max(0, (y - 0.8) / 0.4));

/** 打得有多勉强：没打准时间、伸得太长、球太快，都算；累的时候更明显 */
export const trouble = (b: Body, c: Contact, quality: number, defence = 0.5) =>
  Math.min(1.6, ((1 - quality) * 0.85 + c.stretch * 0.55 + Math.max(0, c.incoming - 20) * (0.024 - 0.014 * defence)) * wobble(b));

/** 舒舒服服打一拍，落点会散开多少（米）。手越稳越小；体力见底时谁都散 */
export const scatter = (b: Body, spread: number, short = false) =>
  (short ? 0.04 + 0.06 * spread : 0.045 + 0.1 * spread) + weary(b) * (short ? 0.3 : 0.62) * (0.4 + 0.6 * spread);

/** 落点圈的半径（米）：球就落在这个圈里的某一处。场上和小球场画的都是它，画多大就真的会散多大 */
export const circle = (b: Body, spread: number, short = false) => 2 * scatter(b, spread, short);

/** 杀球能使上几成：人到没到球后面、球是不是已经掉低了。1 = 站好了在最高点打，0 = 完全没到位，杀不下去 */
export const ready = (c: Pick<Contact, 'stretch' | 'p'>) => (1 - Math.min(1, Math.max(0, c.stretch - 0.08) / 0.45)) * (0.35 + 0.65 * Math.min(1, Math.max(0, c.p.y - 2.05) / 0.35));

/** 人站到位了几成。踩着点刚好赶到（伸展 0.4 上下）算到位，被拉开了、扑着打的才往下掉 */
export const settled = (c: Pick<Contact, 'stretch'>) => 1 - Math.min(1, Math.max(0, c.stretch - 0.45) / 0.45);

/** 最快的杀球，米/秒：550 公里 */
const FASTEST = 549 / 3.6;
/** 点得完美、站得好，十次里有一次打得特别顺。力气越大越赚：力气 99 的跳起来能到 550 公里，新手几乎不加 */
const lucky = (q: Request, set: number) => (q.quality > 0.9 && set > 0.6 && q.random() < 0.1 ? 1 + (0.06 + 0.11 * q.random()) * Math.min(1, Math.max(0, (q.smash - 72) / 51)) : 1);

/** 使得上几成力：人没到球后面、反手头顶、腿软，都打不远 */
export const force = (b: Body, c: Contact, quality: number, strength = 0.9) =>
  strength * (1 - 0.5 * c.stretch) * (c.spare < 0.06 ? 0.93 : 1) * (c.grip === 'back-over' ? b.backhand ?? 0.6 : c.grip === 'round' ? 0.95 : 1) * (0.86 + 0.14 * b.legs) * (0.74 + 0.26 * quality);

/** 每种打法落点能选的深浅：近、常用、远（离网多少米） */
export const DEPTH: Partial<Record<Stroke, [number, number, number]>> = {
  smash: [3.6, 5.4, 6.2], 'jump-smash': [3.4, 5.4, 6.2], kill: [2.4, 3.7, 5.2], drive: [4.0, 5.4, 6.2], push: [4.2, 5.7, 6.35],
  clear: [5.2, 6.2, 6.42], lift: [5.0, 6.1, 6.4], drop: [1.4, 2.1, 3.0], net: [0.35, 0.55, 1.4], block: [0.4, 0.75, 1.9],
};

/**
 * 停顿：架住拍子，把球多放一会儿再打。返回晚一点的击球点；没有那点余地就是 null。
 * 头顶的球只能多等一眨眼，网前和低手的球能等得久
 */
export function linger(b: Body, flight: Flight, now: number, c: Contact, most = 0.26): Contact | null {
  const high = c.p.y > 1.95;
  for (let t = Math.min(c.t + (high ? Math.min(0.14, most) : most), flight.end - 0.09); t > c.t + 0.045; t -= 0.02) {
    const { p, v } = at(flight, t);
    const s = toLocal(b.side, p);
    if (s.d < 0.2 || p.y < (high ? 2.12 : 0.36)) continue;
    const grip = high ? c.grip : s.d < 2.35 ? (c.grip.startsWith('back') ? 'back-net' : 'fore-net') : c.grip;
    const spot = spotFor(b.hand, b.side, p, grip);
    if (timeTo(b, spot, POSE[grip].yaw, t - now, 0.14) > t - now) continue;
    return { ...c, t, p, grip, spot, incoming: speed(v), stretch: 0, spare: Math.max(0.06, c.spare) };
  }
  return null;
}

/** 出手。返回的球路已经带上了误差，可能下网、可能出界 */
export function hit(b: Body, c: Contact, q: Request): Shot {
  const from = c.p;
  const me = toLocal(b.side, from);
  const far = (-b.side) as Side;
  const stroke = strokeFor(q.intent, from.y, me.d, c.leap || c.cut);
  const skill = hands(q.spread);
  // 正在翻跟头的球（刚滚过网）拍面找不准，手上功夫好的影响小
  // 线和磅数：打得正不正（点得准、人也到位）决定赚还是亏
  const { bed } = q;
  const lively = bed ? gain(bed, q.quality * (0.5 + 0.5 * settled(c)), q.strength ?? 0.9) : 1;
  const off = bed ? Math.min(1, (1 - q.quality) * stray(bed)) : 1 - q.quality;
  const spread = bed ? q.spread * steady(bed) : q.spread;
  const rough = trouble(b, c, 1 - off, q.defence) + (q.tumbling ? 0.5 - 0.3 * skill : 0);
  // 挡网是借力：拍面对上就行，人再狼狈也能挡得很近。挡得好不好，先看点得准不准，再看反应（来球不快就看手上）
  const calm = c.incoming > 20 ? q.defence ?? 0.5 : Math.max(q.defence ?? 0.5, skill);
  // 放网靠手：点得准、手上稳，人伸到底也能贴着网过；手生的人一勉强就冒高
  const bad = stroke === 'block' ? Math.min(rough, 0.9 * off + rough * (0.34 - 0.24 * calm))
    : stroke === 'net' ? Math.min(rough, off * (0.95 - 0.5 * skill) + rough * (0.42 - 0.3 * skill)) : rough;
  const pace = lively * (bed?.pace ?? 1);
  const might = force(b, c, q.quality, q.strength) * pace;
  // 越勉强越往里打：谁都会给自己留余地
  const margin = EDGE + Math.min(0.5, bad * 0.55);
  const wide = COURT.halfSingles - margin;
  // aim 是自己的左右，换到对方的坐标要反过来
  const clip = (n: number) => Math.max(-1, Math.min(1, n));
  let r = -clip(q.aim) * wide;
  let d = 0;
  let cap = 60;
  let net = 0.12;
  let up: number | null = null;
  /** 压得下去的最近落点 */
  let least = 0;
  switch (stroke) {
    case 'smash':
    case 'jump-smash': {
      const lift = stroke === 'jump-smash' ? 1 + 0.1 * (q.spring ?? 0) : 1;
      cap = q.smash * lift * power(b) * (0.86 + 0.14 * q.quality) * (0.72 + 0.28 * Math.min(1, ready(c) / 0.45) ** 0.7) * (c.grip === 'back-over' ? b.backhand ?? 0.5 : 1) * (0.97 + 0.03 * Math.min(1, (from.y - 2) / 0.6)) * lucky(q, ready(c)) * lively * (bed?.smash ?? 1);
      cap = Math.min(cap, FASTEST);
      // 全力打还能过网的最陡角度：打点越高、离网越近，越陡
      d = Math.max(3, Math.min(5.9, (from.y * me.d) / Math.max(0.3, from.y - 1.66) - me.d + 0.1));
      // 人没到球后面，拍面压不下来：球又慢又平
      d = Math.min(6.1, d + 1.5 * (1 - ready(c)));
      net = 0.05 + 0.08 * (1 - ready(c));
      break;
    }
    case 'kill':
      // 球只比网高一点就压不下去，得平着往深处扑；硬往近处压反而慢，会被捡起来
      cap = Math.min(q.smash * 0.76, 52) * pace;
      least = Math.min(5.5, (from.y * me.d) / Math.max(0.05, from.y - 1.58) - me.d);
      d = Math.max(3.7, least);
      net = 0.05;
      break;
    case 'drive':
      cap = Math.min(q.smash * 0.56, 40) * pace;
      d = 5.4;
      net = 0.1;
      break;
    case 'push':
      cap = Math.min(q.smash * 0.48, 34) * pace;
      d = 5.7;
      net = 0.16;
      break;
    case 'clear':
      // 有余地就打平一点，逼对方快跑；被动就打高，给自己时间。再平也要从对方拍子上面过去：
      // 真人的头顶球平均在离网 5.2 米打到，从出手算起约 1.15 秒
      up = 20 + 18 * Math.min(1, c.stretch + (1 - b.legs) * 0.4) + (q.flat === undefined ? 0 : 8 - 10 * q.flat);
      cap = 84 * might;
      d = COURT.halfLength - 0.3 - Math.min(2.2, bad * 1.7);
      break;
    case 'lift':
      // 后场来不及、在身侧打：挑不出又高又远的球，真人是抽平了快冲出去（量过：出手约十八度、每秒五十米上下）
      up = (me.d < 2.6 ? 42 + 14 * c.stretch : 35 + 16 * c.stretch - sideArm(from.y, me.d) * (17 + 8 * c.stretch)) + (q.flat === undefined ? 0 : 8 - 10 * q.flat);
      // 又快又重的球只能借力挑，挑不远
      cap = 74 * (0.35 + 0.65 * might) * (1 - Math.min(0.5, Math.max(0, c.incoming - 22) * (0.032 - 0.022 * (q.defence ?? 0.5))));
      d = COURT.halfLength - 0.35 - Math.min(2.2, bad * 1.7);
      break;
    case 'drop':
      cap = 30;
      d = 2.1;
      net = 0.1;
      break;
    case 'net':
      d = 0.55 + bad * 0.6;
      net = 0.045;
      break;
    case 'block':
      cap = 17;
      d = 0.75 + bad * 0.6;
      net = 0.07;
      break;
    default:
      break;
  }

  // 自己指定了落点：在这种打法打得出来的范围里照着打
  const span = DEPTH[stroke];
  if (q.target && span) {
    r = Math.max(-wide, Math.min(wide, q.target.r));
    d = Math.max(span[0], least, Math.min(span[2] - (stroke === 'clear' || stroke === 'lift' ? Math.min(1.2, bad) : 0), q.target.d)) + (stroke === 'net' || stroke === 'block' ? bad * 0.6 : 0);
  }

  // 误差：落点左右、深浅、过网高度
  const s = bad * spread;
  const short = stroke === 'net' || stroke === 'drop' || stroke === 'block';
  // 点得准、站得好，球落在圈里随便哪一处；点早点晚、伸着够的，还会再偏出去
  const round = 2 * Math.PI * q.random();
  const astray = circle(b, spread, short) * Math.sqrt(q.random());
  r += astray * Math.cos(round) + gauss(q.random) * (short ? 0.28 : 0.42) * s;
  d += astray * Math.sin(round) + gauss(q.random) * (short ? 0.32 : 0.44) * s;
  // 过网高度：勉强的时候本能地打高一点，但也更飘。低了下网，高了给对方机会
  net += Math.min(0.34, bad * (short ? 0.26 : stroke === 'smash' || stroke === 'jump-smash' ? 0.05 : 0.14));
  let over = gauss(q.random) * (0.012 + 0.014 * spread + (stroke === 'net' ? 0.09 : 0.13) * s + 0.07 * weary(b));
  // 滚网：蹭着白带翻过去
  const cord = stroke === 'net' && q.random() < cordChance(q.spread, q.quality, c.stretch, weary(b));
  if (cord) {
    net = 0;
    over = 0;
    d = Math.min(d, 0.6);
  }
  d = Math.max(0.2, d);
  const target = { r, d };
  const to = toWorld(far, target);

  let shot = null;
  if (up !== null) {
    // 球贴着网往下掉时，只能更陡地挑起来才过得去
    const wall = Math.hypot(to.x - from.x, to.z - from.z) * (me.d / (me.d + d));
    // 想推平的，擦着网过去；想打高的，多留一点
    const low = q.flat ?? 0.5;
    const steep = Math.atan2(netHeight(from.x) + 0.34 - 0.2 * low - from.y, wall) / DEG + 5 - 3 * low;
    up = Math.min(80, Math.max(up, steep) + gauss(q.random) * 3 * s);
    shot = lob(from, to, up * DEG, cap) ?? strongest(from, to, up * DEG, cap);
  }
  else if (stroke === 'net') {
    const scoop = { cap: 16, margin: net + over, lowest: 14, highest: 86 };
    // 球贴着网快落地了：勾不到那么近，就勾远一点，先过去再说
    shot = flattest(from, to, scoop) ?? flattest(from, toWorld(far, { r, d: d + 0.6 }), scoop) ?? flattest(from, toWorld(far, { r, d: d + 1.4 }), scoop);
  }
  else if (stroke === 'smash' || stroke === 'jump-smash') shot = down(from, far, target, Math.max(cap, 26), net + over);
  else {
    // 平抽、推、吊、挡：够不到就落得近一点
    shot = flattest(from, to, { cap, margin: net + over });
    for (let x = d; !shot && x > 0.8; x -= 0.5) shot = flattest(from, toWorld(far, { r, d: x }), { cap: Math.max(cap, 30), margin: net + over, highest: me.d > 2.3 ? 39 : 80 });
  }
  shot ??= lob(from, to, 60 * DEG, 60) ?? strongest(from, to, 50 * DEG, 60);

  return { stroke, intent: q.intent, v: shot.v, flight: shot.flight, target, ...(cord && (shot.flight.clearance ?? 1) < 0.05 ? { cord } : {}) };
}

/**
 * 往下压：力气够不到想打的地方，就落得近一点；离网太远、力气又小，就擦着网平平地过去。
 * 杀球再没力气也不会往天上飞
 */
function down(from: Vec, far: Side, want: Spot, cap: number, margin: number) {
  // 杀球是一条往下的直线：先找全力打、刚好擦网的最陡那一条，落点只在它附近挪。再往深处打就得抬拍面，看着像吊球
  const line = toWorld(far, want);
  let [low, high] = [-45, 9];
  for (let i = 0; i < 9; i++) {
    const mid = (low + high) / 2;
    if ((strongest(from, line, mid * DEG, cap).flight.clearance ?? -1) >= margin) high = mid;
    else low = mid;
  }
  const full = strongest(from, line, high * DEG, cap);
  const steep = Math.abs(full.flight.land.z);
  if (steep <= 6.5 && want.d <= steep + 0.05 && high < 3) return full;
  const target = { r: want.r, d: Math.min(6.5, Math.max(steep, Math.min(steep + 0.5, want.d))) };
  for (let d = target.d; d > 1.5; d -= 0.4) {
    // flattest 最后修球路时会多给百分之二
    const shot = flattest(from, toWorld(far, { r: target.r, d }), { cap: Math.min(cap, FASTEST / 1.02), margin, highest: 3 });
    if (shot) return shot;
  }
  const to = toWorld(far, target);
  // 力气有富余就收着打到想打的深度，不够才全力
  const aimed = (e: number) => lob(from, to, e * DEG, cap) ?? strongest(from, to, e * DEG, cap);
  let shot = aimed(0);
  for (let e = 1; e <= 9 && (shot.flight.clearance ?? -1) < margin; e++) shot = aimed(e);
  return shot;
}

/** 力气不够打到底：用全力，能到哪算哪 */
function strongest(from: Vec, to: Vec, elevation: number, cap: number) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d = Math.hypot(dx, dz) || 1;
  const h = (cap * Math.cos(elevation)) / d;
  const v = { x: dx * h, y: cap * Math.sin(elevation), z: dz * h };
  return { v, speed: cap, elevation, flight: fly(from, v) };
}

/** 发球：反手小球贴网落在前发球线后面，或者发高远球 */
export function serve(b: Body, from: Vec, high: boolean, aim: number, spread: number, random: () => number, deep = 0): Shot {
  const far = (-b.side) as Side;
  // 发到斜对角的发球区：自己站右边，就发到对方的右边
  const at = serveSpot(Math.sign(b.r) || 1, high, aim, deep);
  const r = at.r + gauss(random) * 0.1 * spread;
  const d = at.d + gauss(random) * (high ? 0.16 : 0.06) * spread;
  const target = { r, d };
  const to = toWorld(far, target);
  const shot = high ? lob(from, to, 45 * DEG, 80) : flattest(from, to, { cap: deep > 0.3 ? 20 : 14, margin: 0.05 + Math.abs(gauss(random)) * 0.05 * spread });
  const used = shot ?? strongest(from, to, 45 * DEG, 30);
  return { stroke: high ? 'serve-high' : 'serve-low', intent: high ? 'deep' : 'soft', v: used.v, flight: used.flight, target };
}

/** 多球：教练喂的一个球，想喂到哪就到哪，没有误差 */
export function toss(from: Vec, { intent, target, flat = 0, speed: fast = 60 }: { intent: Intent; target: Spot; flat?: number; speed?: number }): Shot {
  const far = (from.z > 0 ? -1 : 1) as Side;
  const to = toWorld(far, target);
  const shot = (intent === 'deep' ? lob(from, to, (64 - 18 * flat) * DEG, 90)
    : intent === 'soft' ? flattest(from, to, { cap: 16, margin: 0.14 })
    : flattest(from, to, { cap: fast, margin: 0.06, highest: 6 })) ?? lob(from, to, 60 * DEG, 60) ?? strongest(from, to, 50 * DEG, 60);
  return { stroke: intent === 'deep' ? 'lift' : intent === 'soft' ? 'net' : 'smash', intent, v: shot.v, flight: shot.flight, target };
}
