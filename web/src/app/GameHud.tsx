// 打球时画面上的东西：记分牌、底下一行操作、大字、暂停菜单。规则和三维都不在这里

import { useEffect, useId, useRef, type PointerEvent, type ReactNode, type Ref } from 'react';
import type { Device } from '../game/input';
import type { Look, Rival } from '../game/rivals';
import { POP, PORTRAITS } from '../game/style';
import type { Intent, Stroke } from '../game/strokes';
import type { Steer } from '../game/course';
import { controls, strokeName } from '../game/words';
import { t } from './i18n';
import { Icon, type IconName } from './icons';

/** 李、程按各语言写法翻译；其他人的名字都照原样 */
const TRANSLATED = new Set(['You', 'Li', 'Cheng']);
export const personName = (name: string) => (TRANSLATED.has(name) ? t(name) : name);

/** 1–9 级是球馆里的人，后面是世界巡回赛 */
export const levelText = (r: Rival) => r.clone ? `${t('Level {n}', { n: r.level })} · ${t('Ghost')}` : !r.city ? t('Online') : (r.level > 9 ? t('World Tour') : `${t('Level {n}', { n: r.level })} · ${t(r.city)}`);

type Way = 'up' | 'down' | 'tap' | 'jump';
const WAY: Record<Intent, Way> = { deep: 'up', attack: 'down', soft: 'tap' };
/** 三种打法的颜色，和场上球的尾巴一样 */
const TINT: Record<Way, string> = { up: 'bg-sky', down: 'bg-butter', tap: 'bg-lime', jump: 'bg-peach' };
const wayText = (way: Way, touch: boolean) => (way === 'up' ? t('Swipe up') : way === 'down' ? t('Swipe down') : way === 'jump' ? (touch ? t('Jump') : t('Right button, swipe down')) : touch ? t('Tap') : t('Click'));

/** 手势：鼠标按着左键往上、往下、点一下；手机上是一根手指 */
export function Gesture({ way, touch, className = 'size-9' }: { way: Way; touch: boolean; className?: string }) {
  const y = way === 'up' ? 25 : way === 'down' || way === 'jump' ? 15 : 20;
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" className={`shrink-0 rounded-xl border-2 border-stroke text-on-accent ${TINT[way]} ${className}`} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      {touch ? <circle cx="20" cy={y} r="5.5" fill="currentColor" stroke="none" /> : (
        <g transform={`translate(${way === 'tap' ? 0 : -7} 0)`}>
          <rect x="13" y="10" width="14" height="20" rx="7" fill="#fff" />
          <path d={way === 'jump' ? 'M20 10v7.5h7V17a7 7 0 0 0-7-7Z' : 'M20 10v7.5H13V17a7 7 0 0 1 7-7Z'} fill="currentColor" />
        </g>
      )}
      {way === 'tap' ? (touch ? <circle cx="20" cy="20" r="11" /> : <path d="M9.5 9.5 7 7M8 15H4.6M15 7V4" />)
        : touch ? <path d={way === 'up' ? 'M20 15V7M15.5 11 20 6.5 24.5 11' : 'M20 25v8M15.5 29l4.5 4.5 4.5-4.5'} />
          : <path d={way === 'up' ? 'M30 28V12M25.5 16.5 30 12l4.5 4.5' : 'M30 12v16M25.5 23.5 30 28l4.5-4.5'} />}
    </svg>
  );
}

const Key = ({ children, on = false, wide = false, small = false }: { children: ReactNode; on?: boolean; wide?: boolean; small?: boolean }) => (
  <kbd className={`grid place-items-center rounded-lg border-2 border-stroke text-footnote font-black shadow-[0_2px_0_var(--color-shadow)] ${small ? 'size-6' : 'h-7'} ${wide ? 'px-2.5' : small ? '' : 'w-7'} ${on ? 'bg-lime text-on-accent' : 'bg-surface text-ink'}`}>{children}</kbd>
);

