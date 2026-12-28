// 更衣室：选球员、球拍、球鞋、球衣，选打到几分。人物就是后面那个三维的人，点哪件马上穿上看

import { useState } from 'react';
import { type Outfit, RACKETS, SHIRTS, SHOES } from '../game/kit';
import { TARGETS } from '../game/progress';
import { overall, RATINGS, type Ratings } from '../game/ratings';
import { playerOf, ratingsOf, ROSTER, type Tier } from '../game/roster';
import { ratingName } from '../game/words';
import { itemId, type GameSave, type Kind } from './gameSave';
import { t } from './i18n';
import { Icon } from './icons';
import { signInFirst } from './Shell';
import { Button, toast } from './ui';

const TABS: [Kind, string][] = [['player', 'Athlete'], ['racket', 'Racket'], ['shoes', 'Shoes'], ['shirt', 'Shirt']];
const LISTS = { player: ROSTER, racket: RACKETS, shoes: SHOES, shirt: SHIRTS };
const tierName: Record<Tier, string> = { club: 'Club', national: 'National', legend: 'Legend' };
const tierTint: Record<Tier, string> = { club: 'bg-white', national: 'bg-sky', legend: 'bg-butter' };

export const owns = (save: GameSave | null, kind: Kind, id: string) =>
  LISTS[kind].find((x) => x.id === id)?.price === 0 || Boolean(save?.owned.includes(itemId(kind, id)));

