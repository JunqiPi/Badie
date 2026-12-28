// 操作只有三样，鼠标和手指一样：
// - 滑：往上 = 高远、挑到后场；往下 = 杀球、往下压；点一下 = 放到网前。滑过门槛就出手，不等松手
// - W A S D 选落点：A 左边线、D 右边线、W 后场、S 前场，两个一起按就是四个角。没按的时候看滑得往哪边斜
// - 空格停顿（手机上按住不动）
// - 右键按住 = 起跳，接着往下滑 = 跳杀。左键往下滑就是站着杀。按晚了来不及跳，也当站着杀（键盘是 E，手机上按住“起跳”往下滑）
// - 手机上落点用左手选：左下角一块小球场，按哪儿就打哪儿（padAim），打出这一拍才收回；右手照旧滑和点
// 自己的球飞过去的时候，滑一下是挪站位：往上 = 往前封网，往下 = 退到后面，横着 = 赌一边。不滑就自动回位。
// 没有鼠标也能打：方向键上、下、左右就是往上滑、往下滑、点一下

import type { Spot } from './body.ts';
import type { Intent } from './strokes.ts';

export type Device = 'mouse' | 'touch';
/** x：右为正；y：往前（离自己远）为正。都是 −1…1 */
export interface Dir {
  x: number;
  y: number;
}

export interface Controls {
  /** slant：滑得往哪边斜，−1…1；没斜就是 0。ago：手指其实是多少秒以前动的 */
  swing(intent: Intent, slant: number, ago: number): void;
  /** 挪站位：滑的方向 */
  stand(dir: Dir): void;
  /** 现在滑一下是打球还是挪站位 */
  turn(): 'swing' | 'stand';
  /** W A S D 按着哪几个 */
  steer(dir: Dir): void;
  pause(): void;
  jump(): void;
  menu(): void;
  device(kind: Device): void;
}

/** 斜到这么多度就算打到边线 */
const FULL = 34;
/** 手指按住不动这么久 = 停顿，秒 */
const HOLD = 0.16;

export function aimOf(dx: number, dy: number) {
  return Math.max(-1, Math.min(1, (Math.atan2(dx, Math.abs(dy)) * 180) / Math.PI / FULL));
}

/** 站位：方向 → 自己场上的位置 */
export const standAt = (dir: Dir): Spot => ({ r: dir.x * 1.25, d: dir.y > 0.3 ? 2.2 : dir.y < -0.3 ? 4.9 : 3.5 });

/**
 * 小球场上按在哪（左上角是 0,0，右下角是 1,1；底边是球网）→ 落点。左右是连着的，远近分后场、中间、网前三档，和 W S 一样。
 * 按出边了算压在边上；正中间也是自己选的，所以 x 不给 0（0 是“没选”，会自动往空的那边偏）
 */
export function padAim(u: number, v: number): Dir {
  const x = Math.max(-1, Math.min(1, (u * 2 - 1) * 1.12));
  return { x: Math.abs(x) < 0.14 ? 0.01 : x, y: v < 0.36 ? 1 : v > 0.68 ? -1 : 0 };
}

const SWINGS: Record<string, Intent> = { ArrowUp: 'deep', ArrowDown: 'attack', ArrowLeft: 'soft', ArrowRight: 'soft', Enter: 'soft' };
const AXES: Record<string, [number, number]> = { KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0] };

