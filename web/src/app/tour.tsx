// 新手引导：第一次到“发现”时带着点一遍。暗下来的遮罩挖一个洞亮出真的按钮，旁边一个提示框，亲手点了才往下走。
// 看过（先不用、跳过、走完）记在本机的 tour.done；走到哪一步只放内存。“我 › 新手引导”可以再看一遍
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { currentLocale, t } from './i18n';
import { Icon } from './icons';
import { DayCard } from './PlayerCard';
import { timeOf } from './time';

export type TourStep = 'welcome' | 'swipe' | 'plus' | 'quickMatch' | 'groups' | 'match' | 'finish';
const order: TourStep[] = ['welcome', 'swipe', 'plus', 'quickMatch', 'groups', 'match', 'finish'];
/** “约一场”菜单里的三步：遮罩放进菜单的 <dialog>（浏览器的顶层），才盖得住菜单 */
export const inMenu = (step: TourStep | null) => step === 'quickMatch' || step === 'groups' || step === 'match';

const DONE = 'tour.done';
function tourDone() {
  try {
    return localStorage.getItem(DONE) === '1';
  } catch {
    return true; // 存不了就不打扰
  }
}

let step: TourStep | null = null;
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => (listeners.add(f), () => listeners.delete(f));
function go(next: TourStep | null) {
  step = next;
  if (!next) {
    try {
      localStorage.setItem(DONE, '1');
    } catch {}
  }
  listeners.forEach((f) => f());
}

export const useTourStep = () => useSyncExternalStore(subscribe, () => step, () => null);

/** 从“我 › 新手引导”再看一遍：不再问，直接从示例卡开始 */
export const startTour = () => go('swipe');

/** 亮着的东西被点了：是这一步的目标就往下走，返回 true（菜单里的行这时不跳转） */
export function tourTap(target: TourStep) {
  if (step !== target) return false;
  go(order[order.indexOf(target) + 1]);
  return true;
}

/** 每一步的进度行和那句话 */
const copy: Partial<Record<TourStep, [number, string, string]>> = {
  swipe: [1, 'Nearby', 'Swipe right to invite, left to skip. Try it on this sample card.'],
  plus: [2, 'Set up a game', 'Games, groups and matches all start here.'],
  quickMatch: [2, 'Set up a game', 'Pick a day, time and venue. You’ll get a notification when someone matches.'],
  groups: [3, 'Groups', 'For games at the same time every week. Members sign up for each session, and when it’s full they join the waitlist.'],
  match: [4, 'Match', 'Run a round robin or knockout. Enter scores, and the standings and next games update.'],
};

/** 这一步要亮出来的真按钮：挂着 data-tour 的、看得见的那个（手机是底栏加号，桌面是顶栏按钮） */
function targetOf(step: TourStep) {
  return [...document.querySelectorAll<HTMLElement>(`[data-tour="${step}"]`)].find((el) => el.getClientRects().length > 0);
}

