// 操作只有一根手指：
// - 快划一下：往上 = 打到后场，往下 = 往下压，点一下 = 放短；斜着划就是打左边、右边。第一次玩的人划一下就懂
// - 按住再拖：对面场上出来一个落点圈，拖到哪、松手就打到哪。按住本身就是停顿，最后一刻换地方就是假动作
// - 自己的球飞过去以后拖：定下一拍在哪等。提前往一边靠 = 赌对方打那边
// 键盘：方向键打球（左右 + 上下、空格），W A S D 站位

import type { Spot } from './body.ts';
import type { Intent } from './strokes.ts';

export interface Controls {
  /** ago：手指其实是多少秒以前动的。target：指定的落点（对方的坐标） */
  swing(intent: Intent, aim: number, held: boolean, ago: number, target?: Spot): void;
  /** 正在瞄的落点；null = 不瞄了 */
  aim(at: { intent: Intent; aim: number; target: Spot } | null): void;
  /** 挪等球的位置，−1…1（右、后为正）；null = 不管了 */
  place(at: { right: number; back: number } | null): void;
  hold(on: boolean): void;
  /** 现在手指是用来打球，还是用来站位 */
  turn(): 'swing' | 'place';
  quit(): void;
}

/** 斜到这么多度就算打到边线 */
const FULL = 34;
const HOLD = 0.17;

export function aimOf(dx: number, dy: number) {
  return Math.max(-1, Math.min(1, (Math.atan2(dx, Math.abs(dy)) * 180) / Math.PI / FULL));
}

/** 落点有多深 → 是哪种打法：近的放短，半场的往下压，后面的打高打远 */
export const intentAt = (d: number): Intent => (d < 2.35 ? 'soft' : d < 4.75 ? 'attack' : 'deep');

/** 拖了屏幕的多少 → 对面的落点。没拖就是网前正中，往上推越推越深 */
export function targetOf(dx: number, dy: number, width: number, height: number) {
  const x = Math.max(-2.45, Math.min(2.45, (dx / Math.min(width, 620)) * 8.5));
  const d = Math.max(0.5, Math.min(6.45, 1.1 + (-dy / Math.min(height, 900)) * 21));
  return { intent: intentAt(d), aim: Math.max(-1, Math.min(1, x / 2.27)), target: { r: -x, d } };
}

export function listen(element: HTMLElement, controls: Controls) {
  let id = -1;
  let x = 0;
  let y = 0;
  let lastX = 0;
  let lastY = 0;
  let t = 0;
  let used = false;
  let held = false;
  let placing = false;
  let timer = 0;

  const size = () => Math.min(element.clientWidth, element.clientHeight);
  const threshold = () => Math.max(18, Math.min(34, size() * 0.055));
  const aiming = () => targetOf(lastX - x, lastY - y, element.clientWidth, element.clientHeight);

  /** 从这一刻起，手指是用来打球的 */
  const arm = (now: number) => {
    x = lastX;
    y = lastY;
    t = now;
    used = held = placing = false;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (id === -1 || used || placing) return;
      held = true;
      x = lastX;
      y = lastY;
      controls.hold(true);
      controls.aim(aiming());
    }, HOLD * 1000);
  };
  const drop = () => {
    id = -1;
    window.clearTimeout(timer);
    controls.aim(null);
    controls.hold(false);
  };

  const down = (e: PointerEvent) => {
    if (id !== -1 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    id = e.pointerId;
    x = lastX = e.clientX;
    y = lastY = e.clientY;
    try {
      element.setPointerCapture(id);
    } catch {
      // 指针已经抬起来了
    }
    if (controls.turn() === 'place') {
      window.clearTimeout(timer);
      placing = true;
      used = held = false;
      t = e.timeStamp;
    } else arm(e.timeStamp);
  };

  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    lastX = e.clientX;
    lastY = e.clientY;
    if (placing) {
      // 对方出手了，手指还按着：接着就是打球
      if (controls.turn() === 'swing') return arm(e.timeStamp);
      const s = Math.min(230, size() * 0.42);
      const right = Math.max(-1, Math.min(1, (lastX - x) / s));
      const back = Math.max(-1, Math.min(1, (lastY - y) / s));
      if (Math.hypot(right, back) > 0.1) controls.place({ right, back });
      return;
    }
    if (used) return;
    if (held) return controls.aim(aiming());
    const dx = lastX - x;
    const dy = lastY - y;
    if (Math.hypot(dx, dy) < threshold()) return;
    used = true;
    window.clearTimeout(timer);
    // 过了门槛就出手，不等手抬起来
    controls.swing(dy <= Math.abs(dx) * 0.2 ? 'deep' : 'attack', aimOf(dx, dy), false, 0);
  };

  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    // 站位时手指一直没动，对方出手后才松开：算点了一下
    const late = placing && controls.turn() === 'swing';
    if (held) {
      const a = aiming();
      controls.swing(a.intent, a.aim, true, 0, a.target);
    } else if (!used && (!placing || late)) controls.swing('soft', 0, false, late ? 0 : Math.min(0.08, Math.max(0, (e.timeStamp - t) / 1000)));
    placing = false;
    drop();
  };
  const cancel = (e: PointerEvent) => {
    if (e.pointerId === id) drop();
  };

  const keys = new Set<string>();
  const axis = (more: string, less: string) => (keys.has(more) ? 1 : 0) - (keys.has(less) ? 1 : 0);
  const intents: Record<string, Intent> = { ArrowUp: 'deep', ArrowDown: 'attack', Space: 'soft', Enter: 'soft' };
  const stand = /^Key[WASD]$/;
  const keydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return controls.quit();
    // 焦点在按钮上时，空格和回车归按钮
    if ((e.target as HTMLElement).closest?.('button, a, input, select')) return;
    if (!(e.code in intents) && !/^Arrow(Left|Right)$/.test(e.code) && !stand.test(e.code)) return;
    e.preventDefault();
    keys.add(e.code);
    if (stand.test(e.code)) controls.place({ right: axis('KeyD', 'KeyA'), back: axis('KeyS', 'KeyW') });
    else if (!e.repeat && e.code in intents) controls.swing(intents[e.code], axis('ArrowRight', 'ArrowLeft') * 0.85, false, 0);
  };
  const keyup = (e: KeyboardEvent) => {
    keys.delete(e.code);
    if (stand.test(e.code)) {
      const at = { right: axis('KeyD', 'KeyA'), back: axis('KeyS', 'KeyW') };
      controls.place(at.right || at.back ? at : null);
    }
  };
  const blur = () => keys.clear();

  element.addEventListener('pointerdown', down);
  element.addEventListener('pointermove', move);
  element.addEventListener('pointerup', up);
  element.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', blur);
  return () => {
    window.clearTimeout(timer);
    element.removeEventListener('pointerdown', down);
    element.removeEventListener('pointermove', move);
    element.removeEventListener('pointerup', up);
    element.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', keydown);
    window.removeEventListener('keyup', keyup);
    window.removeEventListener('blur', blur);
  };
}
