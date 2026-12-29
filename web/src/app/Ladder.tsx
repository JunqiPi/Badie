// 联机那一页：普通对战、排位、和朋友打三个入口，下面三张榜（这周、总榜、球友）。点榜上的人看名片，还能和他的克隆体打一局

import { useEffect, useState } from 'react';
import type { Habit } from '../game/clone';
import { racketOf } from '../game/kit';
import { OPPONENTS } from '../game/roster';
import { cordOf, pounds } from '../game/strings';
import { HudButton, personName } from './GameHud';
import { t } from './i18n';
import { Icon } from './icons';
import { signInFirst } from './Shell';
import { type Board, type BoardKind, type Card, loadBoard, loadCard, loadHistory, type Past, type Prize, type Row, type Standing, STEP, toNext, type Way } from './standings';

/** 一到九级的颜色：越往上越亮，九级是墨底荧光字 */
const TINT = ['#ffffff', '#9fe8c3', '#a8d8ff', '#c8beff', '#ffb3cf', '#ffc98f', '#ffe36e', '#d4f33f', '#17140f'];
export const Badge = ({ level, big = false }: { level: number; big?: boolean }) => (
  <span aria-label={t('Level {n}', { n: level })} className={`grid shrink-0 place-items-center rounded-[32%] border-2 border-stroke font-black tabular-nums ${big ? 'size-14 text-title shadow-low' : 'size-8 text-subhead'}`}
        style={{ background: TINT[level - 1], color: level === 9 ? '#d4f33f' : '#17140f' }}>{level}</span>
);

/** 离下一级还差多少。rose：这一场刚升上来 */
export function Climb({ s, change, rose = false }: { s: Standing; change?: number | null; rose?: boolean }) {
  return (
    <div className={`relative flex items-center gap-3 ${rose ? 'game-rose' : ''}`}>
      <span key={rose ? 'up' : 'same'} className={rose ? 'animate-pop' : ''}><Badge level={s.level} big /></span>
      <div className="grid min-w-0 flex-1 gap-1.5">
        <p className="flex items-baseline gap-2">
          <b className="flex-1 truncate text-headline">{rose ? t('Up to level {n}', { n: s.level }) : t('Level {n}', { n: s.level })}</b>
          {typeof change === 'number' && change !== 0 && <span className={`chip animate-pop px-2! py-0! tabular-nums ${change > 0 ? 'bg-lime' : 'bg-peach'}`}>{change > 0 ? `+${change}` : `−${-change}`}</span>}
          <span className="text-footnote font-bold text-ink-secondary tabular-nums">{s.level >= 9 ? s.rating : `${s.rating % STEP}/${STEP}`}</span>
        </p>
        <span className="relative h-3 overflow-hidden rounded-full border-2 border-stroke bg-surface-muted"><i className="absolute inset-y-0 left-0 bg-lime transition-[width] duration-700" style={{ width: `${toNext(s) * 100}%` }} /></span>
      </div>
    </div>
  );
}

const TABS: [BoardKind, string][] = [['week', 'This week'], ['all', 'All time'], ['friends', 'Friends']];
/** 上周前三名的奖牌：金、银、铜 */
const METAL = ['#ffd34d', '#dfe3ea', '#f0a56b'];
const Medal = ({ place, className = 'size-6' }: { place: number; className?: string }) => (
  <span aria-label={t('#{n} last week', { n: place })} title={t('#{n} last week', { n: place })} className={`grid shrink-0 place-items-center rounded-full border-2 border-stroke text-[0.6875rem] font-black text-on-accent tabular-nums ${className}`} style={{ background: METAL[place - 1] }}>{place}</span>
);