/** leap：手机上的“起跳”按钮，按住接着往下滑就是跳杀，和电脑上的右键一样 */
export function listen(element: HTMLElement, controls: Controls, leap?: HTMLElement | null) {
  let id = -1;
  let x = 0;
  let y = 0;
  let lastX = 0;
  let lastY = 0;
  let t = 0;
  let used = false;
  /** 这一下按的是右键 */
  let right = false;
  let rightAt = -9e9;
  let timer = 0;
  const threshold = () => Math.max(16, Math.min(30, Math.min(element.clientWidth, element.clientHeight) * 0.045));

  const down = (e: PointerEvent) => {
    const mouse = e.pointerType === 'mouse';
    controls.device(mouse ? 'mouse' : 'touch');
    // 新按下去的手指说了算：另一只手搭在屏幕上、上一下的松手没收到，都不能让后面的全不管用
    if (mouse && e.button !== 0 && e.button !== 2) return;
    right = e.currentTarget === leap || (mouse && e.button === 2);
    if (right) {
      rightAt = performance.now();
      controls.jump();
    }
    id = e.pointerId;
    x = lastX = e.clientX;
    y = lastY = e.clientY;
    t = e.timeStamp;
    used = false;
    try {
      element.setPointerCapture(id);
    } catch {
      // 指针已经抬起来了
    }
    window.clearTimeout(timer);
    if (!mouse && !right) timer = window.setTimeout(() => id !== -1 && !used && Math.hypot(lastX - x, lastY - y) < threshold() && controls.pause(), HOLD * 1000);
  };

  const move = (e: PointerEvent) => {
    if (e.pointerId !== id || used) return;
    lastX = e.clientX;
    lastY = e.clientY;
    const dx = lastX - x;
    const dy = lastY - y;
    const far = Math.hypot(dx, dy);
    if (far < threshold()) return;
    used = true;
    window.clearTimeout(timer);
    if (controls.turn() === 'stand') {
      const side = Math.abs(dx) > Math.abs(dy) * 1.2;
      return controls.stand({ x: side ? Math.sign(dx) : 0, y: side ? 0 : -Math.sign(dy) });
    }
    controls.swing(dy <= Math.abs(dx) * 0.2 ? 'deep' : 'attack', aimOf(dx, dy), 0);
  };

  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = -1;
    window.clearTimeout(timer);
    // 没滑动就松手：点了一下
    if (right) rightAt = performance.now();
    if (!used && !right && controls.turn() === 'swing') controls.swing('soft', 0, Math.min(0.08, Math.max(0, (e.timeStamp - t) / 1000)));
  };
  const cancel = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = -1;
    window.clearTimeout(timer);
  };
  // 右键是拿来起跳的：松手时浏览器的菜单不许弹出来，滑到别处松手也一样
  const quiet = (e: Event) => (id !== -1 || performance.now() - rightAt < 600 || element.contains(e.target as Node)) && e.preventDefault();

  const keys = new Set<string>();
  const steer = () => {
    let dx = 0;
    let dy = 0;
    for (const k of keys) {
      dx += AXES[k][0];
      dy += AXES[k][1];
    }
    controls.steer({ x: dx, y: dy });
  };
  const keydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      return controls.menu();
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // 焦点在按钮上时，空格和回车归按钮
    if ((e.code === 'Space' || e.code === 'Enter') && (e.target as HTMLElement).closest?.('button, a, input, select')) return;
    if (!(e.code in SWINGS) && !(e.code in AXES) && e.code !== 'Space' && e.code !== 'KeyE') return;
    e.preventDefault();
    if (e.repeat) return;
    if (e.code in AXES) {
      keys.add(e.code);
      steer();
    } else if (e.code === 'Space') controls.pause();
    else if (e.code === 'KeyE') controls.jump();
    else if (controls.turn() === 'stand') {
      if (e.code !== 'Enter') controls.stand({ x: e.code === 'ArrowLeft' ? -1 : e.code === 'ArrowRight' ? 1 : 0, y: e.code === 'ArrowUp' ? 1 : e.code === 'ArrowDown' ? -1 : 0 });
    } else controls.swing(SWINGS[e.code], 0, 0);
  };
  const keyup = (e: KeyboardEvent) => {
    if (keys.delete(e.code)) steer();
  };
  const blur = () => {
    if (!keys.size) return;
    keys.clear();
    steer();
  };

  element.addEventListener('pointerdown', down);
  leap?.addEventListener('pointerdown', down);
  element.addEventListener('pointermove', move);
  element.addEventListener('pointerup', up);
  element.addEventListener('pointercancel', cancel);
  window.addEventListener('contextmenu', quiet);
  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', blur);
  return () => {
    window.clearTimeout(timer);
    element.removeEventListener('pointerdown', down);
    leap?.removeEventListener('pointerdown', down);
    element.removeEventListener('pointermove', move);
    element.removeEventListener('pointerup', up);
    element.removeEventListener('pointercancel', cancel);
    window.removeEventListener('contextmenu', quiet);
    window.removeEventListener('keydown', keydown);
    window.removeEventListener('keyup', keyup);
    window.removeEventListener('blur', blur);
  };
}