export function Locker({ outfit, trying, target, save, points, signedIn, onLook, onTry, onWear, onTarget, onBuy, onPlay, onFriend, onClose, playLabel }: {
  /** 真正穿着的 */
  outfit: Outfit;
  /** 正在看的那一身（可能还没买） */
  trying: Outfit;
  target: number;
  save: GameSave | null;
  points: number;
  signedIn: boolean;
  /** 正在翻哪一类：镜头凑近看 */
  onLook: (kind: Kind) => void;
  onTry: (o: Outfit) => void;
  onWear: (o: Outfit) => void;
  onTarget: (n: number) => void;
  onBuy: (kind: Kind, id: string) => Promise<string>;
  onPlay: () => void;
  onFriend: () => void;
  onClose: () => void;
  playLabel: string;
}) {
  const [tab, setTab] = useState<Kind>('player');
  const [busy, setBusy] = useState(false);
  const player = playerOf(trying.player);
  const item = LISTS[tab].find((x) => x.id === trying[tab])!;
  const mine = owns(save, tab, item.id);

  function pick(id: string) {
    const next = { ...trying, [tab]: id };
    onTry(next);
    // 已经有的，点了就是穿上
    if (owns(save, tab, id)) onWear({ ...outfit, [tab]: id });
  }
  async function buy() {
    setBusy(true);
    const wrong = await onBuy(tab, item.id);
    setBusy(false);
    if (wrong) return toast(wrong, 'error');
    onWear({ ...outfit, [tab]: item.id });
  }

  return (
    <section aria-labelledby="locker" className="pointer-events-auto mt-auto grid max-h-[min(76svh,33rem)] w-full grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-3 rounded-[24px] border-2 border-stroke bg-surface p-3.5 shadow-card sm:p-4 md:my-auto md:ml-auto md:max-h-full md:w-[25rem]">
      <div className="flex items-center gap-2">
        <h2 id="locker" className="flex-1 text-title3">{t('Locker')}</h2>
        <Points n={points} />
        <button type="button" onClick={onClose} aria-label={t('Close')} className="button button-quiet size-9 min-h-0! rounded-full! p-0! shadow-none!"><Icon name="x" className="size-4" /></button>
      </div>
      <div role="tablist" aria-label={t('Locker')} className="grid grid-cols-4 gap-1 rounded-full border-2 border-stroke bg-surface-muted p-1">
        {TABS.map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); onLook(id); onTry(outfit); }}
                  className={`press min-h-9 truncate rounded-full px-1 text-footnote font-bold ${tab === id ? 'bg-ink text-surface' : 'text-ink-secondary'}`}>{t(name)}</button>
        ))}
      </div>

      <div className="-mx-1 flex min-h-0 flex-col gap-2 overflow-x-hidden overflow-y-auto overscroll-contain px-1 md:gap-3">
        <ul className="-mx-1 flex shrink-0 snap-x gap-2 overflow-x-auto px-1 pt-1 pb-2">
          {LISTS[tab].map((x) => {
            const on = trying[tab] === x.id;
            const have = owns(save, tab, x.id);
            return (
              <li key={x.id} className="snap-start">
                <button type="button" aria-pressed={on} onClick={() => pick(x.id)}
                        className={`press grid h-full w-[5.5rem] justify-items-center gap-0.5 rounded-2xl border-2 px-0.5 py-1.5 text-center md:gap-1 md:py-2 ${on ? 'border-stroke bg-lime text-on-accent shadow-low' : 'border-divider bg-surface'}`}>
                  <Swatch kind={tab} id={x.id} />
                  <span className="w-full truncate text-footnote font-bold">{tab === 'player' && x.id !== 'you' ? x.name : t(x.name)}</span>
                  <span className={`flex h-4 items-center gap-1 text-[0.6875rem] font-bold tabular-nums ${on ? '' : 'text-ink-secondary'}`}>
                    {outfit[tab] === x.id ? <Icon name="check" className="size-3.5" /> : have ? null : <><Icon name="lock" className="size-3" />{x.price}</>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="grid shrink-0 gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-headline">
                <span className="truncate">{tab === 'player' && item.id !== 'you' ? item.name : t(item.name)}</span>
                {tab === 'player' && <span className={`chip px-2! py-0! text-footnote! text-on-accent ${tierTint[player.tier]}`}>{t(tierName[player.tier])}</span>}
              </p>
              {'line' in item && <p className="text-footnote text-ink-secondary">{t(item.line)}</p>}
            </div>
            <span className="grid size-13 shrink-0 place-items-center rounded-2xl border-2 border-stroke bg-lime text-title3 font-black tabular-nums text-on-accent" aria-label={t('Overall {n}', { n: overall(ratingsOf(trying)) })}>{overall(ratingsOf(trying))}</span>
          </div>
          <Bars now={ratingsOf(trying)} was={ratingsOf(outfit)} />
        </div>
      </div>

      <div className="grid gap-2.5 border-t-2 border-divider pt-3">
        {!mine ? (
          !signedIn ? (
            <a href={signInFirst('/arena/?locker')} className="button w-full">{t('Sign in to buy players and gear')}</a>
          ) : (
            <Button type="button" busy={busy} disabled={points < item.price} onClick={buy} className="w-full">
              {points < item.price ? t('{n} more points to go', { n: item.price - points }) : t('Buy for {n} points', { n: item.price })}
            </Button>
          )
        ) : (
          <>
            <div role="radiogroup" aria-label={t('Play to')} className="flex items-center gap-2">
              <span className="flex-1 text-subhead font-bold">{t('Play to')}</span>
              {TARGETS.map((n) => (
                <button key={n} type="button" role="radio" aria-checked={target === n} onClick={() => onTarget(n)}
                        className={`press h-9 min-w-12 rounded-full border-2 text-subhead font-black tabular-nums ${target === n ? 'border-stroke bg-lime text-on-accent' : 'border-divider bg-surface'}`}>{n}</button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={onFriend} className="button button-quiet px-3!"><Icon name="users" className="size-5 shrink-0" />{t('Play a friend')}</button>
              <button type="button" onClick={onPlay} className="button px-3!"><Icon name="play" className="size-5 shrink-0" />{playLabel}</button>
            </div>
          </>
        )}
        {!signedIn && points > 0 && mine && <a href={signInFirst('/arena/?locker')} className="link justify-self-center text-footnote">{t('Sign in to keep your points')}</a>}
      </div>
    </section>
  );
}

export const Points = ({ n }: { n: number }) => (
  <span className="chip gap-1 bg-butter text-on-accent tabular-nums" aria-label={t('{n} points', { n })}><Icon name="coins" className="size-4" />{n}</span>
);

/** 七项能力。换装备时，涨的部分画成绿的，掉的画成红的 */
function Bars({ now, was }: { now: Ratings; was: Ratings }) {
  // 手机上四个一排、条在字下面，省高度；电脑上一项一行
  return (
    <dl className="grid gap-y-1 text-footnote font-bold max-md:grid-cols-4 max-md:gap-x-2.5 max-md:gap-y-1.5 max-md:text-[0.6875rem]">
      {RATINGS.map((k) => {
        const [a, b] = [Math.min(now[k], was[k]), Math.max(now[k], was[k])];
        const w = (n: number) => `${Math.max(4, ((n - 30) / 69) * 100)}%`;
        return (
          <div key={k} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1 md:grid-cols-[4.75rem_minmax(0,1fr)_1.5rem] md:gap-2">
            <dt className="truncate text-ink-secondary">{t(ratingName[k])}</dt>
            <dd aria-hidden="true" className="relative h-2.5 overflow-hidden rounded-full border-2 border-stroke bg-surface-muted max-md:order-last max-md:col-span-2">
              {a !== b && <i className={`absolute inset-y-0 left-0 ${now[k] > was[k] ? 'bg-mint' : 'bg-pink'}`} style={{ width: w(b) }} />}
              <i className="absolute inset-y-0 left-0 bg-ink" style={{ width: w(a) }} />
            </dd>
            <dd className="text-right tabular-nums">{now[k]}</dd>
          </div>
        );
      })}
    </dl>
  );
}

function Swatch({ kind, id }: { kind: Kind; id: string }) {
  const ink = { stroke: '#17140f', strokeWidth: 2.4, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  if (kind === 'racket') {
    const r = RACKETS.find((x) => x.id === id)!;
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true" className="size-9 md:size-11">
        <g transform="rotate(38 24 24)" fill="none">
          <path d="M24 24v13" stroke="#17140f" strokeWidth="3.4" />
          <path d="M24 35v11" stroke="#17140f" strokeWidth="7" strokeLinecap="round" />
          <path d="M24 36v9" stroke={r.grip} strokeWidth="3.6" strokeLinecap="round" />
          <ellipse cx="24" cy="12.5" rx="9.5" ry="11.5" fill="#fff" stroke="#17140f" strokeWidth="6" />
          <ellipse cx="24" cy="12.5" rx="9.5" ry="11.5" stroke={r.frame} strokeWidth="2.6" />
          <path d="M20 4v17M24 2.5v20M28 4v17M16 9h16M15.5 13h17M16.5 17h15" stroke="#17140f" strokeWidth=".7" opacity=".55" />
        </g>
      </svg>
    );
  }
  if (kind === 'shoes') {
    const s = SHOES.find((x) => x.id === id)!;
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true" className="size-9 md:size-11">
        <path d="M6 15c4 3 9 2 11-1l9 8c4 3 10 3 14 6 2 1.5 2 5 2 6H6V15Z" fill={s.color} {...ink} />
        <path d="M6 34h36v4H6z" fill="#fff" {...ink} />
        <path d="m20 21 4-3.5M24 24.5l4-3.5" fill="none" {...ink} />
      </svg>
    );
  }
  const look = kind === 'player' ? playerOf(id).look : { ...SHIRTS.find((x) => x.id === id)! };
  const own = kind === 'shirt' && id === 'own';
  return (
    <svg viewBox="0 0 56 56" aria-hidden="true" className="size-9 md:size-11">
      <path d="M19 6 5 13l5 13 6-2.5V50h24V23.5l6 2.5 5-13-14-7c-1.5 4-4.5 6-9 6s-7.5-2-9-6Z" fill={own ? '#ffffff' : look.shirt} stroke="#17140f" strokeWidth="2.5" strokeLinejoin="round" strokeDasharray={own ? '4 3' : undefined} />
      {!own && <path d="M16 23.5V33M40 23.5V33" stroke={look.trim} strokeWidth="3" />}
      {kind === 'player' && <text x="28" y="37" textAnchor="middle" fontSize="16" fontWeight="900" fill={look.shirt === '#17140f' ? '#fff' : '#17140f'}>{overall(playerOf(id).ratings)}</text>}
    </svg>
  );
}