/** 球场下面那一行：怎么打。手机上没有，靠教学和提示 */
export function Keys({ dir, used }: { dir: { x: number; y: number }; used: { intent: Intent; key: number; jump?: boolean } | null }) {
  return (
    <div className="game-keys" aria-hidden="true">
      {([['up', 'High clear'], ['down', 'Smash'], ['jump', 'Jump smash'], ['tap', 'Net shot']] as const).map(([way, name]) => {
        const on = used && (used.jump && used.intent === 'attack' ? 'jump' : WAY[used.intent]) === way;
        return (
          <span key={on ? `${way}${used.key}` : way} className={`flex items-center gap-2 ${on ? 'animate-pop' : ''}`}>
            <Gesture way={way} touch={false} />
            <span className="grid leading-tight"><b>{t(name)}</b><span className="text-footnote text-ink-secondary">{wayText(way, false)}</span></span>
          </span>
        );
      })}
      <span className="flex items-center gap-2.5">
        <span className="grid grid-cols-3 gap-0.5">
          <span /><Key small on={dir.y > 0}>W</Key><span />
          <Key small on={dir.x < 0}>A</Key><Key small on={dir.y < 0}>S</Key><Key small on={dir.x > 0}>D</Key>
        </span>
        <b>{t('Aim')}</b>
      </span>
      <span className="flex items-center gap-2"><Key wide>{t('Space')}</Key><b>{t('Hold')}</b></span>
    </div>
  );
}

/**
 * 手机上选落点：对面半场的缩小版，左手拇指按哪儿就打哪儿。对手站在哪也画在上面，好往空的地方打。
 * 两个点的位置每帧由 CourtGame 的 guide 写进 --x --y（0–1），不走 React
 */
export function AimPad({ pad, teach, onAim, onLift }: { pad: Ref<HTMLDivElement>; teach: boolean; onAim: (u: number, v: number) => void; onLift: () => void }) {
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    onAim((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
  };
  return (
    <div
      ref={pad} hidden aria-hidden="true" className="game-aim"
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); at(e); }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && at(e)}
      onPointerUp={onLift} onPointerCancel={onLift}
    >
      <svg viewBox="0 0 104 124" className="absolute inset-0 size-full" fill="none" stroke="#fff" strokeWidth="2">
        <path d="M8 8h88v108M8 116V8M8 17h88M8 84h88M52 8v76" opacity="0.8" />
        <path d="M3 116h98" strokeWidth="5" />
      </svg>
      <u />
      <i data-dot="foe" />
      <i data-dot="aim" />
      {teach && <b>{t('Tap to aim')}</b>}
    </div>
  );
}

