// 打球时画面上的东西：两边的球员卡、操作条、大字、暂停菜单。规则和三维都不在这里

import { useEffect, useRef, type ReactNode, type Ref } from 'react';
import type { Device } from '../game/input';
import type { LoggedShot } from '../game/match';
import type { Look, Rival } from '../game/rivals';
import type { Intent, Stroke } from '../game/strokes';
import { controls, lessons, strokeName, tips } from '../game/words';
import { t } from './i18n';
import { Icon, type IconName } from './icons';

/** 李、程按各语言写法翻译；其他人的名字都照原样 */
const TRANSLATED = new Set(['You', 'Li', 'Cheng']);
export const personName = (name: string) => (TRANSLATED.has(name) ? t(name) : name);

/** 1–9 级是球馆里的人，后面是世界巡回赛 */
export const levelText = (r: Rival) => !r.city ? t('Online') : (r.level > 9 ? t('World Tour') : `${t('Level {n}', { n: r.level })} · ${t(r.city)}`);

export type Turn = 'swing' | 'place' | 'serve' | 'wait';
export interface BarState {
  turn: Turn;
  strokes: Record<Intent, Stroke> | null;
  canHold: boolean;
}

const ORDER: { intent: Intent; key: string; tint: string; rest: string }[] = [
  { intent: 'attack', key: 'J', tint: 'bg-[#ff7d6b]', rest: 'Smash' },
  { intent: 'soft', key: 'K', tint: 'bg-lime', rest: 'Drop' },
  { intent: 'deep', key: 'L', tint: 'bg-white', rest: 'High clear' },
];

export const Key = ({ children, on = false, wide = false }: { children: ReactNode; on?: boolean; wide?: boolean }) => (
  <kbd className={`grid h-7 place-items-center rounded-lg border-2 border-stroke text-footnote font-black shadow-[0_2px_0_var(--color-shadow)] ${wide ? 'px-2.5' : 'w-7'} ${on ? 'bg-lime text-on-accent' : 'bg-surface text-ink'}`}>{children}</kbd>
);

