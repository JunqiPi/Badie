// 训练：选练什么、第几档；练的时候上面一条进度；练完一张成绩卡。喂什么球、怎么算进在 game/drills.ts

import { useState } from 'react';
import { DRILLS, type Drill, type DrillId, openTo, PASS, REPS, starsOf, TOP, trainsOf } from '../game/drills';
import { type Ratings, TRAIN_MAX, trainCost } from '../game/ratings';
import { type Trained, trainedRatings } from '../game/roster';
import { drillLine, drillName, ratingName } from '../game/words';
import type { Move } from '../game/course';
import { Motion } from './Course';
import type { GameSave } from './gameSave';
import { HudButton } from './GameHud';
import { t } from './i18n';
import { Icon } from './icons';
import { signInFirst } from './Shell';

export type Bests = Partial<Record<DrillId, number[]>>;
/** 账号里的和这个浏览器里的，各档取高的 */
export const bestOf = (id: DrillId, ...all: (Bests | undefined)[]) => [0, 1, 2].map((i) => Math.max(0, ...all.map((b) => b?.[id]?.[i] ?? 0)));

/** 俯视的小球场：上面半场是对面，亮着的是要打的那一块，虚线是球怎么走 */
const PLAN: Record<DrillId, { lit: string[]; path: string; feed?: string }> = {
  smash: { lit: ['M29 5h7v20h-7z'], path: 'M19 44 32 13' },
  net: { lit: ['M4 20h32v7H4z'], path: 'M14 33 22 23' },
  drop: { lit: ['M4 20h15v7H4z', 'M21 3h15v7H21z'], path: 'M22 50 11 23M22 50 29 7' },
  block: { lit: ['M4 18h32v9H4z'], path: 'M24 42 14 23', feed: 'M18 10 24 40' },
  corners: { lit: ['M4 30h7v6H4z', 'M29 30h7v6h-7z', 'M4 40h7v6H4z', 'M29 40h7v6h-7z', 'M4 49h7v5H4z', 'M29 49h7v5h-7z'], path: 'M20 42 11 34M20 42 29 34M20 42 11 51M20 42 29 51' },
  rally: { lit: [], path: 'M14 46C8 34 8 22 14 9M26 9C32 22 32 34 26 46' },
  hold: { lit: ['M21 3h15v9H21z'], path: 'M18 34 29 8', feed: 'M18 34 9 8' },
  leap: { lit: ['M4 5h7v20H4z'], path: 'M22 45 8 13' },
};
function Plan({ id, className }: { id: DrillId; className: string }) {
  const { lit, path, feed } = PLAN[id];
  return (
    <svg viewBox="0 0 40 57" aria-hidden="true" className={className} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1.25" y="1.25" width="37.5" height="54.5" rx="5" fill="var(--game-court, #1fa97b)" stroke="#17140f" strokeWidth="2.5" />
      <path d="M4 4v49M36 4v49M4 10h32M4 47h32M20 4v14M20 39v14M4 18h32M4 39h32" stroke="#fff" strokeOpacity="0.45" />
      {lit.map((d) => <path key={d} d={d} fill="#d4f33f" stroke="#17140f" strokeWidth="1.6" />)}
      <path d="M2 28.5h36" stroke="#17140f" strokeWidth="2.6" />
      {feed && <path d={feed} stroke="#ffd34d" strokeWidth="1.8" strokeDasharray="0.1 3.4" />}
      <path d={path} stroke="#fff" strokeWidth="2.2" strokeDasharray="0.1 3.8" />
    </svg>
  );
}

const Stars = ({ n, className = 'size-4' }: { n: number; className?: string }) => (
  <span role="img" aria-label={t('{n} of 3 stars', { n })} className="inline-flex gap-0.5">
    {[0, 1, 2].map((i) => <Icon key={i} name="star" className={`${className} ${i < n ? 'text-[#e8b400]' : 'text-ink-tertiary opacity-40'}`} />)}
  </span>
);

/** 这项能力现在多少、离下一点还差多少 */
export function Growth({ k, save, was }: { k: keyof Ratings; save: GameSave | null; was?: { at: number; reps: number } }) {
  const at = trainedRatings('you', save?.trained)[k];
  const reps = save?.reps?.[k] ?? 0;
  const full = at >= TRAIN_MAX;
  const up = was ? at - was.at : 0;
  return (
    <div className="grid gap-1">
      <p className="flex items-baseline gap-2 text-subhead font-bold">
        <span className="flex-1 truncate">{t(ratingName[k])}</span>
        {up > 0 && <span className="chip animate-pop bg-lime px-2! py-0! tabular-nums">+{up}</span>}
        <b className="text-headline tabular-nums">{at}</b>
      </p>
      <span role="progressbar" aria-label={t(ratingName[k])} aria-valuemin={0} aria-valuemax={trainCost(at, 1)} aria-valuenow={full ? trainCost(at, 1) : reps} className="relative h-3 overflow-hidden rounded-full border-2 border-stroke bg-surface-muted">
        <i className="absolute inset-y-0 left-0 bg-lime transition-[width] duration-700" style={{ width: `${full ? 100 : (reps / trainCost(at, 1)) * 100}%` }} />
      </span>
    </div>
  );
}

export function Training({ bests, save, signedIn, first, onStart, onClose }: {
  bests: Bests;
  save: GameSave | null;
  signedIn: boolean;
  /** 上一次练的那项 */
  first: { id: DrillId; level: number } | null;
  onStart: (id: DrillId, level: number) => void;
  onClose: () => void;
}) {
  const all = (id: DrillId) => bestOf(id, bests, save?.drills);
  const [id, setId] = useState<DrillId>(first?.id ?? 'smash');
  const [want, setLevel] = useState(first?.level ?? openTo(all(id)));
  const best = all(id);
  const level = Math.min(want, openTo(best));
  const trained: Trained = save?.trained ?? {};
  const own = trainedRatings('you', trained);
  const k = trainsOf(id);
  return (
    <>
      <header className="game-top pointer-events-none flex items-center justify-between gap-2"><HudButton icon="x" label={t('Close')} onClick={onClose} /></header>
      <section aria-labelledby="training" className="game-panel game-foe game-gym game-ui animate-sheet">
        <h2 id="training" className="text-title3">{t('Training')}</h2>
        <ul role="radiogroup" aria-labelledby="training" className="-mx-1 grid min-h-0 grid-cols-2 content-start gap-1.5 overflow-y-auto overscroll-contain px-1 pb-1">
          {DRILLS.map((d) => {
            const b = all(d.id);
            return (
              <li key={d.id}>
                <button type="button" role="radio" aria-checked={d.id === id} onClick={() => { setId(d.id); setLevel(openTo(b)); }}
                        className={`press flex h-full w-full items-center gap-2 rounded-2xl border-2 p-1.5 text-left ${d.id === id ? 'border-stroke bg-lime text-on-accent shadow-low' : 'border-divider bg-surface'}`}>
                  <Plan id={d.id} className="h-13 shrink-0" />
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <b className="text-subhead leading-tight text-balance">{t(drillName[d.id])}</b>
                    <span className={`truncate text-footnote tabular-nums ${d.id === id ? '' : 'text-ink-secondary'}`}>{t(ratingName[d.trains])} {own[d.trains]}</span>
                    <span aria-hidden="true" className="flex gap-1">{b.map((n, i) => <i key={i} className={`size-2.5 rounded-full border-2 ${d.id === id ? 'border-stroke' : 'border-ink-tertiary'} ${n >= PASS ? (d.id === id ? 'bg-ink' : 'border-stroke! bg-lime') : ''}`} />)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="game-gym-pick grid gap-2.5 border-t-2 border-divider pt-3">
          <p className="text-subhead font-bold">{t(drillLine[id])}</p>
          <div role="radiogroup" aria-label={t(drillName[id])} className="grid grid-cols-3 gap-1.5">
            {best.map((n, i) => {
              const on = level === i + 1;
              const shut = openTo(best) < i + 1;
              return (
                <button key={i} type="button" role="radio" aria-checked={on} disabled={shut} onClick={() => setLevel(i + 1)}
                        className={`press grid min-h-13 justify-items-center gap-0.5 rounded-2xl border-2 py-1 disabled:text-ink-tertiary ${on ? 'border-stroke bg-ink text-surface' : 'border-divider bg-surface'}`}>
                  <span className="text-footnote font-bold">{t('Stage {n}', { n: i + 1 })}</span>
                  {shut ? <Icon name="lock" className="size-4" /> : n > 0 ? <b className="text-subhead leading-none tabular-nums">{n}/{REPS}</b> : <span className="text-footnote">{t('Not tried')}</span>}
                </button>
              );
            })}
          </div>
          {signedIn ? <Growth k={k} save={save} /> : <a href={signInFirst('/arena/?training')} className="link justify-self-start text-footnote">{t('Sign in and your player gets better as you train.')}</a>}
          <button type="button" autoFocus onClick={() => onStart(id, level)} className="button button-lg w-full"><Icon name="play" className="size-5" />{t('Start')}</button>
        </div>
      </section>
    </>
  );
}

/** 练到第几个了：进了是绿的，没进是空的 */
export function DrillBar({ drill, marks }: { drill: Drill; marks: number }) {
  // 多拍两拍算一格：一拍没过去，这一格就空着
  const step = drill.total / REPS;
  const got = Array.from({ length: REPS }, (_, i) => drill.marks.slice(i * step, (i + 1) * step));
  return (
    <div role="progressbar" aria-label={t(drillName[drill.id])} aria-valuemin={0} aria-valuemax={drill.total} aria-valuenow={marks} className="game-course game-drill">
      <b className="flex items-baseline justify-between gap-2"><span className="truncate">{t(drillName[drill.id])}</span><span className="text-footnote opacity-75">{t('Stage {n}', { n: drill.level })}</span></b>
      <span>{got.map((g, i) => <i key={i} data-on={(g.length === step && g.every((m) => m.good)) || undefined} data-miss={g.some((m) => !m.good) || undefined} data-now={(g.length < step && i === Math.floor(marks / step)) || undefined} />)}</span>
    </div>
  );
}

const MOVE: Record<DrillId, Move | null> = { smash: 'down', net: 'tap', drop: null, block: 'tap', corners: null, rally: 'up', hold: 'hold', leap: 'jump' };

/** 刚开始那几个：照这样打 */
export function DrillHint({ id, touch }: { id: DrillId; touch: boolean }) {
  const move = MOVE[id];
  return (
    <div className="sticker animate-pop w-full max-w-md" data-step="drill">
      <div className="game-lesson">
        {move ? <Motion move={move} touch={touch} /> : <Plan id={id} className="ml-1 h-16 shrink-0" />}
        <p className="min-w-0 flex-1 text-headline text-balance">{t(drillLine[id])}</p>
      </div>
    </div>
  );
}

/** 练完：进了几个、几颗星、那项能力涨了多少 */
export function DrillCard({ id, level, hits, before, save, busy, signedIn, record, onAgain, onNext, onList }: {
  id: DrillId;
  level: number;
  hits: number;
  /** 练之前那项能力 */
  before: { at: number; reps: number };
  save: GameSave | null;
  busy: boolean;
  signedIn: boolean;
  record: boolean;
  onAgain: () => void;
  /** 下一档开着 */
  onNext?: () => void;
  onList: () => void;
}) {
  const passed = hits >= PASS;
  const k = trainsOf(id);
  return (
    <div role="dialog" aria-labelledby="drilled" className="sticker animate-sheet pointer-events-auto grid w-full max-w-md gap-3 p-4">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="drilled" className="text-title3">{t(drillName[id])} <span className="text-footnote font-bold text-ink-secondary">{t('Stage {n}', { n: level })}</span></h2>
          <p className="flex items-center gap-2"><Stars n={starsOf(hits)} className="size-6" />{record && <span className="chip bg-butter px-2! py-0! text-footnote! text-on-accent">{t('New best')}</span>}</p>
        </div>
        <p className="text-[2.75rem] leading-none font-black tabular-nums">{hits}<span className="text-title3 text-ink-secondary">/{REPS}</span></p>
      </div>
      {!passed && level < TOP && <p className="text-subhead text-ink-secondary">{t('Land {n} to open stage {stage}.', { n: PASS, stage: level + 1 })}</p>}
      {signedIn ? <div aria-busy={busy || undefined}><Growth k={k} save={save} was={busy ? undefined : before} /></div>
        : hits > 0 && <a href={signInFirst('/arena/?training')} className="link text-footnote">{t('Sign in and your player gets better as you train.')}</a>}
      <div className="grid grid-cols-2 gap-2">
        {onNext && passed ? (
          <>
            <button type="button" autoFocus onClick={onNext} className="button button-lg col-span-2"><Icon name="play" className="size-5" />{t('Stage {n}', { n: level + 1 })}</button>
            <button type="button" onClick={onAgain} className="button button-quiet px-2!">{t('Go again')}</button>
          </>
        ) : <button type="button" autoFocus onClick={onAgain} className="button button-lg col-span-2"><Icon name="play" className="size-5" />{t('Go again')}</button>}
        <button type="button" onClick={onList} className={`button button-quiet px-2! ${onNext && passed ? '' : 'col-span-2'}`}>{t('Other drills')}</button>
      </div>
    </div>
  );
}
