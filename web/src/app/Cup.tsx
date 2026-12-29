// 锦标赛：挑哪一站、看对阵图、打完一场的名次卡。怎么抽签、别的场谁赢在 game/cup.ts

import { type ReactNode, useState } from 'react';
import { CUPS, type CupId, cupOf, ended, field, foe, place, purseOf, type Run, type Shelf, unlocked } from '../game/cup';
import { TARGETS } from '../game/progress';
import { OPPONENTS } from '../game/roster';
import type { Look, Rival } from '../game/rivals';
import { cupName, roundName } from '../game/words';
import { HudButton, personName, Tee } from './GameHud';
import { t } from './i18n';
import { Icon } from './icons';

/** 三站的颜色：越往上越像金的 */
const TINT: Record<CupId, string> = { city: 'bg-peach', national: 'bg-lavender', masters: 'bg-butter' };

/** 对阵图：左边八个人，往右一轮一轮剩下的。自己那一路是亮的 */
export function Bracket({ run, mine }: { run: Run; mine: Look }) {
  const rounds = Array.from({ length: run.results.length + 1 }, (_, i) => field(run, i));
  const now = run.results.length;
  const live = ended(run) ? -1 : field(run).indexOf(0) >> 1;
  const seat = (round: number, i: number) => {
    const level = rounds[round]?.[i];
    const r = run.results[round]?.[i >> 1];
    const score = r?.[i % 2];
    const out = r !== undefined && r[i % 2] < r[1 - (i % 2)];
    const who = level === undefined ? '' : level === 0 ? t('You') : personName(OPPONENTS[level - 1].name);
    return (
      <li key={`${round}-${i}`} className="cup-cell" data-round={round} data-on={(round > 0 && level === 0) || undefined}
          style={{ gridColumn: round + 1, gridRow: `${i * 2 ** round + 1} / span ${2 ** round}` }}>
        <span className="cup-seat" data-me={level === 0 || undefined} data-out={out || undefined} data-long={who.length > 4 || undefined} data-empty={level === undefined || undefined} data-live={(round === now && i >> 1 === live) || undefined}>
          {round === 0 && level !== undefined && <Tee look={level === 0 ? mine : OPPONENTS[level - 1].look} className="size-5 shrink-0" />}
          <b className="min-w-0 flex-1 truncate">{who}</b>
          {score !== undefined && <span className="tabular-nums">{score}</span>}
        </span>
      </li>
    );
  };
  const champion = run.results.length === 3 ? field(run)[0] : null;
  return (
    <ol className="cup-tree" aria-label={t(cupName[run.cup])}>
      {[0, 1, 2].flatMap((round) => Array.from({ length: 8 >> round }, (_, i) => seat(round, i)))}
      <li className="cup-cell" data-round="3" data-on={champion === 0 || undefined} style={{ gridColumn: 4, gridRow: '1 / span 8' }}>
        <span className={`cup-top ${champion === 0 ? 'animate-pop bg-lime' : champion !== null ? 'bg-surface-muted' : TINT[run.cup]}`}><Icon name="trophy" className="size-5" /></span>
        {champion !== null && <span className="sr-only">{t('Champion')}: {champion === 0 ? t('You') : personName(OPPONENTS[champion - 1].name)}</span>}
      </li>
    </ol>
  );
}

const Purse = ({ cup, target }: { cup: CupId; target: number }) => (
  <dl className="grid grid-cols-3 gap-1.5 text-center">
    {([[1, 'Champion'], [2, 'Runner-up'], [4, 'Semifinal']] as const).map(([at, name]) => (
      <div key={at} className={`grid gap-0.5 rounded-2xl border-2 border-stroke px-1 py-2 text-on-accent ${at === 1 ? TINT[cup] : 'bg-surface-muted text-ink!'}`}>
        <dt className="truncate text-footnote font-bold">{t(name)}</dt>
        <dd className="inline-flex items-center justify-center gap-1 text-headline tabular-nums"><Icon name="coins" className="size-4" />{purseOf(cupOf(cup), at, target)}</dd>
      </div>
    ))}
  </dl>
);

