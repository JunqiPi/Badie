// 拍一段两个电脑对打，一帧一帧算，不看真实时间。用 film.mjs 跑
import * as THREE from 'three';
import type { CutIn, CutKind } from '../../src/game/scene/cutin.ts';
import type { CupId } from '../../src/game/cup.ts';
import { CAST } from '../../src/game/scene/pop.ts';
import { Match, learn } from '../../src/game/match.ts';
import { RIVALS } from '../../src/game/rivals.ts';
import { OPPONENTS } from '../../src/game/roster.ts';
import { B } from '../../src/game/scene/athlete.ts';
import { Stage } from '../../src/game/scene/stage.ts';
import type { View } from '../../src/game/scene/stage.ts';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => Number(q.get(k) ?? d);
// 固定的随机数：同一个 seed 每次都是同一局
let s = num('seed', 1) >>> 0;
Math.random = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const [w, h] = [num('w', 720), num('h', 1280)];
let clock = 0;
const hits: string[] = [];
const canvas = document.getElementById('c') as HTMLCanvasElement;
canvas.style.width = `${w}px`;
canvas.style.height = `${h}px`;
const stage = new Stage(canvas, { calm: true, quality: 1, onEvent: (e) => { if (e.type === 'hit') hits.push(`${clock.toFixed(1)} ${e.side === 1 ? '自己' : '对面'} ${JSON.stringify(e).slice(0, 160)}`); } });
await stage.load('/game/', '#ff5fa8');
const who = (k: string, d: number) => OPPONENTS.find((r) => r.name.toLowerCase() === q.get(k)) ?? RIVALS[num(k, d)] ?? RIVALS[d];
// star：自己这边换成新玩家的样子（粉头发那位），打法还是 me= 这个人
const [a, b] = [who('foe', 8), who('me', 7)].map((r, i) => (i && q.has('star') ? { ...r, name: 'You', look: CAST.girl } : r));
learn([a, b]);
const match = new Match(a, { demo: b, target: 11 });
stage.resize(w, h);
stage.play(match, a, (q.get('view') ?? 'behind') as View, 'You');
// detail=face|hair|back：更衣室里对着头看
if (q.has('detail')) stage.detail = q.get('detail') as typeof stage.detail;
// 发型和衣服到齐了再拍
await Promise.all([stage.me, stage.foe].flatMap((m) => [m.figure.hair.ready, m.figure.clothed]));
const step = 1 / num('fps', 30);
for (let i = 0; i < num('skip', 0) / step; i++, clock += step) stage.tick(step);
// find=smash：往后找自己这边第 nth 次这种球，记下时间
let found = -1;
if (q.has('find')) for (let left = num('nth', 1), i = 0; found < 0 && i < 200 / step; i++, clock += step) {
  const was = hits.length;
  stage.tick(step);
  if (hits.slice(was).some((h) => h.includes('自己') && h.includes(`"stroke":"${q.get('find')}`)) && --left === 0) found = clock;
}
// win=舞的名字：打完以后的庆祝（side=-1 是输），cup=city|national|masters 带奖杯；enter：出场
if (q.has('win')) await stage.rehearse();
if (q.has('win')) stage.celebrate(num('side', 1) as 1 | -1, q.get('win')!, q.get('cup') as CupId | null);
if (q.has('enter')) stage.enter(() => {});
for (let i = 0; i < num('then', 0) / step; i++, clock += step) stage.tick(step);
Object.assign(window, {
  stage, match, hits, found,
  // cut=smash|save|finish：切一张特写进来；side=-1 是对面的
  cutin() {
    const s = stage as unknown as { cut: CutIn; renderer: THREE.WebGLRenderer; scene: THREE.Scene };
    const mine = num('side', 1) === 1;
    (mine ? stage.me : stage.foe).figure.face.draw(q.get('cut') === 'finish' ? 'happy' : 'effort', 1, 0);
    s.cut.play(q.get('cut') as CutKind, (mine ? stage.me : stage.foe).figure, mine, s.renderer, s.scene);
  },
  next(n = 1) {
    for (let i = 0; i < n; i++) stage.tick(step);
    // near=角度：贴着自己这边的人拍，0 是正面，180 是背后；on=RightHand 对着那根骨头
    if (q.has('near')) {
      const { root, pos } = stage.me.figure;
      const { x, y, z } = q.has('on') ? root.localToWorld(new THREE.Vector3().copy(pos[B[q.get('on') as keyof typeof B]])) : stage.me.at;
      const a = (num('near', 180) * Math.PI) / 180;
      stage.camera.fov = num('fov', 30);
      stage.camera.filmOffset = num('shift', 0);
      stage.camera.position.set(x - Math.sin(a) * num('far', 5), q.has('on') ? y + num('up', 0) : num('up', 1.5), z - Math.cos(a) * num('far', 5));
      stage.camera.lookAt(x, y + num('aim', 0.15), z);
      stage.camera.updateProjectionMatrix();
    }
    stage.render();
    return canvas.toDataURL('image/jpeg', 0.93);
  },
});
document.title = 'ready';
