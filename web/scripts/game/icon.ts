// 画 App 图标：人物用游戏里的模型拍，底色和羽毛球是画上去的。用 icon.mjs 跑
import * as THREE from 'three';
import type { Look } from '../../src/game/rivals.ts';
import { Athlete, B, loadAthlete } from '../../src/game/scene/athlete.ts';
import type { Mood } from '../../src/game/scene/face.ts';
import { GIRL } from '../../src/game/scene/pop.ts';
import { screen, SUN } from '../../src/game/scene/toon.ts';

const N = 2048;
const INK = '#17140f', YELLOW = '#ffd322', PINK = '#ff5a9d', NIGHT = '#3d1c8f', CREAM = '#fff6e8', COURT = '#0b86b8', MINT = '#7ff0c0';
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setSize(N, N);
renderer.setClearColor(0, 0);
// 墨线按小图的粗细算，放大以后线才够粗
screen.value.set(N / 2.9, N / 2.9);
SUN.set(-2.2, 6.5, 7).normalize();
const scene = new THREE.Scene();
const sun = new THREE.DirectionalLight('#fff', 1);
sun.position.copy(SUN).multiplyScalar(12);
scene.add(sun);
const asset = await loadAthlete('/game/pop/athlete.bin');

interface Shot { back: string; rays: string; dots: string; face: Partial<NonNullable<Look['face']>>; mood: Mood; open?: number; turn: number; tilt: number; lean: number; far: number; x: number; y: number; ball: [x: number, y: number, size: number, angle: number] }

/** 一颗画出来的羽毛球：球托朝右，原点在中间，长约 2 */
function shuttle(c: CanvasRenderingContext2D, line: number) {
  c.lineJoin = c.lineCap = 'round';
  c.strokeStyle = INK;
  const skirt = () => {
    c.beginPath();
    c.moveTo(0.34, -0.3);
    c.lineTo(-0.86, -0.72);
    for (let i = 0; i < 5; i++) {
      const y = -0.72 + i * 0.288;
      c.quadraticCurveTo(-1.16 - Math.sin(((i + 0.5) / 5) * Math.PI) * 0.06, y + 0.1, -0.9 - Math.sin(((i + 1) / 5) * Math.PI) * 0.04, y + 0.288);
    }
    c.lineTo(0.34, 0.3);
    c.closePath();
  };
  skirt();
  c.fillStyle = '#ffffff';
  c.fill();
  c.save();
  c.clip();
  c.fillStyle = '#cdbcff';
  c.beginPath();
  c.moveTo(0.4, 0.06); c.lineTo(-1.3, 0.3); c.lineTo(-1.3, 1); c.lineTo(0.4, 1);
  c.fill();
  c.lineWidth = line * 0.62;
  for (let i = 1; i < 5; i++) { c.beginPath(); c.moveTo(0.34, -0.3 + i * 0.12); c.lineTo(-1, -0.72 + i * 0.288); c.stroke(); }
  c.restore();
  skirt();
  c.lineWidth = line;
  c.stroke();
  c.beginPath();
  c.moveTo(0.3, -0.34); c.lineTo(0.52, -0.34);
  c.bezierCurveTo(1.12, -0.34, 1.12, 0.34, 0.52, 0.34);
  c.lineTo(0.3, 0.34);
  c.closePath();
  c.fillStyle = CREAM;
  c.fill();
  c.save();
  c.clip();
  c.fillStyle = PINK;
  c.fillRect(0.2, -1, 0.24, 2);
  c.restore();
  c.stroke();
}

async function make(o: Shot) {
  const out = document.createElement('canvas');
  out.width = out.height = N;
  const c = out.getContext('2d')!;
  c.fillStyle = o.back;
  c.fillRect(0, 0, N, N);
  c.fillStyle = o.dots;
  for (let y = 0; y < 26; y++) for (let x = 0; x < 26; x++) { const r = 34 - (x + 25 - y) * 1.15; if (r > 3) { c.beginPath(); c.arc(x * 84 + (y % 2) * 42, N - y * 84, r, 0, 7); c.fill(); } }
  const [bx, by, size, angle] = o.ball;
  // 头后面的一圈尖角：把脸托出来
  c.save();
  c.translate(N * 0.5, N * 0.44);
  c.beginPath();
  for (let i = 0; i < 36; i++) { const r = (i % 2 ? 0.5 : 0.66 + 0.07 * Math.sin(i * 2.4)) * N, a = (i / 36) * Math.PI * 2 + 0.05; c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  c.closePath();
  c.fillStyle = o.rays;
  c.fill();
  c.restore();

  const look = { ...GIRL, face: { eyes: 'plain', brows: 'plain', mouth: 'plain', extra: 'none', ...o.face } } as Look;
  const man = new Athlete(asset, look);
  scene.add(man.root);
  await Promise.all([man.hair.ready, man.clothed]);
  man.pos[0].copy(man.rest[0]);
  man.root.rotation.y = (-o.turn * Math.PI) / 180;
  man.rot[B.Head].setFromEuler(new THREE.Euler(o.lean, 0, o.tilt));
  for (const [side, k] of [['Right', 1], ['Left', -1]] as const) for (const bone of ['Arm', 'ForeArm', 'Hand'] as const) man.rot[B[`${side}${bone}`]].setFromAxisAngle(new THREE.Vector3(0, 0, 1), k * 0.5);
  man.chain();
  man.apply();
  man.racket.visible = false;
  man.face.draw(o.mood, o.open ?? 1, 0);
  const camera = new THREE.PerspectiveCamera(16, 1, 0.05, 50);
  const head = man.root.localToWorld(man.at?.[B.Head]?.clone?.() ?? new THREE.Vector3(0, 1.35, 0));
  camera.position.set(o.x, head.y + o.y + 0.06, o.far);
  camera.lookAt(o.x, head.y + o.y, 0);
  renderer.render(scene, camera);
  c.drawImage(renderer.domElement, 0, 0);
  scene.remove(man.root);

  c.save();
  c.translate(bx * N, by * N);
  c.rotate(angle);
  c.scale(size * N, size * N);
  shuttle(c, 0.1);
  c.restore();
  const small = document.createElement('canvas');
  small.width = small.height = 1024;
  const s = small.getContext('2d')!;
  s.imageSmoothingQuality = 'high';
  s.drawImage(out, 0, 0, 1024, 1024);
  return small.toDataURL('image/png');
}

const down = (d: number) => (d * Math.PI) / 180;
(window as unknown as { shots: Record<string, string> }).shots = {
  a: await make({ back: '#ff9a1f', rays: YELLOW, dots: '#ff8000', face: { mouth: 'grin' }, mood: 'focus', turn: -14, tilt: -0.1, lean: 0, far: 2.06, x: -0.028, y: 0.222, ball: [0.255, 0.785, 0.185, down(-45)] }),
  b: await make({ back: '#2c1270', rays: '#6a35d8', dots: NIGHT, face: { mouth: 'grin' }, mood: 'focus', turn: -14, tilt: -0.1, lean: 0, far: 2.06, x: -0.028, y: 0.222, ball: [0.255, 0.785, 0.185, down(-45)] }),
  c: await make({ back: COURT, rays: MINT, dots: '#2aa5d6', face: { mouth: 'grin' }, mood: 'focus', turn: -14, tilt: -0.1, lean: 0, far: 2.06, x: -0.028, y: 0.222, ball: [0.255, 0.785, 0.185, down(-45)] }),
};
document.title = 'ready';
