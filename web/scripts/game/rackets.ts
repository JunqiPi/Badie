// 24 把球拍排成一张：看外形、花纹、墨线对不对，和手机版的 Racks.Print 对着看。用 rackets.mjs 跑
import * as THREE from 'three';
import { RACKETS } from '../../src/game/kit.ts';
import { makeRacket } from '../../src/game/scene/gear.ts';
import { screen, SUN } from '../../src/game/scene/toon.ts';

const W = 2000, H = 2100, COLS = 8;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.setClearColor('#6a3cc0', 1);
screen.value.set(W / 2, H / 2);
SUN.set(-2.2, 6.5, 7).normalize();
const scene = new THREE.Scene();
const sun = new THREE.DirectionalLight('#fff', 1);
sun.position.copy(SUN).multiplyScalar(12);
scene.add(sun, new THREE.AmbientLight('#fff', 0.6));
const step = 0.33, tall = 0.88;
RACKETS.forEach((r, i) => {
  const made = makeRacket({ ...r, strings: '#fbfaf4', design: r });
  made.group.position.set((i % COLS - (COLS - 1) / 2) * step, (1 - Math.floor(i / COLS)) * tall - 0.24, 0);
  made.group.rotation.y = 0.35;
  made.tick(1.3);
  scene.add(made.group);
});
const high = 1.5 * tall + 0.04, wide = high * W / H;
const eye = new THREE.OrthographicCamera(-wide, wide, high, -high, 0.1, 10);
eye.position.z = 4;
renderer.render(scene, eye);
Object.assign(window, { shot: renderer.domElement.toDataURL('image/png'), count: `${RACKETS.length} 把，${renderer.info.render.calls} 次绘制，${renderer.info.render.triangles} 个三角` });
document.title = 'ready';
