// 三种操作，规则一样：方向定往哪，键定打什么。
// - 键盘：W A S D（方向键也行）是方向，J 往下压、K 放短、L 打高远，空格停顿。
//   球朝你来的时候，方向 = 落点；你的球飞过去的时候，方向 = 下一拍在哪等（往前封网、往后退、往一边赌）
// - 鼠标：指着对面场上哪儿就打到哪儿，左键出手，右键停顿；自己的球飞过去时，点自己这边就去那儿等
// - 手指：左边按住拖 = 方向，右边三个按钮打球；快划一下也能打：往上 = 高远，往下 = 往下压，点一下 = 放短

import type { Spot } from './body.ts';
import type { Intent } from './strokes.ts';

export type Device = 'keys' | 'mouse' | 'touch';
/** x：右为正；y：往前（离自己远）为正。都是 −1…1 */
export interface Dir {
  x: number;
  y: number;
}

export interface Controls {
  /** dir：划出来的方向，不给就用现在按着的方向。ago：手指其实是多少秒以前动的 */
  swing(intent: Intent, dir: Dir | null, ago: number): void;
  /** 方向变了。fresh = 刚按下去的（按住没松手的不算重新选站位） */
  steer(dir: Dir, fresh: boolean): void;
  /** 鼠标指着画面上的哪儿（离画布左上角多少像素） */
  point(x: number, y: number): void;
  click(): void;
  pause(): void;
  menu(): void;
  /** 摇杆：从哪儿按下去、拖了多少；null = 松手了 */
  stick(at: { x: number; y: number; dx: number; dy: number } | null): void;
  device(kind: Device): void;
}

/** 斜到这么多度就算打到边线 */
const FULL = 34;
/** 拖出这么多像素，摇杆就到头 */
const STICK = 46;

export function aimOf(dx: number, dy: number) {
  return Math.max(-1, Math.min(1, (Math.atan2(dx, Math.abs(dy)) * 180) / Math.PI / FULL));
}

/** 落点有多深 → 是哪种打法：近的放短，半场的往下压，后面的打高打远 */
export const intentAt = (d: number): Intent => (d < 2.35 ? 'soft' : d < 4.75 ? 'attack' : 'deep');

/** 鼠标指着的地方 → 对面的落点：指出界了就收到线里面 */
export function aimAt(at: Spot): { intent: Intent; aim: number; target: Spot } {
  const r = Math.max(-2.45, Math.min(2.45, at.r));
  const d = Math.max(0.5, Math.min(6.45, at.d));
  return { intent: intentAt(d), aim: Math.max(-1, Math.min(1, -r / 2.27)), target: { r, d } };
}

/** 站位：方向 → 自己场上的位置 */
export const standAt = (dir: Dir): Spot => ({ r: dir.x * 1.25, d: dir.y > 0.3 ? 2.2 : dir.y < -0.3 ? 4.9 : 3.5 });

export const KEYS: Record<string, Intent> = { KeyJ: 'attack', KeyK: 'soft', KeyL: 'deep' };
const AXES: Record<string, [number, number]> = {
  KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0],
  ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
};