/** 引导本身：放在外壳里，只给资料填完的登录用户。home：现在在“发现” */
export function Tour({ home, menu }: { home: boolean; menu: RefObject<HTMLDialogElement | null> }) {
  const current = useTourStep();

  // 还没看过：到了“发现”、上面没有别的弹窗时出欢迎卡
  useEffect(() => {
    if (!home || current || tourDone()) return;
    const timer = setInterval(() => {
      if (document.querySelector('dialog[open]')) return;
      clearInterval(timer);
      go('welcome');
    }, 800);
    return () => clearInterval(timer);
  }, [home, current]);

  // 菜单被关掉了（点外面、关闭按钮）：退回加号那步
  useEffect(() => {
    const dialog = menu.current;
    const closed = () => inMenu(step) && go('plus');
    dialog?.addEventListener('close', closed);
    return () => dialog?.removeEventListener('close', closed);
  }, [menu]);

  // Esc 跳过；方向键不让底下的卡片叠滑走（示例卡那步自己接方向键）
  useEffect(() => {
    if (!current) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        go(null);
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [current]);

  // 焦点：要点真按钮的那几步放在真按钮上（读屏顺带读那句话），其余放在提示框上
  useEffect(() => {
    if (!current) return;
    const target = current === 'finish' ? undefined : targetOf(current);
    if (!target) return document.getElementById('tour-tip')?.focus();
    target.setAttribute('aria-describedby', 'tour-text');
    target.focus();
    return () => target.removeAttribute('aria-describedby');
  }, [current]);

  if (!current) return null;
  const host = inMenu(current) ? menu.current : document.body;
  if (!host) return null;
  return createPortal(
    // 整层不接点击，只有暗层、提示框和按钮接：洞里的点击才穿得过去
    <div className="pointer-events-none fixed inset-0 z-50 text-ink">
      {current === 'welcome' ? <Welcome /> : current === 'swipe' ? <Swipe /> : <Spotlight key={current} step={current} />}
    </div>,
    host,
  );
}

/** 整屏暗下来（墨色 62%） */
const Dim = () => <div aria-hidden="true" className="absolute inset-0 bg-[#17140f]/62" />;

/** 提示框：墨色底、米白字、黄绿虚线边，一看就不是 App 里的按钮 */
function Tip({ step, style, children }: { step: TourStep; style?: CSSProperties; children?: ReactNode }) {
  const [n, name, text] = copy[step] ?? [0, '', 'That’s it. To see this again, open Me and tap Quick tour.'];
  return (
    <div id="tour-tip" role="dialog" aria-labelledby="tour-text" tabIndex={-1} style={style}
         className="pointer-events-auto grid gap-1.5 rounded-[16px] border-2 border-dashed border-lime bg-[#17140f] p-4 text-on-bar shadow-card outline-none transition-opacity duration-[var(--dur-2)] starting:opacity-0">
      {/* 进度行，右上角“跳过”（最后一步没有） */}
      {n > 0 && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-caption font-black text-lime">{`${n} / 4 · ${t(name)}`}</p>
          <button type="button" onClick={() => go(null)} className="button button-sm button-quiet min-h-8!">{t('Skip')}</button>
        </div>
      )}
      <p id="tour-text" className="text-headline">{t(text)}</p>
      {(inMenu(step) || step === 'plus') && <p className="text-footnote text-on-bar/75">{t(step === 'plus' ? 'Tap + to continue.' : 'Tap the highlighted option to continue.')}</p>}
      {children}
    </div>
  );
}

/** 第一步：居中一张卡，问要不要带着走一遍 */
function Welcome() {
  return (
    <div className="pointer-events-auto absolute inset-0 grid place-items-center p-4">
      <Dim />
      <div id="tour-tip" role="dialog" aria-labelledby="tour-text" tabIndex={-1}
           className="sticker relative grid w-full max-w-sm animate-pop gap-5 p-6 outline-none">
        <p id="tour-text" className="text-title3">{t('Here’s a quick look at how Badie works. It takes about 30 seconds.')}</p>
        <div className="grid gap-2">
          <button type="button" onClick={() => go('swipe')} className="button button-lg">{t('Start')}</button>
          <button type="button" onClick={() => go(null)} className="button button-quiet">{t('Skip')}</button>
        </div>
      </div>
    </div>
  );
}

const SWIPE = 110;

/** 下一个周六上午 10 点到 12 点（示例卡名字下面那一行） */
function sampleTime() {
  const start = new Date();
  start.setDate(start.getDate() + ((6 - start.getDay() + 7) % 7 || 7));
  start.setHours(10, 0, 0, 0);
  const end = new Date(start.getTime() + 2 * 3600000);
  const weekday = new Intl.DateTimeFormat(currentLocale(), { weekday: 'short' }).format(start);
  return `${weekday} ${timeOf(start.toISOString())}–${timeOf(end.toISOString())} · ${t('Doubles')}`;
}

