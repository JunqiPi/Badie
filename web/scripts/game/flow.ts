// 量脚步：打完有没有站着不动、去接下一球时是不是漂过去的。同样的量法先量真人片段，再量游戏，两边比。用 motion.mjs flow 跑
import * as THREE from 'three';
import { Match, learn } from '../../src/game/match.ts';
import { RIVALS } from '../../src/game/rivals.ts';
import { Athlete, B, loadAthlete } from '../../src/game/scene/athlete.ts';
import { Mover, Pose, loadMoves, sample } from '../../src/game/scene/mover.ts';
import type { Intent } from '../../src/game/strokes.ts';

const D = 1 / 120;
const at = (a: number[], p: number) => a.toSorted((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] ?? 0;
learn(RIVALS);
const [asset, library] = await Promise.all([loadAthlete(new URLSearchParams(location.search).get('look') === 'pop' ? '/game/pop/athlete.bin' : '/game/athlete.bin'), loadMoves('/game/moves.bin')]);

/** 一个人的脚步账 */
class Book {
  /** 打完 0.35 秒到对手出手：每一次站住不动（慢于 0.4 米/秒）占多少、最长多久 */
  still: number[] = [];
  longest: number[] = [];
  lasted: number[] = [];
  /** 每一步迈多远（米）、脚在空中多快（米/秒） */
  stride: number[] = [];
  swing: number[] = [];
  /** 身子多快 */
  speed: number[] = [];
  /** 每秒几步，只算身子在动的时候 */
  cadence: number[] = [];
  private back = { n: 0, still: 0, run: 0, most: 0 };
  private feet = [0, 1].map(() => ({ at: new THREE.Vector3(), t: 0, down: false, seen: false }));
  private steps = 0;
  private moving = 0;

  frame(t: number, hip: number, down: boolean[], toe: THREE.Vector3[], recovering: boolean) {
    this.speed.push(hip);
    if (hip > 0.8) this.moving += D;
    down.forEach((on, k) => {
      const f = this.feet[k];
      if (on && !f.down) {
        if (f.seen && t - f.t > 0.04 && t - f.t < 1) {
          const far = Math.hypot(toe[k].x - f.at.x, toe[k].z - f.at.z);
          if (far > 0.05) {
            this.stride.push(far);
            this.swing.push(far / (t - f.t));
          }
        }
        if (hip > 0.8) this.steps++;
      }
      if (on) {
        f.at.copy(toe[k]);
        f.t = t;
        f.seen = true;
      }
      f.down = on;
    });
    const b = this.back;
    if (recovering) {
      b.n++;
      if (hip < 0.4) {
        b.still++;
        b.run++;
        b.most = Math.max(b.most, b.run);
      } else b.run = 0;
    } else this.close();
  }
  /** 一次回位结束，记一笔 */
  private close() {
    const b = this.back;
    if (b.n > 12) {
      this.still.push(b.still / b.n);
      this.longest.push(b.most * D);
      this.lasted.push(b.n * D);
    }
    if (b.n) this.back = { n: 0, still: 0, run: 0, most: 0 };
  }
  /** 换人、换镜头：上一步不算 */
  lift() {
    for (const f of this.feet) f.seen = false;
    this.close();
  }
  rate() {
    return this.steps / Math.max(1e-6, this.moving);
  }
}

const show = (name: string, b: Book) =>
  console.log(`${name} 回位时站住 平均 ${((100 * b.still.reduce((x, y) => x + y, 0)) / Math.max(1, b.still.length)).toFixed(0)}% (共 ${b.still.length} 次，每次 ${at(b.lasted, 0.5).toFixed(2)}/${at(b.lasted, 0.9).toFixed(2)} 秒) 最长 中位/90% ${at(b.longest, 0.5).toFixed(2)}/${at(b.longest, 0.9).toFixed(2)} 秒 | 一步 中位/90/99% ${[0.5, 0.9, 0.99].map((p) => at(b.stride, p).toFixed(2)).join('/')} 米，脚在空中 90/99% ${[0.9, 0.99].map((p) => at(b.swing, p).toFixed(1)).join('/')} 米/秒 | 每秒 ${b.rate().toFixed(1)} 步 | 身子 50/90/99% ${[0.5, 0.9, 0.99].map((p) => at(b.speed, p).toFixed(1)).join('/')} 米/秒`);

// ———— 真人
{
  const a = new Athlete(asset, RIVALS[3].look);
  const pose = new Pose();
  const real = new Book();
  const toes = [new THREE.Vector3(), new THREE.Vector3()];
  for (const m of library.moves) {
    if (m.g === 'serve' || m.k === 'dive') continue;
    const s = library.streams[m.s];
    real.lift();
    const was = new THREE.Vector3();
    const end = m.t[2] > 0 ? m.t[2] : m.t[1];
    for (let t = m.t[0]; t < end; t += D) {
      sample(s, t, pose);
      pose.q.forEach((q, i) => a.rot[i].copy(q));
      a.pos[0].copy(pose.hips);
      a.chain();
      [B.RightToeBase, B.LeftToeBase].forEach((b, k) => toes[k].copy(a.pos[b]));
      const v = t === m.t[0] ? 0 : Math.hypot(pose.hips.x - was.x, pose.hips.z - was.z) / D;
      was.copy(pose.hips);
      if (t > m.t[0]) real.frame(t, v, [0, 1].map((k) => s.plants[k].some((p) => t >= p[0] && t <= p[1])), toes, m.t[2] > 0 && t > m.t[1] + 0.35);
    }
  }
  real.lift();
  show('真人', real);
}

// ———— 游戏
const gaps: number[] = [];
const pulls: number[] = [];
const gains: number[] = [];
const rates: number[] = [];
const bursts: Record<string, number> = {};
const book = new Book();
const worst: [number, string][] = [];
const off: string[] = [];
/** 跑去接球：从对手出手到碰球，每一拍的放映快慢、停在满弓等了多久、多拖了多快（按真实时间算） */
const go = { rate: [] as number[], held: [] as number[], pull: [] as number[], slow: [] as number[] };
function watch(start: number, human: boolean) {
  let seed = start;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const rival = RIVALS[(start * 5) % 9];
  const match = new Match(rival, human ? { random } : { random, demo: RIVALS[(start * 7 + 3) % 9] });
  const people = [match.me, match.foe].map((f, i) => ({ f, book: new Book(), mover: new Mover(new Athlete(asset, i ? rival.look : RIVALS[3].look), library), hip: new THREE.Vector3(), play: '', hit: -9, trail: [] as string[], leg: undefined as undefined | { n: number; slow: number; held: number; from: number; pull: number; clip: number } }));
  let wait = 0;
  let phase = '';
  for (let i = 0; i < 25 / D; i++) {
    if (human) {
      if (match.phase === 'ready' && match.server === 1 && match.wait <= 0) match.press('deep', 0);
      const { due } = match;
      if (due === null) wait = 0;
      else {
        if (!wait) wait = 0.02 + (random() - 0.5) * 0.12;
        if (due < wait) match.press((['deep', 'attack', 'soft'] as Intent[])[Math.floor(random() * 3)], random() * 2 - 1);
      }
    }
    match.step(D);
    const cut = phase !== match.phase;
    phase = match.phase;
    for (const e of match.take()) {
      if (e.type !== 'hit') continue;
      const w = people[e.side === 1 ? 0 : 1];
      w.mover.struck(e.p, e.grip, e.shot.stroke, match.clock);
      w.hit = match.clock;
      const o = people[e.side === 1 ? 1 : 0];
      if (match.shots.length > 1) {
        // 对手出手这一刻：画面上的人离规则里的人多远
        const [gx, gz] = [o.mover.at.x - o.f.body.r * o.f.side, o.mover.at.z - o.f.body.d * o.f.side];
        gaps.push(Math.hypot(gx, gz));
        if (Math.hypot(gx, gz) > 0.6) off.push(`${start} ${match.clock.toFixed(2)}s ${o.f.side === 1 ? '我' : '他'} 差 横${gx.toFixed(1)} 纵${gz.toFixed(1)} 规则(${o.f.body.r.toFixed(1)},${o.f.body.d.toFixed(1)}) 离自己打完 ${(match.clock - o.hit).toFixed(2)} ${o.mover.playing} 走过 ${o.trail.join(' > ')}`);
        o.trail.length = 0;
        const c = o.f.contact;
        if (c && o.f.side === 1) bursts[o.f.dive ? '扑' : o.f.burst > 1 ? `快${o.f.burst}` : '正常'] = (bursts[o.f.dive ? '扑' : o.f.burst > 1 ? `快${o.f.burst}` : '正常'] ?? 0) + 1;
      }
    }
    for (const w of people) {
      const a = w.mover.figure;
      w.mover.update(D, match, w.f);
      w.mover.steps.length = 0;
      const v = Math.hypot(a.pos[0].x - w.hip.x, a.pos[0].z - w.hip.z) / D;
      w.hip.copy(a.pos[0]);
      if (cut) w.book.lift();
      if (match.phase !== 'rally' || cut || match.shots.length < 2) continue;
      const { drag } = w.mover;
      if (drag && w.play !== drag.id) {
        w.play = drag.id;
        w.trail.push(`${w.mover.playing.split(' ')[0]}@${(match.clock - w.hit).toFixed(2)}`);
        pulls.push(drag.go);
        gains.push(drag.back);
      }
      rates.push(w.mover.speed);
      const mine = match.hitter === w.f.side && match.clock - w.hit > 0.35;
      w.book.frame(match.clock, v, [0, 1].map((k) => w.mover.planted(k as 0 | 1)), [B.RightToeBase, B.LeftToeBase].map((b) => a.pos[b]), mine);
      const legging = w.mover.sinceHit < -0.02 && match.hitter !== w.f.side && match.since > 0.1;
      if (legging) {
        const l = (w.leg ??= { n: 0, slow: 0, held: 0, from: match.since, pull: w.mover.drag?.go ?? 0, clip: -w.mover.sinceHit });
        l.n++;
        if (w.mover.speed < 0.7) l.slow++;
        if (v < 0.25) l.held++;
        go.rate.push(w.mover.speed);
      } else if (w.leg) {
        go.held.push(w.leg.held * D);
        go.slow.push(w.leg.slow * D);
        go.pull.push((w.leg.pull * w.leg.clip) / Math.max(0.1, w.leg.n * D));
        w.leg = undefined;
      }
      if (v > 6) worst.push([v, `${start} ${match.clock.toFixed(2)}s ${w.f.side === 1 ? '我' : '他'} ${v.toFixed(1)} 离击球 ${w.mover.sinceHit.toFixed(2)} 拼 ${w.f.burst} ${w.mover.playing}`]);
    }
  }
  for (const w of people) for (const k of ['still', 'longest', 'lasted', 'stride', 'swing', 'speed'] as const) book[k].push(...w.book[k]);
  book['steps'] += people[0].book['steps'] + people[1].book['steps'];
  book['moving'] += people[0].book['moving'] + people[1].book['moving'];
}
for (let s = 1; s < 5; s++) watch(s, false);
for (let s = 5; s < 13; s++) watch(s, true);
show('游戏', book);
console.log(`对手出手时画面和规则差 中位/90/最大 ${[0.5, 0.9, 1].map((p) => at(gaps, p).toFixed(2)).join('/')} 米 | 片段硬拖 跑去 中位/90/最大 ${[0.5, 0.9, 1].map((p) => at(pulls, p).toFixed(1)).join('/')} 回位 ${[0.5, 0.9, 1].map((p) => at(gains, p).toFixed(1)).join('/')} 米/秒 | 放映快慢 10/50/90% ${[0.1, 0.5, 0.9].map((p) => at(rates, p).toFixed(2)).join('/')} | 玩家怎么够到 ${JSON.stringify(bursts)}`);
console.log(worst.toSorted((x, y) => y[0] - x[0]).slice(0, 6).map((r) => r[1]).join('\n'));
console.log(`跑去接球 ${go.held.length} 拍：放映快慢 10/50/90% ${[0.1, 0.5, 0.9].map((p) => at(go.rate, p).toFixed(2)).join('/')} | 慢放(<0.7) 中位/90% ${[0.5, 0.9].map((p) => at(go.slow, p).toFixed(2)).join('/')} 秒 | 身子不动 中位/90% ${[0.5, 0.9].map((p) => at(go.held, p).toFixed(2)).join('/')} 秒 | 多拖 中位/90/最大 ${[0.5, 0.9, 1].map((p) => at(go.pull, p).toFixed(1)).join('/')} 米/秒`);
if (location.hash === '#why') console.log(`对不上的 ${off.length}/${gaps.length}\n${off.filter((_, i) => i % Math.ceil(off.length / 14) === 0).join('\n')}`);
document.title = 'ready';