export function listen(element: HTMLElement, controls: Controls) {
  // ———— 手指和鼠标

  interface Touch {
    x: number;
    y: number;
    lastX: number;
    lastY: number;
    t: number;
    kind: 'stick' | 'swipe';
    used: boolean;
  }
  const touches = new Map<number, Touch>();
  const threshold = () => Math.max(18, Math.min(34, Math.min(element.clientWidth, element.clientHeight) * 0.055));
  const local = (e: PointerEvent) => {
    const box = element.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top] as const;
  };

  const swipe = (f: Touch) => {
    f.used = true;
    const dx = f.lastX - f.x;
    const dy = f.lastY - f.y;
    controls.swing(dy <= Math.abs(dx) * 0.2 ? 'deep' : 'attack', { x: aimOf(dx, dy), y: 0 }, 0);
  };

  const down = (e: PointerEvent) => {
    const [x, y] = local(e);
    if (e.pointerType === 'mouse') {
      controls.device('mouse');
      controls.point(x, y);
      if (e.button === 0) controls.click();
      else if (e.button === 2) controls.pause();
      return;
    }
    controls.device('touch');
    const busy = [...touches.values()].some((f) => f.kind === 'stick');
    touches.set(e.pointerId, { x, y, lastX: x, lastY: y, t: e.timeStamp, used: false, kind: !busy && x < element.clientWidth * 0.45 ? 'stick' : 'swipe' });
    try {
      element.setPointerCapture(e.pointerId);
    } catch {
      // 手指已经抬起来了
    }
  };

  const move = (e: PointerEvent) => {
    const [x, y] = local(e);
    if (e.pointerType === 'mouse') {
      controls.device('mouse');
      controls.point(x, y);
      return;
    }
    const f = touches.get(e.pointerId);
    if (!f) return;
    f.lastX = x;
    f.lastY = y;
    const dx = x - f.x;
    const dy = y - f.y;
    if (f.kind === 'stick') {
      // 刚按下就甩开的是划，不是推摇杆
      if (e.timeStamp - f.t < 130) return;
      controls.stick({ x: f.x, y: f.y, dx, dy });
      controls.steer({ x: Math.max(-1, Math.min(1, dx / STICK)), y: Math.max(-1, Math.min(1, -dy / STICK)) }, true);
      return;
    }
    // 过了门槛就出手，不等手抬起来
    if (!f.used && Math.hypot(dx, dy) >= threshold()) swipe(f);
  };

  const up = (e: PointerEvent) => {
    const f = touches.get(e.pointerId);
    if (!f) return;
    touches.delete(e.pointerId);
    const far = Math.hypot(f.lastX - f.x, f.lastY - f.y);
    const ago = (e.timeStamp - f.t) / 1000;
    if (f.kind === 'stick') {
      controls.stick(null);
      controls.steer({ x: 0, y: 0 }, false);
      if (ago > 0.2) return;
      if (far >= threshold()) return swipe(f);
    }
    if (!f.used && far < threshold()) controls.swing('soft', null, Math.min(0.08, Math.max(0, ago)));
  };
  const cancel = (e: PointerEvent) => {
    if (touches.get(e.pointerId)?.kind === 'stick') {
      controls.stick(null);
      controls.steer({ x: 0, y: 0 }, false);
    }
    touches.delete(e.pointerId);
  };
  const quiet = (e: Event) => e.preventDefault();

  // ———— 键盘

  const keys = new Set<string>();
  const dir = (): Dir => {
    let x = 0;
    let y = 0;
    for (const k of keys) {
      x += AXES[k]?.[0] ?? 0;
      y += AXES[k]?.[1] ?? 0;
    }
    return { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
  };
  const keydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      return controls.menu();
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // 焦点在按钮上时，空格和回车归按钮
    if ((e.code === 'Space' || e.code === 'Enter') && (e.target as HTMLElement).closest?.('button, a, input, select')) return;
    if (!(e.code in KEYS) && !(e.code in AXES) && e.code !== 'Space') return;
    e.preventDefault();
    if (e.repeat) return;
    if (e.code in AXES) {
      keys.add(e.code);
      controls.steer(dir(), true);
    } else {
      controls.device('keys');
      if (e.code === 'Space') controls.pause();
      else controls.swing(KEYS[e.code], null, 0);
    }
  };
  const keyup = (e: KeyboardEvent) => {
    if (keys.delete(e.code)) controls.steer(dir(), false);
  };
  const blur = () => {
    if (!keys.size) return;
    keys.clear();
    controls.steer({ x: 0, y: 0 }, false);
  };

  element.addEventListener('pointerdown', down);
  element.addEventListener('pointermove', move);
  element.addEventListener('pointerup', up);
  element.addEventListener('pointercancel', cancel);
  element.addEventListener('contextmenu', quiet);
  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', blur);
  return () => {
    element.removeEventListener('pointerdown', down);
    element.removeEventListener('pointermove', move);
    element.removeEventListener('pointerup', up);
    element.removeEventListener('pointercancel', cancel);
    element.removeEventListener('contextmenu', quiet);
    window.removeEventListener('keydown', keydown);
    window.removeEventListener('keyup', keyup);
    window.removeEventListener('blur', blur);
  };
}