export function CupPage({ runs, shelf, target, mine, first, onTarget, onEnter, onPlay, onClose }: {
  runs: Partial<Record<CupId, Run>>;
  shelf: Shelf;
  target: number;
  mine: Look;
  /** 上一次看的那一站 */
  first: CupId | null;
  onTarget: (n: number) => void;
  onEnter: (id: CupId) => void;
  onPlay: (run: Run) => void;
  onClose: () => void;
}) {
  const open = CUPS.filter((c) => unlocked(c.id, shelf));
  const [id, setId] = useState<CupId>(first ?? CUPS.find((c) => runs[c.id] && !ended(runs[c.id]!))?.id ?? open[open.length - 1].id);
  const run = runs[id];
  const next = run ? foe(run) : null;
  const shut = !unlocked(id, shelf);
  const before = CUPS[CUPS.findIndex((c) => c.id === id) - 1];
  return (
    <>
      <header className="game-top pointer-events-none flex items-center justify-between gap-2"><HudButton icon="x" label={t('Close')} onClick={onClose} /></header>
      <section aria-labelledby="cup" className="game-panel game-foe game-cup game-ui animate-sheet">
        <div className="game-cup-pick grid content-start gap-2.5">
          <h2 id="cup" className="text-title3">{t('Tournament')}</h2>
          <ul role="radiogroup" aria-labelledby="cup" className="grid grid-cols-3 gap-1.5">
            {CUPS.map((c) => {
              const shutOne = !unlocked(c.id, shelf);
              const wins = shelf[c.id]?.wins ?? 0;
              return (
                <li key={c.id}>
                  <button type="button" role="radio" aria-checked={c.id === id} onClick={() => setId(c.id)}
                          className={`press grid h-full w-full justify-items-center gap-1 rounded-2xl border-2 px-1 py-2 ${c.id === id ? `border-stroke text-on-accent shadow-low ${TINT[c.id]}` : 'border-divider bg-surface'}`}>
                    <span className="inline-flex items-center gap-1 font-black"><Icon name={shutOne ? 'lock' : 'trophy'} className="size-5" />{wins > 0 && <span className="text-footnote tabular-nums">×{wins}</span>}</span>
                    <b className="text-footnote leading-tight text-balance">{t(cupName[c.id])}</b>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        {run ? <Bracket run={run} mine={mine} /> : (
          <div className="game-cup-info grid content-center gap-3">
            <p className="text-subhead font-bold text-balance">{shut ? t('Reach the final of the {cup} to open this one.', { cup: t(cupName[before.id]) }) : t('Eight players, three matches. Lose one and you’re out.')}</p>
            <Purse cup={id} target={target} />
          </div>
        )}
        <div className="game-cup-go grid gap-2.5">
          {!next && !shut && (
            <div role="radiogroup" aria-label={t('Play to')} className="flex items-center gap-2">
              <span className="flex-1 text-subhead font-bold">{t('Play to')}</span>
              {TARGETS.map((n) => (
                <button key={n} type="button" role="radio" aria-checked={target === n} onClick={() => onTarget(n)}
                        className={`press h-11 min-w-11 rounded-full border-2 border-stroke text-subhead font-black tabular-nums ${target === n ? 'bg-lime text-on-accent' : 'bg-surface'}`}>{n}</button>
              ))}
            </div>
          )}
          {next && run
            ? <button type="button" autoFocus onClick={() => onPlay(run)} className="button button-lg w-full"><Icon name="play" className="size-5 shrink-0" /><span className="truncate">{t(roundName[run.results.length])} · {personName(next.name)}</span></button>
            : <button type="button" autoFocus disabled={shut} onClick={() => onEnter(id)} className="button button-lg w-full">{shut ? <Icon name="lock" className="size-5" /> : <Icon name="trophy" className="size-5" />}{run ? t('Enter again') : t('Enter')}</button>}
        </div>
      </section>
    </>
  );
}

/** 打完一场：到哪一轮了，或者停在第几 */
export function CupCard({ run, rival, mine, score, points, purse, onNext, onAgain, onList, onShare, extra }: {
  run: Run;
  /** 刚打完的那个人 */
  rival: Rival;
  mine: Look;
  score: [number, number];
  /** 这一场挣的 */
  points: number;
  /** 名次的奖金，还没打完是 0 */
  purse: number;
  onNext: () => void;
  onAgain: () => void;
  onList: () => void;
  onShare: () => void;
  extra?: ReactNode;
}) {
  const at = place(run);
  const next = foe(run);
  const cup = t(cupName[run.cup]);
  const title = at === 1 ? t('You won the {cup}', { cup }) : at === 2 ? t('Runner-up of the {cup}', { cup }) : at === 4 ? t('Out in the semifinal') : at === 8 ? t('Out in the quarterfinal') : run.results.length === 2 ? t('You’re in the final') : t('You’re in the semifinal');
  return (
    <div className="grid gap-4 pb-2">
      <div className="sticker animate-sheet grid gap-4 p-5" data-cup-place={at ?? undefined}>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-title2 text-balance">{title}</h2>
            <p className="truncate text-footnote font-bold text-ink-secondary">{at === 1 ? personName(rival.name) : cup} · {t(roundName[run.results.length - 1])}</p>
          </div>
          <p className="text-title font-black tabular-nums">{score[0]}–{score[1]}</p>
        </div>
        <Bracket run={run} mine={mine} />
        <p className="flex flex-wrap gap-1.5 empty:hidden">
          {points > 0 && <span className="chip animate-pop gap-1 bg-butter text-on-accent tabular-nums"><Icon name="coins" className="size-4" />+{points}</span>}
          {purse > 0 && <span className="chip animate-pop gap-1 bg-lime tabular-nums"><Icon name="trophy" className="size-4" />+{purse}</span>}
        </p>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          {next
            ? <button type="button" autoFocus onClick={onNext} className="button button-lg min-w-0"><Icon name="play" className="size-5 shrink-0" /><span className="truncate">{t(roundName[run.results.length])} · {personName(next.name)}</span></button>
            : <button type="button" autoFocus onClick={onAgain} className="button button-lg"><Icon name="trophy" className="size-5" />{t('Enter again')}</button>}
          {at === 1
            ? <button type="button" onClick={onShare} aria-label={t('Share')} className="button button-lg button-quiet aspect-square p-0!"><Icon name="share" className="size-5" /></button>
            : <button type="button" onClick={onList} aria-label={t('Tournament')} className="button button-lg button-quiet aspect-square p-0!"><Icon name="list" className="size-5" /></button>}
        </div>
      </div>
      {extra}
    </div>
  );
}
