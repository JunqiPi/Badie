// 把全部球员排在一起看：正面、背面、涂黑。node scripts/game/crew.mjs 输出.png（在 web/ 下跑）
import * as THREE from 'three';
import { Athlete, B, loadAthlete } from '../../src/game/scene/athlete.ts';
import { CREW, toy } from '../../src/game/scene/crew.ts';
import { CAST } from '../../src/game/scene/pop.ts';
import { screen, SUN } from '../../src/game/scene/toon.ts';

const q = new URLSearchParams(location.search);
const names = q.get('who')?.split(',') ?? Object.keys(CREW);
const [W, H] = [Number(q.get('w') ?? 200), Number(q.get('h') ?? 400)];
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.setClearColor('#b2b8ff');
screen.value.set(W, H);
SUN.set(-2.2, 6.5, 7).normalize();
const camera = new THREE.PerspectiveCamera((Math.atan(1.29 / 7) * 360) / Math.PI, W / H, 0.05, 50);
camera.position.set(0, 1.42, 7);
camera.lookAt(0, 1.20, 0);
const asset = await loadAthlete('/game/pop/athlete.bin');
const sheet = document.createElement('canvas');
const views = [0, 180];
sheet.width = W * names.length;
sheet.height = H * views.length + H / 2;
const c = sheet.getContext('2d')!;
document.body.append(sheet);
for (const [i, name] of names.entries()) {
  const scene = new THREE.Scene();
  const look = name in CAST ? CAST[name as keyof typeof CAST] : toy({ ...CAST.boy, who: name, name, number: `${i + 1}` });
  const man = new Athlete(asset, look);
  scene.add(man.root);
  await Promise.all([man.hair.ready.catch(() => console.error('no hair', name)), man.clothed]);
  for (const r of man.rot) r.identity();
  man.pos[0].copy(man.rest[0]);
  for (const [side, k] of [['Right', 1], ['Left', -1]] as const) for (const bone of ['Arm', 'ForeArm', 'Hand'] as const) man.rot[B[`${side}${bone}`]].setFromAxisAngle(new THREE.Vector3(0, 0, 1), k * 0.3);
  man.chain();
  man.apply();
  views.forEach((turn, v) => {
    man.root.rotation.y = (-turn * Math.PI) / 180;
    man.face.draw('calm', 1, 0);
    man.apply();
    renderer.render(scene, camera);
    c.drawImage(renderer.domElement, i * W, v * H);
    // 比赛里的大小，涂黑
    if (v === 1) {
      const small = document.createElement('canvas');
      small.width = W; small.height = H;
      const s = small.getContext('2d')!;
      s.drawImage(renderer.domElement, 0, 0);
      const px = s.getImageData(0, 0, W, H);
      for (let k = 0; k < px.data.length; k += 4) { const on = Math.abs(px.data[k] - 178) + Math.abs(px.data[k + 1] - 184) + Math.abs(px.data[k + 2] - 255) > 12; px.data[k] = on ? 20 : 236; px.data[k + 1] = on ? 8 : 230; px.data[k + 2] = on ? 24 : 240; }
      s.putImageData(px, 0, 0);
      c.drawImage(small, i * W + W / 4, H * 2, W / 2, H / 2);
    }
  });
}
(window as unknown as { sheet: string }).sheet = sheet.toDataURL('image/png');
document.title = 'ready';
