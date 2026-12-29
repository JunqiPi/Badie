// 发球前站对了没有：node scripts/game/motion.mjs serve。连着打整局，量每一分准备发球时两个人离该站的地方多远、球离发球的人多远（米）
import { Mover, loadMoves } from '../../src/game/scene/mover';
import { Athlete, loadAthlete } from '../../src/game/scene/athlete';
import { RIVALS } from '../../src/game/rivals';
import { Match, learn } from '../../src/game/match';

learn(RIVALS);
const [asset, library] = await Promise.all([loadAthlete(new URLSearchParams(location.search).get('look') === 'pop' ? '/game/pop/athlete.bin' : '/game/athlete.bin'), loadMoves('/game/moves.bin')]);
const off: number[] = [];
const ball: number[] = [];
const bad: string[] = [];
for (let g = 1; g <= 2; g++) {
  let seed = g * 7919;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const match = new Match(RIVALS[g * 2 - 1], { random, demo: RIVALS[(g * 7 + 3) % 9], target: 11 });
  const people = [match.me, match.foe].map((f) => ({ f, mover: new Mover(new Athlete(asset, RIVALS[3].look), library) }));
  let ready = 0;
  for (let i = 0; i < 60 * 160 && match.phase !== 'over'; i++) {
    match.step(1 / 60);
    for (const e of match.take()) if (e.type === 'hit') people[e.side === 1 ? 0 : 1].mover.struck(e.p, e.grip, e.shot.stroke, match.clock);
    for (const w of people) w.mover.update(1 / 60, match, w.f);
    ready = match.phase === 'ready' ? ready + 1 : 0;
    if (ready !== 12) continue;
    for (const { f, mover } of people) {
      const away = Math.hypot(mover.at.x - f.side * f.home.r, mover.at.z - f.side * f.home.d);
      off.push(away);
      const held = match.server === f.side ? Math.hypot(match.shuttle.p.x - mover.at.x, match.shuttle.p.z - mover.at.z) : 0;
      if (held) ball.push(held);
      if (away > 0.9 || held > 1.1) bad.push(`第 ${g} 局 ${match.score[1]}:${match.score[-1]} ${f.side === 1 ? '我' : '他'}${held ? '发球' : '接发'} 离该站的地方 ${away.toFixed(2)}，离球 ${held.toFixed(2)}`);
    }
  }
}
const top = (a: number[]) => Math.max(...a).toFixed(2);
console.log(`发球前 ${ball.length} 次：人离该站的地方最远 ${top(off)} 米，球离发球的人最远 ${top(ball)} 米；站错 ${bad.length} 次\n${bad.slice(0, 12).join('\n')}`);
document.title = 'ready';