/** 操作条：现在轮到打球还是站位、每个键会打出什么。手机上三个大按钮在右下角 */
export function ControlBar({ bar, device, dir, lesson, onHit, onHold }: {
  bar: BarState;
  device: Device;
  dir: { x: number; y: number };
  lesson: Intent | null;
  onHit: (intent: Intent) => void;
  onHold: () => void;
}) {
  const place = bar.turn === 'place';
  const ready = bar.strokes !== null;
  const words = place ? { up: t('Take the net'), down: t('Drop back'), title: t('Where to wait') } : { up: t('Far'), down: t('Near'), title: t('Where it lands') };
  return (
    <div className="game-bar pointer-events-none">
      <div className="pointer-events-auto hidden items-center gap-3 lg:flex" aria-hidden="true">
        <div className="grid grid-cols-3 gap-1">
          <span /><Key on={dir.y > 0.3}>W</Key><span />
          <Key on={dir.x < -0.3}>A</Key><Key on={dir.y < -0.3}>S</Key><Key on={dir.x > 0.3}>D</Key>
        </div>
        <div className="grid w-40 gap-0.5">
          <b className="text-subhead">{words.title}</b>
          <span className="text-footnote font-bold text-ink-secondary">W {words.up} · S {words.down}</span>
          <span className="text-footnote font-bold text-ink-secondary">A {t('Left')} · D {t('Right')}</span>
        </div>
      </div>
      <div className="game-strokes pointer-events-auto">
        <button
          type="button" disabled={!bar.canHold}
          onPointerDown={(e) => { if (e.button === 0) onHold(); }} onClick={(e) => { if (e.detail === 0) onHold(); }}
          className={`game-key game-hold ${bar.canHold ? 'bg-lavender text-on-accent' : 'bg-surface text-ink-tertiary'}`}
        >
          <span className="hidden lg:block"><Key wide>{t('Space')}</Key></span>
          <span>{t('Hold')}</span>
        </button>
        {ORDER.map((o) => (
          <button
            key={o.intent} type="button" data-lesson={lesson === o.intent || undefined}
            onPointerDown={(e) => { if (e.button === 0) onHit(o.intent); }} onClick={(e) => { if (e.detail === 0) onHit(o.intent); }}
            className={`game-key game-${o.intent} ${ready ? `${o.tint} text-[#17140f]` : 'bg-surface text-ink-secondary'}`}
          >
            <span className="hidden lg:block"><Key>{o.key}</Key></span>
            <span>{t(bar.strokes ? strokeName[bar.strokes[o.intent]] : o.rest)}</span>
          </button>
        ))}
      </div>
      <p className="hidden w-44 text-footnote font-bold text-ink-secondary lg:block">{device === 'mouse' ? t('Point at a spot, click to hit. Right-click to hold.') : t('Press when the ring closes.')}</p>
    </div>
  );
}

/** 两边的卡片：谁、多强、还剩多少体力、连着打正几拍 */
export function PlayerCard({ side, name, line, rating, look, legs, run = 0, children, action }: {
  side: 'me' | 'foe';
  name: string;
  line: string;
  /** 衣服上的号：自己的总评、对手的级别 */
  rating: number;
  look: Look;
  /** 体力条每帧由外面直接改宽度，不重画整张卡 */
  legs: Ref<HTMLElement>;
  run?: number;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className={`game-${side} game-ui hidden content-start gap-3 lg:grid`} aria-label={name}>
      <div className="sticker grid gap-3 p-4">
        <div className="flex items-center gap-3">
          <Shirt look={look} n={rating} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-headline">{name}</p>
            <p className="text-footnote text-ink-secondary">{line}</p>
          </div>
        </div>
        <Energy legs={legs} />
        {side === 'me' && (
          <p className={`flex items-center justify-between rounded-xl border-2 px-3 py-1.5 text-footnote font-bold ${run > 1 ? 'border-stroke bg-lime text-on-accent' : 'border-divider text-ink-secondary'}`}>
            {t('Perfect in a row')}<b key={run} className={`text-title3 font-black tabular-nums ${run > 1 ? 'animate-pop' : ''}`}>{run}</b>
          </p>
        )}
        {action}
      </div>
      {children}
    </section>
  );
}

export const Energy = ({ legs }: { legs: Ref<HTMLElement> }) => (
  <div className="flex items-center gap-2 text-footnote font-bold">
    <span className="text-ink-secondary">{t('Energy')}</span>
    <span aria-hidden="true" className="relative h-3 flex-1 overflow-hidden rounded-full border-2 border-stroke bg-surface-muted"><i ref={legs} className="absolute inset-y-0 left-0 w-full origin-left bg-mint" /></span>
  </div>
);

/** 号码衣 */
export function Shirt({ look, n, small = false }: { look: Look; n: number; small?: boolean }) {
  const dark = look.shirt === '#17140f' || look.shirt === '#5a6bd8';
  return (
    <span aria-hidden="true" className={`relative grid shrink-0 place-items-center ${small ? 'size-10' : 'size-14'}`}>
      <svg viewBox="0 0 56 56" className="absolute inset-0 size-full">
        <path d="M19 6 5 13l5 13 6-2.5V50h24V23.5l6 2.5 5-13-14-7c-1.5 4-4.5 6-9 6s-7.5-2-9-6Z" fill={look.shirt} stroke="var(--color-stroke)" strokeWidth="2.5" strokeLinejoin="round" />
      </svg>
      <b className={`relative font-black ${small ? 'mt-1.5 text-subhead' : 'mt-2 text-title3'}`} style={{ color: dark ? '#fff' : '#17140f' }}>{n}</b>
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

export function Score({ you, them, name, serving }: { you: number; them: number; name: string; serving: boolean }) {
  const dot = (on: boolean) => <span className={`size-2 shrink-0 rounded-full ${on ? 'bg-lime' : 'bg-transparent'}`} />;
  return (
    <div className="flex items-center gap-2 rounded-2xl border-2 border-[#17140f] bg-[#17140f] px-3 py-1.5 text-[#f5f0e6] sm:gap-3 sm:px-4">
      {dot(serving)}
      <span className="text-footnote font-bold">{t('You')}</span>
      <span className="text-title3 font-black tabular-nums lg:text-title"><b key={you} className="inline-block animate-pop text-lime">{you}</b><span className="px-1.5 opacity-60">–</span><b key={`t${them}`} className="inline-block animate-pop">{them}</b></span>
      <span className="max-w-24 truncate text-footnote font-bold">{name}</span>
      {dot(!serving)}
    </div>
  );
}

export interface Call {
  text: string;
  /** 小一号的第二行：时速、连着几拍 */
  more?: string;
  tone: 'lime' | 'surface' | 'peach' | 'hot';
  /** 大字：完美杀球、拦截、救到了 */
  big?: boolean;
  key: number;
}
const TONE: Record<Call['tone'], string> = { lime: 'bg-lime', surface: 'bg-white', peach: 'bg-peach', hot: 'bg-[#ff7d6b]' };

export const Callout = ({ call }: { call: Call }) => (
  <div key={call.key} className={`game-call ${call.big ? 'game-call-big' : ''}`}>
    <p className={TONE[call.tone]}>{call.text}</p>
    {call.more && <span>{call.more}</span>}
  </div>
);

/** 第一场：球到面前放慢，告诉你按哪个键、会怎样 */
export function Teach({ lesson, stroke, device }: { lesson: Intent; stroke: Stroke | null; device: Device }) {
  const o = ORDER.find((x) => x.intent === lesson)!;
  return (
    <div className="sticker animate-pop flex items-center gap-3 bg-lime! px-5 py-3 text-on-accent">
      {device !== 'touch' && <span className="text-ink"><Key>{o.key}</Key></span>}
      <div>
        <p className="text-title3">{t(stroke ? strokeName[stroke] : o.rest)}</p>
        <p className="text-subhead font-bold">{t(lessons[lesson])}</p>
      </div>
    </div>
  );
}

/** 按 Esc 出来的菜单 */
export function PauseMenu({ online, touch, onResume, onChange, onLeave }: { online: boolean; touch: boolean; onResume: () => void; onChange: () => void; onLeave: () => void }) {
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
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" autoFocus onClick={onResume} className="button button-lg sm:col-span-2"><Icon name="play" className="size-5" />{t('Keep playing')}</button>
          <button type="button" onClick={onChange} className="button button-quiet">{t('Change players')}</button>
          <button type="button" onClick={onLeave} className="button button-quiet">{t('Leave the game')}</button>
        </div>
      </div>
    </dialog>
  );
}

/** 每个键干什么；用手指的看手指的说明 */
export function Controls({ touch }: { touch: boolean }) {
  if (touch) {
    return (
      <ul className="grid gap-2.5 rounded-2xl border-2 border-divider p-3.5 text-subhead font-bold">
        {['Press when the ring closes.', ...tips.map(([, finger]) => finger)].map((text) => <li key={text}>{t(text)}</li>)}
      </ul>
    );
  }
  return (
    <dl className="grid gap-2.5 rounded-2xl border-2 border-divider p-3.5">
      {controls.map(([keys, text]) => (
        <div key={text} className="grid grid-cols-[7.5rem_1fr] items-center gap-3">
          <dt className="flex flex-wrap gap-1">{keys.map((k) => <Key key={k} wide={k.length > 1}>{k === 'Space' ? t('Space') : k === 'Mouse' ? t('Mouse') : k}</Key>)}</dt>
          <dd className="text-footnote font-bold">{t(text)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** 俯视的球场，画出最后几拍的球路。最后一拍最粗 */
export function RallyMap({ shots, count = 5, className = 'h-32' }: { shots: LoggedShot[]; count?: number; className?: string }) {
  const last = shots.slice(-count);
  const X = (x: number) => 34 + (x / 3.05) * 28;
  const Z = (z: number) => 68 + (z / 6.7) * 62;
  return (
    <svg viewBox="0 0 68 136" className={`shrink-0 ${className}`} role="img" aria-label={t('Where the last shots went')}>
      <rect x="1.25" y="1.25" width="65.5" height="133.5" rx="7" fill="#1b9a69" stroke="#17140f" strokeWidth="2.5" />
      <g fill="none" stroke="#fff" strokeWidth="1.1" opacity=".85">
        <rect x="6" y="6" width="56" height="124" />
        <path d={`M${X(-2.59)} 6V130M${X(2.59)} 6V130M6 ${Z(-1.98)}H62M6 ${Z(1.98)}H62M34 6V${Z(-1.98)}M34 130V${Z(1.98)}`} />
      </g>
      <path d="M3 68H65" stroke="#17140f" strokeWidth="2.5" strokeDasharray="2 1.5" />
      {last.map((s, i) => {
        const end = i === last.length - 1;
        const x1 = X(s.from.x);
        const y1 = Z(s.from.z);
        const x2 = X(s.to.x);
        const y2 = Z(s.to.z);
        const bend = (s.height - 2.5) * 1.6 * (s.to.x > s.from.x ? 1 : -1);
        const d = `M${x1.toFixed(1)} ${y1.toFixed(1)}Q${((x1 + x2) / 2 + bend).toFixed(1)} ${((y1 + y2) / 2).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
        const color = s.side === 1 ? '#d4f33f' : '#ffb3cf';
        return (
          <g key={i} className="rally-shot" style={{ animationDelay: `${i * 130}ms`, opacity: end ? 1 : 0.35 + 0.12 * i }}>
            <path d={d} fill="none" stroke="#17140f" strokeWidth={end ? 5.2 : 3} strokeLinecap="round" />
            <path d={d} fill="none" stroke={color} strokeWidth={end ? 2.8 : 1.5} strokeLinecap="round" />
            {end && <circle cx={x2} cy={y2} r="4" fill={color} stroke="#17140f" strokeWidth="1.6" />}
          </g>
        );
      })}
    </svg>
  );
}