/** 示例卡：引导自己画的一张（不是发现页真的卡叠，不调后端），左上角“示例”，左右滑过一定距离就飞走。键盘用卡片下面两个小按钮或方向键 */
function Swipe() {
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [gone, setGone] = useState<'left' | 'right'>();
  const start = useRef(0);
  const [label] = useState(sampleTime);

  function fly(side: 'left' | 'right') {
    if (gone) return;
    setGone(side);
    // 系统开了“减少动态效果”就不等飞走动画
    setTimeout(() => go('plus'), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') fly('left');
      else if (event.key === 'ArrowRight') fly('right');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const down = (event: PointerEvent) => {
    if (gone) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = event.clientX;
    setDragging(true);
  };
  const move = (event: PointerEvent) => dragging && setX(event.clientX - start.current);
  const up = () => {
    setDragging(false);
    if (Math.abs(x) > SWIPE) fly(x > 0 ? 'right' : 'left');
    else setX(0);
  };
  const offset = gone === 'left' ? -1.2 * innerWidth : gone === 'right' ? 1.2 * innerWidth : x;

  return (
    <div className="pointer-events-auto absolute inset-0 overflow-y-auto">
      <Dim />
      <div className="relative mx-auto grid w-full max-w-sm justify-items-center gap-3 px-4 pt-[max(4rem,8dvh)] pb-6">
        <div
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          style={{
            transform: `translateX(${offset}px) rotate(${offset / 25}deg)`,
            transition: dragging && !gone ? 'none' : 'transform 220ms var(--ease-out)',
          }}
          className="h-[min(24rem,46dvh)] w-[min(19rem,100%)] cursor-grab touch-none rounded-[var(--radius-card)] outline-3 outline-offset-4 outline-lime select-none active:cursor-grabbing"
        >
          <DayCard person={{ id: 'tour-sample', nickname: 'Sam', tag: null, rating: 3, avatar: null, card_color: 'peach', card_photo: null }} label={t('Sample')} details={[label]} />
        </div>
        {/* 键盘、读屏：点这两个也算滑了 */}
        <div className="flex gap-2">
          <button type="button" onClick={() => fly('left')} className="button button-sm button-quiet min-h-8! text-caption!">
            <Icon name="x" className="size-3" />{t('Skip')}
          </button>
          <button type="button" onClick={() => fly('right')} className="button button-sm min-h-8! text-caption!">
            <Icon name="heart" className="size-3" />{t('Invite')}
          </button>
        </div>
        <Tip step="swipe" />
      </div>
    </div>
  );
}

type Box = { x: number; y: number; w: number; h: number; r: number };
const PAD = 6;

/** 圆角矩形的洞（外面一整块暗层，evenodd 挖空） */
const hole = ({ x, y, w, h, r }: Box) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`;

/** 挖洞亮出真按钮的那几步：洞里的点击穿透给真按钮（最后一步除外），洞外点了没用 */
function Spotlight({ step }: { step: TourStep }) {
  const [box, setBox] = useState<Box | null>(null);

  // 目标的真实位置：每帧量一次（菜单滑上来、滚动、窗口变大小都跟着），变了才重画。还没量到时只有暗层和提示框
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      const el = targetOf(step);
      const rect = el?.getBoundingClientRect();
      const next = el && rect?.width ? (() => {
        const w = rect.width + 2 * PAD;
        const h = rect.height + 2 * PAD;
        const r = Math.min(Math.max(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, 8) + PAD, w / 2, h / 2);
        return { x: rect.left - PAD, y: rect.top - PAD, w, h, r };
      })() : null;
      setBox((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  }, [step]);

  // 提示框：放在洞的上方或下方，哪边地方大放哪边；左右离屏幕边 16px
  const { clientWidth: width, clientHeight: height } = document.documentElement;
  const tipWidth = Math.min(width - 32, 360);
  const left = box ? Math.min(Math.max(box.x + box.w / 2 - tipWidth / 2, 16), width - tipWidth - 16) : (width - tipWidth) / 2;
  const below = !box || height - (box.y + box.h) > box.y;
  const style = { position: 'absolute', width: tipWidth, left, ...(box ? (below ? { top: box.y + box.h + 12 } : { bottom: height - box.y + 12 }) : { top: '40%' }) } as const;

  return (
    <>
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
        <path d={`M0 0H99999V99999H0Z${box ? hole(box) : ''}`} fillRule="evenodd" className="pointer-events-auto fill-[#17140f]/62" />
        {box && (
          <rect x={box.x - 1.5} y={box.y - 1.5} width={box.w + 3} height={box.h + 3} rx={box.r + 1.5} fill={step === 'finish' ? 'transparent' : 'none'} stroke="#d4f33f" strokeWidth="3"
                className={step === 'finish' ? 'pointer-events-auto' : ''} />
        )}
      </svg>
      <Tip step={step} style={style}>
        {step === 'finish' && <button type="button" onClick={() => go(null)} className="button mt-2">{t('Find players')}</button>}
      </Tip>
    </>
  );
}