/** 球衣的轮廓；花纹照三维里的画（src/game/scene/toon.ts） */
const TEE = 'M19 6 5 13l5 13 6-2.5V50h24V23.5l6 2.5 5-13-14-7c-1.5 4-4.5 6-9 6s-7.5-2-9-6Z';
const lift = (c: string) => (c === '#17140f' ? '#2b2733' : c);
export function Tee({ look, children, className }: { look: Pick<Look, 'shirt' | 'trim' | 'print' | 'dye'>; children?: ReactNode; className: string }) {
  const id = useId();
  const dye = lift(look.dye ?? look.shirt);
  const line = (d: string, width: number) => <path d={d} fill="none" stroke={dye} strokeWidth={width} />;
  return (
    <svg viewBox="0 0 56 56" aria-hidden="true" className={className}>
      <clipPath id={id}><path d={TEE} /></clipPath>
      <path d={TEE} fill={lift(look.shirt)} />
      <g clipPath={`url(#${id})`} fill={dye}>
        {look.print === 'sash' ? line('M10 2 46 54', 8)
          : look.print === 'chevron' ? <>{line('M0 8 28 24 56 8', 4)}{line('M0 16 28 32 56 16', 4)}</>
          : look.print === 'halves' ? <path d="M28 0h28v56H28z" />
          : look.print === 'stripes' ? <path d="M6 0h4v56H6zM14 0h4v56h-4zM22 0h4v56h-4zM30 0h4v56h-4zM38 0h4v56h-4zM46 0h4v56h-4z" />
          : look.print === 'bolt' ? line('m6 32 7-6 7 6 7-6 7 6 7-6 7 6', 4)
          : look.print === 'hoops' ? <path d="M0 18h56v5H0zM0 28h56v5H0zM0 38h56v5H0zM0 48h56v5H0z" />
          : look.print === 'panel' ? <path d="M0 0h21v56h-5l3-28-3-8ZM56 0H35l2 20-3 8 3 28h19z" />
          : look.print === 'fade' ? <><path d="M0 42h56v14H0z" />{[[38, 2.6], [33, 2], [28, 1.4], [23.5, 0.9]].map(([y, r], i) => Array.from({ length: 10 }, (_, k) => <circle key={`${i}-${k}`} cx={4 + k * 5.2 + (i % 2) * 2.6} cy={y} r={r} />))}</>
          : look.print === 'tiger' ? line('M4 14c8 0 8 4 16 3M52 14c-8 0-8 4-16 3M12 26c5-1 7 3 13 1M44 26c-5-1-7 3-13 1M14 35c5-1 6 3 11 2M42 35c-5-1-6 3-11 2M14 44c5-1 7 3 12 1M42 44c-5-1-7 3-12 1', 3)
          : look.print === 'koi' ? <path d="M14 4c8 2 14 10 9 17s-8 1-11 8L0 24V4ZM36 24c7-2 12 5 8 12s-12 2-13 10-2 6-2 6h22V28Z" />
          : look.print === 'stars' ? <path d="m17 16 1 3 3 1-3 1-1 3-1-3-3-1 3-1ZM34 24l1.2 3.3 3.3 1.2-3.3 1.2-1.2 3.3-1.2-3.3-3.3-1.2 3.3-1.2ZM22 34l1 3 3 1-3 1-1 3-1-3-3-1 3-1ZM41 12l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1ZM35 41l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8Z" />
          : null}
        <path d="M19 6c1.5 4 4.5 6 9 6s7.5-2 9-6M9.5 26 16 23.3M46.5 26 40 23.3" fill="none" stroke={lift(look.trim)} strokeWidth="4.5" />
      </g>
      <path d={TEE} fill="none" stroke="#17140f" strokeWidth="2.5" strokeLinejoin="round" />
      {children}
    </svg>
  );
}

/** 球员头像：新画风才有，名单里没有的人回 null */
export function Portrait({ who = '', className }: { who?: string; className: string }) {
  const i = POP ? PORTRAITS.indexOf(who) : -1;
  return i < 0 ? null : <i aria-hidden="true" className={`block shrink-0 rounded-xl border-2 border-stroke bg-no-repeat ${className}`} style={{ backgroundImage: 'url(/game/pop/icons/faces.webp)', backgroundSize: `${PORTRAITS.length * 100}% 100%`, backgroundPositionX: `${(i / (PORTRAITS.length - 1)) * 100}%` }} />;
}

/** 号码衣；名单里的球员在新画风里是头像 */
export function Shirt({ look, n, small = false }: { look: Look; n: number; small?: boolean }) {
  if (POP && look.who && PORTRAITS.includes(look.who)) return <Portrait who={look.who} className={small ? 'size-11' : 'size-16'} />;
  return (
    <span aria-hidden="true" className={`relative grid shrink-0 place-items-center ${small ? 'size-10' : 'size-14'}`}>
      <Tee look={look} className="absolute inset-0 size-full" />
      <b className={`relative font-black ${small ? 'mt-1.5 text-subhead' : 'mt-2 text-title3'}`} style={{ color: '#17140f', WebkitTextStroke: '3px #fff', paintOrder: 'stroke fill' }}>{n}</b>
    </span>
  );
}

export function HudButton({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="button pointer-events-auto button-quiet size-11 min-h-0! rounded-full! p-0!">
      <Icon name={icon} className="size-5" />
    </button>
  );
}

/** 记分牌：像转播画面一样放在左上角。发球的人前面有个点，名字下面是体力 */
/** 网络好不好：三格、两格、一格 */
const Bars = ({ n }: { n: number }) => (
  <span role="img" aria-label={n > 2 ? t('Good connection') : n > 1 ? t('Fair connection') : t('Slow connection')} title={n > 2 ? t('Good connection') : n > 1 ? t('Fair connection') : t('Slow connection')} className="flex h-3 shrink-0 items-end gap-0.5">
    {[1, 2, 3].map((i) => <i key={i} className={`w-[3px] rounded-[1px] ${i > n ? 'bg-white/25' : n > 2 ? 'bg-lime' : n > 1 ? 'bg-butter' : 'bg-[#ff7d6b]'}`} style={{ height: `${i * 33}%` }} />)}
  </span>
);

