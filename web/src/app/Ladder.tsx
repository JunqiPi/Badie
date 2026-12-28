// 排位那一页：我几级、找对手、排行榜。打完以后的那一行也在这里

import { useEffect, useState } from 'react';
import { HudButton } from './GameHud';
import { t } from './i18n';
import { Icon } from './icons';
import { type Row, type Standing, STEP, toNext, topPlayers } from './standings';
import { signInFirst } from './Shell';

/** 一到九级的颜色：越往上越亮，九级是墨底荧光字 */
const TINT = ['#ffffff', '#9fe8c3', '#a8d8ff', '#c8beff', '#ffb3cf', '#ffc98f', '#ffe36e', '#d4f33f', '#17140f'];
export const Badge = ({ level, big = false }: { level: number; big?: boolean }) => (
  <span aria-label={t('Level {n}', { n: level })} className={`grid shrink-0 place-items-center rounded-[32%] border-2 border-stroke font-black tabular-nums ${big ? 'size-14 text-title shadow-low' : 'size-8 text-subhead'}`}
        style={{ background: TINT[level - 1], color: level === 9 ? '#d4f33f' : '#17140f' }}>{level}</span>
);

/** 离下一级还差多少 */
export function Climb({ s, change }: { s: Standing; change?: number | null }) {
  return (
    <div className="flex items-center gap-3">
      <Badge level={s.level} big />
      <div className="grid min-w-0 flex-1 gap-1.5">
        <p className="flex items-baseline gap-2">
          <b className="flex-1 truncate text-headline">{t('Level {n}', { n: s.level })}</b>
          {typeof change === 'number' && change !== 0 && <span className={`chip animate-pop px-2! py-0! tabular-nums ${change > 0 ? 'bg-lime' : 'bg-peach'}`}>{change > 0 ? `+${change}` : `−${-change}`}</span>}
          <span className="text-footnote font-bold text-ink-secondary tabular-nums">{s.level >= 9 ? s.rating : `${s.rating % STEP}/${STEP}`}</span>
        </p>
        <span className="relative h-3 overflow-hidden rounded-full border-2 border-stroke bg-surface-muted"><i className="absolute inset-y-0 left-0 bg-lime transition-[width] duration-700" style={{ width: `${toNext(s) * 100}%` }} /></span>
      </div>
    </div>
  );
}

export function Ladder({ standing, signedIn, seeking, found, wrong, instead, onSeek, onStop, onInstead, onClose }: {
  standing: Standing | null;
  signedIn: boolean;
  /** 找了几秒了；null = 没在找 */
  seeking: number | null;
  /** 配上的人的名字：正在等两边连上 */
  found: string | null;
  wrong: string;
  /** 找不到人时，先和谁打 */
  instead: string;
  onSeek: () => void;
  onStop: () => void;
  onInstead: () => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    let on = true;
    void topPlayers().then((r) => on && setRows(r));
    return () => {
      on = false;
    };
  }, [standing?.rating]);
  const busy = seeking !== null || found !== null;
  const clock = `${Math.floor((seeking ?? 0) / 60)}:${String((seeking ?? 0) % 60).padStart(2, '0')}`;
  return (
    <>
      <header className="game-top pointer-events-none flex items-center justify-between gap-2"><HudButton icon="x" label={t('Close')} onClick={onClose} /></header>
      <section aria-labelledby="ladder" className="game-panel game-foe game-ui flex! animate-sheet flex-col lg:my-auto max-lg:max-h-[min(68svh,34rem)]">
        <h2 id="ladder" className="text-title3">{t('Ranked')}</h2>
        {signedIn && standing && <Climb s={standing} />}
        {found !== null ? (
          <p role="status" className="flex items-center gap-2 rounded-2xl border-2 border-stroke bg-lime px-3.5 py-3 font-bold text-on-accent"><Spin />{t('Found {name}. Connecting…', { name: found })}</p>
        ) : seeking !== null ? (
          <div className="grid gap-2">
            <p role="status" className="flex items-center gap-2 rounded-2xl border-2 border-stroke bg-surface-muted px-3.5 py-3 font-bold"><Spin /><span className="flex-1">{t('Looking for a player')}</span><span className="tabular-nums">{clock}</span></p>
            {seeking >= 20 && (
              <>
                <p className="text-footnote text-ink-secondary">{t('Nobody is free right now. You can keep waiting, or play the computer.')}</p>
                <button type="button" onClick={onInstead} className="button button-quiet w-full">{t('Play {name}', { name: instead })}</button>
              </>
            )}
            <button type="button" onClick={onStop} className="link min-h-11 justify-self-center text-footnote">{t('Cancel')}</button>
          </div>
        ) : signedIn ? (
          <div className="grid gap-2">
            {wrong && <p role="alert" className="text-footnote font-bold text-danger">{wrong}</p>}
            <button type="button" autoFocus onClick={onSeek} className="button button-lg w-full"><Icon name="bolt" className="size-5" />{t('Find an opponent')}</button>
            <p className="text-footnote text-ink-secondary">{standing && standing.level < 5 ? t('Beating the computer takes you to Level 5. After that, only real players count.') : t('First to 11. Both players are evened out to the same overall.')}</p>
          </div>
        ) : (
          <a href={signInFirst('/arena/?ranked')} className="button button-lg w-full">{t('Sign in to play ranked')}</a>
        )}
        {!busy && (
          <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] gap-2">
            <h3 className="flex items-baseline justify-between text-subhead font-bold">{t('Leaderboard')}{standing?.rank && <span className="text-footnote text-ink-secondary">{t('You are #{n}', { n: standing.rank })}</span>}</h3>
            {rows?.length ? (
              <ol className="-mx-1 grid content-start gap-1.5 overflow-y-auto overscroll-contain px-1 pb-1">
                {rows.map((r, i) => (
                  <li key={i} className={`flex items-center gap-2.5 rounded-2xl border-2 px-2.5 py-1.5 ${r.me ? 'border-stroke bg-lime text-on-accent' : 'border-divider bg-surface'}`}>
                    <span className="w-6 text-center text-footnote font-black tabular-nums">{r.rank}</span>
                    <Badge level={r.level} />
                    <b className="min-w-0 flex-1 truncate text-subhead">{r.name}</b>
                    <span className="text-footnote font-bold tabular-nums">{r.rating}</span>
                  </li>
                ))}
              </ol>
            ) : rows && <p className="rounded-2xl border-2 border-dashed border-divider px-3.5 py-4 text-center text-footnote text-ink-secondary">{t('Nobody is on the board yet. Win one and you’re first.')}</p>}
          </div>
        )}
      </section>
    </>
  );
}

const Spin = () => <span aria-hidden="true" className="size-4 shrink-0 animate-spin rounded-full border-[3px] border-current border-t-transparent" />;
