// 操作只有一个：划一下。
// 往上划 = 打到后场，往下划 = 往下压，点一下 = 放短；斜着划就是打左边、右边。跑位是自动的。
// 方向来自手划的方向，不来自早晚（早晚只影响打得好不好），这样第一次玩的人划一下就懂

import type { Intent } from './strokes.ts';

export interface Controls {
  /** ago：手指其实是多少秒以前动的 */
  swing(intent: Intent, aim: number, held: boolean, ago: number): void;
  hold(on: boolean): void;
  quit(): void;
}

/** 斜到这么多度就算打到边线 */
const FULL = 34;
const HOLD = 0.2;

export function aimOf(dx: number, dy: number) {
  return Math.max(-1, Math.min(1, (Math.atan2(dx, Math.abs(dy)) * 180) / Math.PI / FULL));
}

export function listen(target: HTMLElement, controls: Controls) {
  let id = -1;
  let x = 0;
  let y = 0;
  let t = 0;
  let used = false;
  let held = false;
  let timer = 0;

  const threshold = () => Math.max(18, Math.min(34, Math.min(target.clientWidth, target.clientHeight) * 0.055));

  const down = (e: PointerEvent) => {
    if (id !== -1 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    id = e.pointerId;
    x = e.clientX;
    y = e.clientY;
    t = e.timeStamp;
    used = held = false;
    try {
      target.setPointerCapture(id);
    } catch {
      // 指针已经抬起来了
    }
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (id === -1 || used) return;
      held = true;
      controls.hold(true);
    }, HOLD * 1000);
  };

  const move = (e: PointerEvent) => {
    if (e.pointerId !== id || used) return;
    const dx = e.clientX - x;
    const dy = e.clientY - y;
    if (Math.hypot(dx, dy) < threshold()) {
      // 按着慢慢挪：起点跟着走，真正划的那一下才算方向
      if (held) {
        x += dx * 0.15;
        y += dy * 0.15;
      }
      return;
    }
    used = true;
    window.clearTimeout(timer);
    // 过了门槛就出手，不等手抬起来
    controls.swing(dy <= Math.abs(dx) * 0.2 ? 'deep' : 'attack', aimOf(dx, dy), held, 0);
    controls.hold(false);
  };

  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = -1;
    window.clearTimeout(timer);
    if (!used) controls.swing('soft', 0, held, held ? 0 : Math.min(0.08, Math.max(0, (e.timeStamp - t) / 1000)));
    controls.hold(false);
  };
  const cancel = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = -1;
    window.clearTimeout(timer);
    controls.hold(false);
  };

  const keys = new Set<string>();
  const side = () => (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
  const intents: Record<string, Intent> = { ArrowUp: 'deep', KeyW: 'deep', ArrowDown: 'attack', KeyS: 'attack', Space: 'soft', Enter: 'soft' };
  const keydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return controls.quit();
    // 焦点在按钮上时，空格和回车归按钮
    if ((e.target as HTMLElement).closest?.('button, a, input, select')) return;
    if (!(e.code in intents) && !/^(Arrow(Left|Right)|Key[AD])$/.test(e.code)) return;
    e.preventDefault();
    keys.add(e.code);
    if (!e.repeat && e.code in intents) controls.swing(intents[e.code], side() * 0.85, false, 0);
  };
  const keyup = (e: KeyboardEvent) => keys.delete(e.code);
  const blur = () => keys.clear();

  target.addEventListener('pointerdown', down);
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', up);
  target.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', blur);
  return () => {
    window.clearTimeout(timer);
    target.removeEventListener('pointerdown', down);
    target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', up);
    target.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', keydown);
    window.removeEventListener('keyup', keyup);
    window.removeEventListener('blur', blur);
  };
}