export function Board({ rows }: { rows: { name: string; score: number; serving: boolean; mine: boolean; legs: Ref<HTMLElement>; bars?: number }[] }) {
  return (
    <div className="game-board">
      {rows.map((r) => (
        <div key={r.mine ? 'me' : 'foe'} data-mine={r.mine || undefined} className="game-row">
          <span className={`size-2 rounded-full ${r.serving ? 'bg-lime' : ''}`} />
          <span className="grid gap-1 py-1.5">
            <span className="flex min-w-0 items-center gap-1.5"><span className="truncate text-subhead font-bold">{r.name}</span>{r.bars !== undefined && <Bars n={r.bars} />}</span>
            <span className="flex items-center gap-1">
              <Icon name="bolt" className="size-3 shrink-0 opacity-80" />
              <span ref={r.legs} role="meter" aria-label={t('Stamina')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={100} className="game-legs"><i /><i /><i /></span>
            </span>
          </span>
          <b key={r.score} className="game-score"><i>{r.score}</i></b>
        </div>
      ))}
    </div>
  );
}

export interface Call {
  /** 关了击球反馈也要出来：对方回来了这种 */
  always?: boolean;
  text: string;
  /** 小一号的第二行：时速、连着几拍 */
  more?: string;
  tone: 'lime' | 'surface' | 'peach' | 'hot';
  /** 大字：完美杀球、拦截、救到了 */
  big?: boolean;
  key: number;
}
const TONE: Record<Call['tone'], string> = { lime: 'bg-lime', surface: 'bg-white', peach: 'bg-peach', hot: 'bg-[var(--game-hot,#ff7d6b)]' };

export const Callout = ({ call }: { call: Call }) => (
  <div key={call.key} className={`game-call ${call.big ? 'game-call-big' : ''}`}>
    <p className={TONE[call.tone]}>{call.text}</p>
    {call.more && <span>{call.more}</span>}
  </div>
);

export interface CutText {
  title: string;
  name: string;
  /** 时速，出手前还不知道就没有 */
  more: string;
  mine: boolean;
  shape: string;
  long: number;
  key: number;
}
/** 特写上的字：贴着画面里那块色带的下沿，同一个斜度、同一个快慢（game/scene/cutin.ts 的 PLACE） */
export const CutLine = ({ cut }: { cut: CutText }) => (
  <div key={cut.key} aria-hidden="true" data-mine={cut.mine || undefined} data-shape={cut.shape} className="game-cut" style={{ animationDuration: `${cut.long}s` }}>
    <span>{cut.name}</span>
    <b>{cut.title}</b>
    {cut.more && <i>{cut.more}</i>}
  </div>
);

/** 第一场：球到面前放慢，告诉你怎么滑、会怎样 */
export function Teach({ lesson, stroke, device }: { lesson: Intent; stroke: Stroke; device: Device }) {
  const touch = device === 'touch';
  return (
    <div className="sticker animate-pop flex items-center gap-3.5 py-3 pr-6 pl-3">
      <Gesture way={WAY[lesson]} touch={touch} className="size-14" />
      <div>
        <p className="text-title3">{wayText(WAY[lesson], touch)} · {t(strokeName[stroke])}</p>
      </div>
    </div>
  );
}

/** 轮到你发球。short＝提示关了，只写这一句 */
export function Serve({ device, short = false }: { device: Device; short?: boolean }) {
  const touch = device === 'touch';
  return (
    <div className="sticker animate-pop flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 px-4 py-2.5 font-bold">
      <b>{t('Your serve')}</b>
      {!short && ([['tap', 'Low serve'], ['up', 'High serve']] as const).map(([way, name]) => (
        <span key={way} className="flex items-center gap-2"><Gesture way={way} touch={touch} className="size-8" />{t(name)}</span>
      ))}
    </div>
  );
}

/** 按 Esc 出来的菜单 */
export function PauseMenu({ online, touch, steer, first, onResume, onChange, onLeave, onView, onFull, onSteer, hints, onHints, feedback, onFeedback, onLearn, away }: {
  online: boolean;
  /** 离开这一场去哪：换人、练别的、回对阵图 */
  away: string;
  touch: boolean;
  steer: Steer;
  onSteer: (steer: Steer) => void;
  hints: boolean;
  onHints: (on: boolean) => void;
  feedback: boolean;
  onFeedback: (on: boolean) => void;
  /** 再走一遍新手关；联机、排位里没有 */
  onLearn?: () => void;
  /** 现在是自己的视角 */
  first: boolean;
  onResume: () => void;
  onChange: () => void;
  onLeave: () => void;
  onView: () => void;
  onFull: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={box} aria-labelledby="paused" onCancel={(e) => { e.preventDefault(); onResume(); }} className="sticker animate-sheet m-auto w-[min(30rem,calc(100vw-1.5rem))] p-5 text-ink backdrop:bg-black/45">
      <div className="grid gap-4">
        <h2 id="paused" className="text-title2">{online ? t('Menu') : t('Paused')}</h2>
        <Controls touch={touch} />
        {touch && <SteerChoice steer={steer} onSteer={onSteer} />}
        <div className="grid gap-1">
          <Toggle name={t('Shot feedback')} on={feedback} onChange={onFeedback} />
          <Toggle name={t('Hints')} on={hints} onChange={onHints} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" autoFocus onClick={onResume} className="button button-lg col-span-2"><Icon name="play" className="size-5" />{t('Resume')}</button>
          <button type="button" onClick={onView} className="button button-quiet px-2!">{first ? t('Full court view') : t('First person')}</button>
          <button type="button" onClick={onFull} className="button button-quiet px-2!">{t('Full screen')}</button>
          {onLearn && <button type="button" onClick={onLearn} className="button button-quiet col-span-2">{t('Tutorial')}</button>}
          <button type="button" onClick={onChange} className="button button-quiet px-2!">{away}</button>
          <button type="button" onClick={onLeave} className="button button-quiet px-2!">{t('Quit')}</button>
        </div>
      </div>
    </dialog>
  );
}

/** 暂停菜单里的开关 */
function Toggle({ name, on, onChange }: { name: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-subhead font-bold">
      {name}
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} className="relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-stroke bg-surface-muted transition-colors duration-[var(--dur-1)] before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:border-2 before:border-stroke before:bg-white before:transition-transform before:duration-[var(--dur-2)] checked:bg-lime checked:before:translate-x-5" />
    </label>
  );
}