export function Ladder({ standing, signedIn, way, seeking, found, back, wrong, prize, onSeek, onFriend, onStop, onClose, onLook, onClone }: {
  standing: Standing | null;
  signedIn: boolean;
  /** 正在找的是哪一种 */
  way: Way;
  /** 找了几秒了；null = 没在找 */
  seeking: number | null;
  /** 配上的人的名字：正在等两边连上 */
  found: string | null;
  /** 刚刷新完，正在回到没打完的那一场 */
  back: boolean;
  wrong: string;
  /** 上周得了奖 */
  prize: Prize | null;
  onSeek: (way: Way) => void;
  onFriend: () => void;
  onStop: () => void;
  onClose: () => void;
  /** 看谁的名片，画面里就站着谁；null = 换回自己 */
  onLook: (card: Card | null) => void;
  onClone: (card: Card) => void;
}) {
  const [kind, setKind] = useState<BoardKind>('week');
  const [boards, setBoards] = useState<Partial<Record<BoardKind, Board>>>({});
  const [who, setWho] = useState<Card | null>(null);
  const [opening, setOpening] = useState('');
  useEffect(() => {
    let on = true;
    void loadBoard(kind).then((b) => on && b && setBoards((all) => ({ ...all, [kind]: b })));
    return () => {
      on = false;
    };
  }, [kind, standing?.rating, signedIn]);
  const board = boards[kind];
  const busy = seeking !== null || found !== null;
  const clock = `${Math.floor((seeking ?? 0) / 60)}:${String((seeking ?? 0) % 60).padStart(2, '0')}`;
  async function look(row: Row) {
    setOpening(row.card);
    const card = await loadCard(row.card);
    setOpening('');
    if (!card) return;
    setWho(card);
    onLook(card);
  }
  const shut = () => {
    setWho(null);
    onLook(null);
  };
  const line = (r: Row) => (
    <li key={r.card}>
      <button type="button" onClick={() => void look(r)} aria-busy={opening === r.card || undefined}
              className={`press flex w-full items-center gap-2.5 rounded-2xl border-2 px-2.5 py-1.5 text-left ${r.me ? 'border-stroke bg-lime text-on-accent' : 'border-divider bg-surface'}`}>
        <span className="w-6 text-center text-footnote font-black tabular-nums">{r.rank}</span>
        <Badge level={r.level} />
        <b className="min-w-0 flex-1 truncate text-subhead">{r.name}</b>
        {r.medal && <Medal place={r.medal} />}
        <span className="text-footnote font-bold tabular-nums">{kind === 'week' ? `+${r.week}` : r.rating}</span>
      </button>
    </li>
  );
  const friend = <button type="button" onClick={onFriend} className="button button-quiet min-w-0 px-2!"><Icon name="users" className="size-5 shrink-0" /><span className="leading-tight">{t('Play a friend')}</span></button>;
  const days = board ? Math.max(1, Math.ceil((Date.parse(board.ends) - Date.now()) / 86_400_000)) : 0;
  const mine = board && [...board.rows, ...board.near].find((r) => r.me);

  return (
    <>
      <header className="game-top pointer-events-none flex items-center justify-between gap-2"><HudButton icon={who ? 'chevronLeft' : 'x'} label={who ? t('Back') : t('Close')} onClick={who ? shut : onClose} /></header>
      <section aria-labelledby="ladder" data-card={who ? '' : undefined} className="game-panel game-foe game-rank game-ui flex! animate-sheet flex-col lg:my-auto max-lg:max-h-[min(74svh,38rem)]">
        {who ? <PlayerCard card={who} onClone={() => onClone(who)} /> : (
          <>
            <div className="game-rank-me grid gap-3">
              <h2 id="ladder" className="text-title3">{busy ? t(way === 'casual' ? 'Quick match' : 'Ranked') : t('Online')}</h2>
              {prize && !busy && (
                <p role="status" className="flex items-center gap-2.5 rounded-2xl border-2 border-stroke bg-butter px-3 py-2 text-subhead font-bold text-on-accent">
                  <Medal place={prize.place} className="size-8 text-subhead" /><span className="flex-1">{t('You finished #{n} last week.', { n: prize.place })}</span><span className="chip gap-1 bg-surface tabular-nums"><Icon name="coins" className="size-4" />+{prize.points}</span>
                </p>
              )}
              {signedIn && standing && !(busy && way === 'casual') && <Climb s={standing} />}
              {found !== null ? (
                <p role="status" className="flex items-center gap-2 rounded-2xl border-2 border-stroke bg-lime px-3.5 py-3 font-bold text-on-accent"><Spin />{back ? t('Getting you back to {name}…', { name: found }) : t('Found {name}. Connecting…', { name: found })}</p>
              ) : seeking !== null ? (
                <div className="grid gap-2">
                  <p role="status" className="flex items-center gap-2 rounded-2xl border-2 border-stroke bg-surface-muted px-3.5 py-3 font-bold"><Spin /><span className="flex-1">{t('Looking for a player')}</span><span className="tabular-nums">{clock}</span></p>
                  <p className="text-footnote text-ink-secondary">{t('If nobody is free, you’ll play a clone of another player, run by the computer.')}</p>
                  <button type="button" onClick={onStop} className="link min-h-11 justify-self-center text-footnote">{t('Cancel')}</button>
                </div>
              ) : signedIn ? (
                <div className="grid gap-2">
                  {wrong && <p role="alert" className="text-footnote font-bold text-danger">{wrong}</p>}
                  <button type="button" autoFocus onClick={() => onSeek('casual')} className="button button-lg w-full"><Icon name="bolt" className="size-5" />{t('Quick match')}</button>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => onSeek('ranked')} className="button min-w-0 bg-butter! px-2! text-on-accent!"><Icon name="trophy" className="size-5 shrink-0" /><span className="leading-tight">{t('Ranked')}</span></button>
                    {friend}
                  </div>
                  <p className="text-footnote text-ink-secondary">{t('First to 11, evened out to the same overall. Quick matches don’t change your level.')}</p>
                </div>
              ) : (
                <div className="grid gap-2">
                  <a href={signInFirst('/arena/?online')} className="button button-lg w-full">{t('Sign in to play online')}</a>
                  {friend}
                </div>
              )}
            </div>
            {!busy && (
              <div className="grid min-h-0 flex-1 grid-rows-[auto_auto_minmax(0,1fr)] gap-2">
                <div role="tablist" aria-label={t('Leaderboard')} className="grid grid-cols-3 gap-0.5 rounded-full border-2 border-stroke bg-surface-muted p-1">
                  {TABS.map(([k, name]) => (
                    <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={`min-h-9 truncate rounded-full px-2 text-footnote font-bold ${kind === k ? 'bg-stroke text-surface' : 'text-ink-secondary'}`}>{t(name)}</button>
                  ))}
                </div>
                <p className="flex items-baseline justify-between gap-3 text-footnote text-ink-secondary">
                  <span>{kind === 'week' ? t('New board in {n} day|New board in {n} days', { n: days || 7 }) : ''}</span>
                  {mine && <b className="shrink-0">{t('You are #{n}', { n: mine.rank })}</b>}
                </p>
                {board?.rows.length ? (
                  <ol className="-mx-1 grid content-start gap-1.5 overflow-y-auto overscroll-contain px-1 pb-1">
                    {board.rows.map(line)}
                    {board.near.length > 0 && <li aria-hidden="true" className="text-center leading-3 font-black text-ink-tertiary">···</li>}
                    {board.near.map(line)}
                  </ol>
                ) : kind === 'friends' && !signedIn ? (
                  <a href={signInFirst('/arena/?online')} className="link min-h-11 self-start justify-self-center pt-3 text-footnote">{t('Sign in to see your friends')}</a>
                ) : board && (
                  <p className="self-start rounded-2xl border-2 border-dashed border-divider px-3.5 py-4 text-center text-footnote text-ink-secondary">
                    {kind === 'week' ? t('Nobody has won this week. The top three get 600, 400 and 200 points.') : kind === 'all' ? t('Nobody is on the board yet. Win one and you’re first.') : t('None of your friends have played yet.')}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}

/** 他平时怎么打：挑最突出的两样 */
export function habits(h: Partial<Habit>): string[] {
  const all: [number, string][] = [
    [(h.smash ?? 0) / 0.42, 'Smashes a lot'], [(h.drop ?? 0) / 0.42, 'Drops a lot'], [(h.clear ?? 0) / 0.5, 'Clears a lot'], [(h.jump ?? 0) / 0.5, 'Jumps to smash'],
    [(h.soft ?? 0) / 0.5, 'Plays the net'], [(h.drive ?? 0) / 0.35, 'Drives it flat'], [(h.cross ?? 0) / 0.55, 'Goes cross-court'], [(h.body ?? 0) / 0.4, 'Aims at the body'], [(h.hold ?? 0) / 0.2, 'Holds the shot'],
  ];
  return all.filter(([n]) => n >= 1).sort((a, b) => b[0] - a[0]).slice(0, 2).map(([, s]) => s);
}

function PlayerCard({ card, onClone }: { card: Card; onClone: () => void }) {
  const games = card.wins + card.losses;
  const does = habits(card.habit);
  const { outfit: o } = card;
  return (
    <>
      <div className="flex items-center gap-3">
        <Badge level={card.level} big />
        <div className="min-w-0 flex-1">
          <h2 id="ladder" className="truncate text-title3">{card.name}</h2>
          <p className="text-footnote font-bold text-ink-secondary tabular-nums">{[card.rank && `#${card.rank}`, card.rating, card.medals > 0 && t('{n} medal|{n} medals', { n: card.medals })].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      {games > 0 && (
        <div className="flex items-center gap-3 rounded-2xl border-2 border-divider bg-surface px-3 py-2">
          <p className="flex-1 text-subhead font-bold tabular-nums">{t('{n} won, {m} lost', { n: card.wins, m: card.losses })}</p>
          <span className="flex gap-1">{card.form.map((won, i) => <i key={i} aria-label={won ? t('Won') : t('Lost')} className={`size-3.5 rounded-full border-2 border-stroke ${won ? 'bg-lime' : 'bg-surface-muted'}`} />)}</span>
        </div>
      )}
      <p className="flex flex-wrap gap-1.5">
        <span className="chip bg-surface">{t(racketOf(o.racket ?? '').name)}</span>
        <span className="chip bg-surface">{t(cordOf(o.string).name)} · {t('{n} lb', { n: pounds(o.tension) })}</span>
        {does.map((s) => <span key={s} className="chip bg-lavender text-on-accent">{t(s)}</span>)}
      </p>
      {card.me ? <History /> : (
        <div className="grid gap-2">
          <button type="button" autoFocus onClick={onClone} className="button button-lg w-full"><Icon name="bolt" className="size-5" />{t('Play their clone')}</button>
          <p className="text-footnote text-ink-secondary">{t('The computer plays the way they play. Your level doesn’t change.')}</p>
        </div>
      )}
    </>
  );
}

/** 我最近的排位 */
function History() {
  const [all, setAll] = useState<Past[] | null>(null);
  useEffect(() => {
    let on = true;
    void loadHistory().then((x) => on && setAll(x));
    return () => {
      on = false;
    };
  }, []);
  if (!all?.length) return all && <p className="rounded-2xl border-2 border-dashed border-divider px-3.5 py-4 text-center text-footnote text-ink-secondary">{t('Your ranked matches will show up here.')}</p>;
  return (
    <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] gap-2">
      <h3 className="text-subhead font-bold">{t('Recent matches')}</h3>
      <ol className="-mx-1 grid content-start gap-1.5 overflow-y-auto overscroll-contain px-1 pb-1">
        {all.map((p) => (
          <li key={p.at} className="flex items-center gap-2.5 rounded-2xl border-2 border-divider bg-surface px-2.5 py-2">
            <i aria-label={p.won ? t('Won') : t('Lost')} className={`size-3.5 shrink-0 rounded-full border-2 border-stroke ${p.won ? 'bg-lime' : 'bg-surface-muted'}`} />
            <b className="min-w-0 flex-1 truncate text-subhead">{p.house ? personName(OPPONENTS[p.house - 1].name) : p.name ?? '–'}{p.clone && <span className="font-medium text-ink-secondary"> · {t('Clone')}</span>}</b>
            {p.mine !== null && p.theirs !== null && <span className="text-footnote font-bold tabular-nums">{p.mine}–{p.theirs}</span>}
            <span className={`w-9 text-right text-footnote font-black tabular-nums ${p.change < 0 ? 'text-ink-secondary' : ''}`}>{p.change > 0 ? `+${p.change}` : p.change < 0 ? `−${-p.change}` : '0'}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const Spin = () => <span aria-hidden="true" className="size-4 shrink-0 animate-spin rounded-full border-[3px] border-current border-t-transparent" />;