/** 暂停菜单里：手机上怎么选落点 */
function SteerChoice({ steer, onSteer }: { steer: Steer; onSteer: (steer: Steer) => void }) {
  return (
    <div role="radiogroup" aria-label={t('Aim')} className="flex flex-wrap items-center gap-2">
      <span className="mr-auto text-subhead font-bold">{t('Aim')}</span>
      {([['slide', 'Swipe'], ['pad', 'Minimap'], ['both', 'Both']] as const).map(([id, name]) => (
        <button key={id} type="button" role="radio" aria-checked={steer === id} onClick={() => onSteer(id)} className={`press min-h-11 rounded-full border-2 border-stroke px-3.5 text-subhead font-bold ${steer === id ? 'bg-lime text-on-accent' : 'bg-surface'}`}>{t(name)}</button>
      ))}
    </div>
  );
}

/** 怎么打：手势和键 */
function Controls({ touch }: { touch: boolean }) {
  return (
    <dl className="grid gap-2.5 rounded-2xl border-2 border-divider p-3.5">
      {controls.filter(([keys]) => !touch || typeof keys === 'string').map(([keys, text]) => (
        <div key={text} className="grid grid-cols-[8.5rem_1fr] items-center gap-3">
          <dt className="flex flex-wrap items-center gap-1 text-footnote font-bold">
            {typeof keys === 'string' ? <><Gesture way={keys as Way} touch={touch} className="mr-1 size-8" />{wayText(keys as Way, touch)}</> : keys.map((k) => <Key key={k} wide={k.length > 1}>{k === 'Space' ? t('Space') : k}</Key>)}
          </dt>
          <dd className="text-footnote font-bold">{t(text)}</dd>
        </div>
      ))}
    </dl>
  );
}
