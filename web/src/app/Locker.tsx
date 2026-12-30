// 赛前：左边选自己（球员、球拍、球鞋、球衣），右边选对手，下面选打到几分、开始。
// 中间就是那个三维的人，点哪件马上穿上看。手机上左右两边合成一张，上面切换

import { useEffect, useRef, useState } from 'react';
import { CHEERS, type Outfit, racketOf, RACKETS, SHIRTS, shoesOf, SHOES } from '../game/kit';
import { TARGETS } from '../game/progress';
import { JUMP_FROM, overall, RATINGS, type Ratings, TRAIN_MAX, trainCost } from '../game/ratings';
import type { Rival } from '../game/rivals';
import { cordOf, STRINGS } from '../game/strings';
import { OPPONENTS, playerOf, ratingsOf, ROSTER, type Tier, type Trained, trainedRatings } from '../game/roster';
import { jumpTips, ratingName } from '../game/words';
import { priceOf } from '../game/price';
import { itemId, type GameSave, type Kind } from './gameSave';
import { levelText, personName, Portrait, Shirt, Tee } from './GameHud';
import { POP } from '../game/style';
import { t } from './i18n';
import { Icon } from './icons';
import { Badge } from './Ladder';
import { Arrival, BuyPoints, Points, Purchases } from './PointShop';
import { count, money, type PointShop } from './buying';
import type { Standing } from './standings';
import { signInFirst } from './Shell';
import { Reel } from './Stringer';
import { Button, toast } from './ui';

const TABS: [Kind, string][] = [['player', 'Athlete'], ['racket', 'Racket'], ['shoes', 'Shoes'], ['shirt', 'Shirt'], ['win', 'Emotes']];
const LISTS = { player: ROSTER, racket: RACKETS, string: STRINGS, shoes: SHOES, shirt: SHIRTS, win: CHEERS };
const tierName: Record<Tier, string> = { club: 'Club', national: 'National', legend: 'Legend' };
const tierTint: Record<Tier, string> = { club: 'bg-white', national: 'bg-sky', legend: 'bg-butter' };

export const owns = (save: GameSave | null, kind: Kind, id: string) =>
  LISTS[kind].find((x) => x.id === id)?.price === 0 || Boolean(save?.owned.includes(itemId(kind, id)));

export function Locker({ selfie, outfit, trying, target, save, points, signedIn, onLook, onTry, onWear, onTarget, onBuy, onTrain, shop, richest, onPlay, first, onStrings, onFace, onOnline, onTraining, onCup, standing, onClose, rival, beaten, onRival }: {
  /** 自己的头像，还没拍好是空的 */
  selfie: string;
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
  onTrain: (add: Trained) => Promise<string>;
  /** 买点数；里面的 shop 空着 = 现在不卖 */
  shop: PointShop;
  /** 想靠打球攒点数，和谁打最快，赢一局挣多少 */
  richest: { rival: Rival; gain: number };
  onPlay: (rival: Rival) => void;
  /** 一打开停在哪一栏 */
  first?: Kind;
  /** 去换线 */
  onStrings: () => void;
  onFace: () => void;
  /** 普通对战、排位、和朋友打 */
  onOnline: () => void;
  onTraining: () => void;
  onCup: () => void;
  standing: Standing | null;
  onClose: () => void;
  rival: Rival;
  /** 赢过哪几个 */
  beaten: number[];
  onRival: (r: Rival) => void;
}) {
  /** 手机上一次只看一边 */
  const [side, setSide] = useState<'me' | 'foe'>('me');
  /** 付完款、登录完回来：接着看刚才那一件 */
  const [from] = useState(shop.wanted.current);
  const [tab, setTab] = useState<Kind>(from?.kind ?? first ?? 'player');
  /** 左边这块换成买点数、购买记录 */
  const [page, setPage] = useState<'gear' | 'points' | 'orders'>('gear');
  const [busy, setBusy] = useState(false);
  const player = playerOf(trying.player);
  const item = LISTS[tab].find((x) => x.id === trying[tab])!;
  const mine = owns(save, tab, item.id);
  const trained = save?.trained ?? {};
  /** 这次想加的，还没付点数 */
  const [adding, setAdd] = useState<Trained>(from?.add ?? {});
  const own = trainedRatings('you', trained);
  const add: Trained = Object.fromEntries(RATINGS.map((k) => [k, Math.min(adding[k] ?? 0, TRAIN_MAX - own[k])]).filter(([, n]) => n));
  const cost = RATINGS.reduce((sum, k) => sum + trainCost(own[k], add[k] ?? 0), 0);
  const training = tab === 'player' && trying.player === 'you';
  const grown = training ? { ...trained, ...Object.fromEntries(RATINGS.filter((k) => add[k]).map((k) => [k, (trained[k] ?? 0) + add[k]!])) } : trained;
  const now = trainedRatings(trying.player, grown);
  const was = trainedRatings(trying.player, trained);
  const bonus = tab === 'racket' ? racketOf(trying.racket).add : tab === 'shoes' ? shoesOf(trying.shoes).add : null;

  /** 正在看的这件（或者要加的点）一共多少点，还差多少。退款欠着的也要先还 */
  const wants = training ? cost : mine ? 0 : item.price;
  const owed = save?.owed ?? 0;
  const need = wants ? wants - points + owed : 0;
  // 付过一笔还没到：先等它，免得又付一次
  const selling = shop.pending ? null : shop.shop;
  const label = training ? t('Upgrade your player') : tab === 'player' ? personName(item.name) : t(item.name);
  const want = { kind: tab, id: item.id, ...(training && { add }) };

  // 从那两页回来，焦点回到刚才的按钮；点数够了（别的窗口里买了、刚到账），买点数那一页就没用了
  const opener = useRef<HTMLElement | null>(null);
  const turn = (to: 'points' | 'orders') => (e: { currentTarget: HTMLElement }) => {
    opener.current = e.currentTarget;
    setPage(to);
  };
  const back = () => setPage('gear');
  const enough = page === 'points' && !(selling && need > 0);
  useEffect(() => {
    if (enough) setPage('gear');
  }, [enough]);
  const gear = useRef<HTMLElement>(null);
  useEffect(() => {
    if (page !== 'gear' || !opener.current) return;
    const name = opener.current.dataset.page;
    opener.current = null;
    gear.current?.querySelector<HTMLElement>(`[data-page="${name}"]`)?.focus({ preventScroll: true });
  }, [page]);

  function pick(id: string) {
    shop.wanted.current = null;
    const next = { ...trying, [tab]: id };
    onTry(next);
    setAdd({});
    // 已经有的，点了就是穿上
    if (owns(save, tab, id)) onWear({ ...outfit, [tab]: id });
  }
  // 手机上那一排放不下：换一栏时，把正穿着的那件滚到看得见的地方；付完款回来的，滚到想要的那件
  const worn = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const li = worn.current;
    const ul = li?.parentElement;
    if (li && ul) ul.scrollLeft = li.offsetLeft - ul.offsetLeft - (ul.clientWidth - li.clientWidth) / 2;
  }, [tab]);
  async function buy() {
    setBusy(true);
    const wrong = await onBuy(tab, item.id);
    setBusy(false);
    if (wrong) return toast(wrong, 'error');
    onWear({ ...outfit, [tab]: item.id });
    shop.clear();
  }

  async function train() {
    setBusy(true);
    const wrong = await onTrain(add);
    setBusy(false);
    if (wrong) return toast(wrong, 'error');
    // 弹跳练够了：告诉他怎么跳杀
    if (own.jump < JUMP_FROM && own.jump + (add.jump ?? 0) >= JUMP_FROM) toast(t(jumpTips[0][matchMedia('(pointer: coarse)').matches ? 1 : 0]));
    setAdd({});
    shop.clear();
  }

  return (
    <>
    <header className="game-top pointer-events-none flex items-center justify-between gap-2">
      <button type="button" onClick={onClose} aria-label={t('Quit')} title={t('Quit')}
              className="button button-quiet pointer-events-auto size-11 min-h-0! rounded-full! p-0! whitespace-nowrap xl:w-auto xl:px-4!">
        <Icon name="x" className="size-5" /><span className="max-xl:hidden">{t('Quit')}</span>
      </button>
      <Points n={shop.shown} />
    </header>
    {page === 'points' && selling && need > 0 ? (
      <BuyPoints
        name={label} cost={wants} points={points} owed={owed} shop={selling} rival={personName(richest.rival.name)} wins={Math.ceil(need / richest.gain)}
        orders={shop.orders.length > 0} onPlay={() => { shop.wanted.current = { ...want, had: points, at: 0 }; onPlay(richest.rival); }} onPay={(n) => shop.checkout(n, want)} onOrders={() => setPage('orders')} onBack={back}
      />
    ) : page === 'orders' ? <Purchases orders={shop.orders} onRefund={shop.refund} onBack={back} /> : (
    <section ref={gear} aria-labelledby="locker" className={`game-panel game-me game-ui grid-rows-[auto_auto_minmax(0,1fr)] max-lg:grid-rows-[auto_minmax(0,1fr)_auto] max-lg:max-h-[min(63svh,27rem)] ${side === 'me' ? '' : 'max-lg:hidden'}`}>
      <h2 id="locker" className="text-title3 max-lg:sr-only">{t('Your player')}</h2>
      <div role="tablist" aria-label={t('Locker')} className="grid grid-cols-[repeat(5,auto)] gap-0.5 rounded-full border-2 border-stroke bg-surface-muted p-1">
        {TABS.map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { shop.wanted.current = null; setTab(id); onLook(id); onTry(outfit); setAdd({}); }}
                  className={`press min-h-9 truncate rounded-full px-1.5 text-footnote font-bold ${tab === id ? 'bg-ink text-surface' : 'text-ink-secondary'}`}>{t(name)}</button>
        ))}
      </div>

      <div className="-mx-1 flex min-h-0 flex-col gap-2 overflow-x-hidden overflow-y-auto overscroll-contain px-1 md:gap-3">
        {shop.arrival && <Arrival arrival={shop.arrival} />}
        <ul className="-mx-1 flex shrink-0 snap-x gap-2 overflow-x-auto px-1 pt-1 pb-2 lg:grid lg:grid-cols-5 lg:gap-1.5 lg:overflow-visible">
          {(LISTS[tab] as { id: string; name: string; price: number }[]).map((x) => {
            const on = trying[tab] === x.id;
            const have = owns(save, tab, x.id);
            return (
              <li key={x.id} ref={trying[tab] === x.id ? worn : undefined} className="snap-start">
                <button type="button" aria-pressed={on} onClick={() => pick(x.id)}
                        className={`press grid h-full min-w-[5.5rem] lg:w-full lg:min-w-0 content-start justify-items-center gap-0.5 rounded-2xl border-2 px-2 py-1.5 text-center lg:px-0.5 lg:rounded-xl ${on ? 'border-stroke bg-lime text-on-accent shadow-low' : 'border-divider bg-surface'}`}>
                  <Swatch selfie={selfie} kind={tab} id={x.id} value={tab === 'player' ? overall(trainedRatings(x.id, trained)) : 0} />
                  <span className="game-item-name">{tab === 'player' ? personName(x.name) : t(x.name)}</span>
                  <span className={`flex h-4 items-center gap-1 text-[0.6875rem] font-bold tabular-nums ${on ? '' : 'text-ink-secondary'}`}>
                    {outfit[tab] === x.id ? <Icon name="check" className="size-3.5" /> : have ? null : <><Icon name="lock" className="size-3" />{count(x.price)}</>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="grid shrink-0 gap-2.5 max-lg:gap-2">
          <div className="flex items-center gap-2.5">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-headline">
                <span className="truncate">{tab === 'player' ? personName(item.name) : t(item.name)}</span>
                {tab === 'player' && <span className={`chip px-2! py-0! text-footnote! text-on-accent ${tierTint[player.tier]}`}>{t(tierName[player.tier])}</span>}
              </p>
              {'line' in item && !training && <p className="text-footnote leading-tight text-ink-secondary">{t(item.line)}</p>}
              {training && <button type="button" onClick={onFace} className="link min-h-9 text-footnote">{t('Edit look')}</button>}
            </div>
            {tab !== 'win' && !bonus && <span className="grid size-13 shrink-0 place-items-center rounded-2xl border-2 border-stroke bg-lime text-title3 font-black tabular-nums text-on-accent" aria-label={t('Overall {n}', { n: overall(now) })}>{overall(now)}</span>}
          </div>
          {bonus && (
            <dl className="grid grid-cols-2 gap-2 text-footnote font-bold lg:grid-cols-1">
              {RATINGS.filter(k => bonus[k] || !Object.keys(bonus).length).map(k => {
                const n = bonus[k] ?? 0;
                return <div key={k} className="flex justify-between rounded-xl border-2 border-divider px-3 py-1">
                  <dt>{t(ratingName[k])}</dt>
                  <dd className="tabular-nums">{n > 0 ? '+' : ''}{n}</dd>
                </div>;
              })}
            </dl>
          )}
          {tab !== 'win' && !bonus && <Bars now={now} was={was} onAdd={training && signedIn ? (k) => setAdd({ ...add, [k]: (add[k] ?? 0) + 1 }) : undefined}
                can={(k) => own[k] + (add[k] ?? 0) < TRAIN_MAX && (Boolean(selling) || cost + trainCost(own[k] + (add[k] ?? 0), 1) <= points)} />}
          {tab === 'racket' && (
            <button type="button" onClick={onStrings} className="press flex min-h-14 items-center gap-2.5 rounded-2xl border-2 border-stroke bg-surface px-2.5 py-1 text-left shadow-low max-lg:order-first max-lg:min-h-11 max-lg:py-0">
              <Reel color={cordOf(outfit.string).color} gauge={cordOf(outfit.string).gauge} className="size-9 shrink-0 max-lg:size-7" />
              <span className="min-w-0 flex-1 max-lg:flex max-lg:items-baseline max-lg:justify-between max-lg:gap-2">
                <b className="block truncate text-subhead">{t(cordOf(outfit.string).name)} · {t('{n} lb', { n: outfit.tension })}</b>
                <span className="block truncate text-footnote text-ink-secondary">{t('Restring')}</span>
              </span>
              <Icon name="chevronRight" className="size-5 shrink-0" />
            </button>
          )}
          {training && ratingsOf(trying, grown).jump < JUMP_FROM && <p className="text-footnote text-ink-secondary">{t('Vertical {n} unlocks the jump smash', { n: JUMP_FROM })}</p>}
          {shop.orders.length > 0 && <button type="button" data-page="orders" onClick={turn('orders')} className="link min-h-11 justify-self-start text-footnote">{t('Purchases')}</button>}
        </div>
      </div>

      {wants > 0 && (
        <div className="grid gap-2 border-t-2 border-divider pt-3">
          {!signedIn ? (
            <a href={signInFirst('/arena/?locker')} onClick={() => shop.keepLooking(want)} className="button w-full">{t('Sign in to buy players and gear')}</a>
          ) : (
            <div className={training ? 'grid grid-cols-[1fr_auto] items-center gap-3' : ''}>
              {need > 0 && selling ? <button type="button" data-page="points" onClick={turn('points')} className="button w-full">{t('Get {n} more points', { n: count(need) })}</button>
                : need > 0 ? <Button type="button" disabled className="w-full">{t('{n} more points needed', { n: count(need) })}</Button>
                  : training ? <Button type="button" busy={busy} onClick={train} className="w-full">{t('Upgrade for {n} points', { n: count(cost) })}</Button>
                    : <Button type="button" busy={busy} onClick={buy} className="w-full">{t('Buy for {n} points', { n: count(wants) })}</Button>}
              {training && <button type="button" onClick={() => setAdd({})} className="link min-h-11 px-1 text-footnote">{t('Undo')}</button>}
            </div>
          )}
          {selling && <p className="text-footnote text-ink-secondary tabular-nums">{t('{n} points, about {price}', { n: count(wants), price: money(priceOf(wants, selling.packs), selling.currency) })}</p>}
        </div>
      )}
      {!signedIn && mine && (training || points > 0) && <a href={signInFirst('/arena/?locker')} className="link justify-self-center text-footnote">{training ? t('Sign in to upgrade your player') : t('Sign in to save your points')}</a>}
      {!signedIn && shop.pending && <p role="status" className="text-footnote font-bold">{t('Sign in with the account that paid to see your points.')}</p>}
    </section>
    )}

    <section aria-labelledby="opponent" className={`game-panel game-foe game-ui grid-rows-[auto_auto_minmax(0,1fr)] max-lg:grid-rows-[auto_minmax(0,1fr)_auto] max-lg:max-h-[min(63svh,27rem)] ${side === 'foe' ? '' : 'max-lg:hidden'}`}>
      <h2 id="opponent" className="text-title3 max-lg:sr-only">{t('Opponent')}</h2>
      <div className="flex items-center gap-3 rounded-2xl border-2 border-stroke bg-lime p-3 text-on-accent">
        <Shirt look={rival.look} n={rival.level} />
        <div className="min-w-0">
          <p className="truncate text-headline">{personName(rival.name)}</p>
          <p className="text-footnote font-bold">{t(rival.line)}</p>
        </div>
      </div>
      <ul role="radiogroup" aria-labelledby="opponent" className="-mx-1 grid min-h-0 content-start gap-1.5 overflow-y-auto overscroll-contain px-1 pb-1">
        {OPPONENTS.map((r) => (
          <li key={r.level}>
            <button type="button" role="radio" aria-checked={r.level === rival.level} onClick={() => onRival(r)}
                    className={`press flex w-full items-center gap-2.5 rounded-2xl border-2 px-2.5 py-1 text-left ${r.level === rival.level ? 'border-stroke bg-surface-muted' : 'border-divider bg-surface'}`}>
              <Shirt look={r.look} n={r.level} small />
              <span className="min-w-0 flex-1">
                <b className="block truncate text-subhead">{personName(r.name)}</b>
                <span className="block truncate text-footnote text-ink-secondary">{levelText(r)}</span>
              </span>
              {beaten.includes(r.level) && <span className="chip bg-lime px-2! py-0! text-footnote!"><Icon name="check" className="size-3.5" />{t('Beaten')}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>

    <div className={`game-bar relative max-lg:mt-2 max-lg:grid max-lg:gap-2 ${page === 'gear' ? '' : 'max-lg:hidden!'}`}>
      <div role="tablist" aria-label={t('Choose players')} className="grid grid-cols-2 gap-1 rounded-full border-2 border-stroke bg-surface p-1 lg:hidden">
        {(['me', 'foe'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={side === k} onClick={() => setSide(k)} className={`press min-h-9 truncate rounded-full px-2 text-footnote font-bold ${side === k ? 'bg-ink text-surface' : 'text-ink-secondary'}`}>
            {k === 'me' ? t('Your player') : `${t('Opponent')} · ${personName(rival.name)}`}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2 lg:contents">
        <div role="radiogroup" aria-label={t('First to')} className="flex items-center gap-2">
          <span className="text-subhead font-bold max-lg:sr-only">{t('First to')}</span>
          {TARGETS.map((n) => (
            <button key={n} type="button" role="radio" aria-checked={target === n} onClick={() => onTarget(n)}
                    className={`press h-11 min-w-11 rounded-full border-2 text-subhead font-black tabular-nums lg:min-w-14 ${target === n ? 'border-stroke bg-lime text-on-accent' : 'border-stroke bg-surface'}`}>{n}</button>
          ))}
        </div>
        <button type="button" onClick={onTraining} className="button button-quiet min-w-0 px-3! max-lg:flex-1 lg:px-5!"><Icon name="challenge" className="size-5 shrink-0" /><span className="truncate">{t('Training')}</span></button>
        <button type="button" data-icon onClick={onCup} aria-label={t('Tournament')} className="button button-quiet px-3! lg:px-5!"><Icon name="trophy" className="size-5 shrink-0" /><span className="max-lg:hidden">{t('Tournament')}</span></button>
      </div>
      <div className="flex gap-2 lg:contents">
        <button type="button" onClick={onOnline} className="button button-lg shrink-0 bg-butter! px-4! text-on-accent!">{standing ? <Badge level={standing.level} /> : <Icon name="globe" className="size-5 shrink-0" />}{t('Online')}</button>
        <button type="button" autoFocus onClick={() => onPlay(rival)} className="button button-lg min-w-0 flex-1 px-3! lg:min-w-64 lg:flex-none"><Icon name="play" className="size-5 shrink-0" /><span className="truncate">{t('Start match')}</span></button>
      </div>
    </div>
    </>
  );
}

/** 七项能力。换装备时，涨的部分画成绿的，掉的画成红的 */
function Bars({ now, was, onAdd, can }: { now: Ratings; was: Ratings; onAdd?: (k: keyof Ratings) => void; can: (k: keyof Ratings) => boolean }) {
  // 自己的人：每一项后面一个加号，加的先记着，按下面的按钮才花点数
  if (onAdd) {
    return (
      <ul className="grid grid-cols-2 gap-1.5 lg:grid-cols-1">
        {RATINGS.map((k) => (
          <li key={k} className="grid min-h-11 min-w-0 grid-cols-[minmax(0,1fr)_auto_2.25rem] items-center gap-x-2 rounded-xl border-2 border-divider pl-2.5 text-footnote font-bold lg:min-h-9">
            <span className="leading-tight wrap-anywhere text-ink-secondary">{t(ratingName[k])}</span>
            <span className={`tabular-nums ${now[k] > was[k] ? 'rounded-full bg-mint px-1.5 text-on-accent' : ''}`}>{now[k]}</span>
            <button type="button" disabled={!can(k)} onClick={() => onAdd(k)} aria-label={t('Add to {name}', { name: t(ratingName[k]) })}
                    className="press grid h-full place-items-center rounded-r-[0.6rem] bg-lime text-on-accent disabled:bg-surface-muted disabled:text-ink-tertiary"><Icon name="plus" className="size-4" /></button>
          </li>
        ))}
      </ul>
    );
  }
  // 手机上四个一排、条在字下面，省高度；电脑上一项一行
  return (
    <dl className="grid gap-y-1 text-footnote font-bold max-md:grid-cols-4 max-md:gap-x-2.5 max-md:gap-y-1.5 max-md:text-[0.6875rem]">
      {RATINGS.map((k) => {
        const [a, b] = [Math.min(now[k], was[k]), Math.max(now[k], was[k])];
        const w = (n: number) => `${Math.max(4, ((n - 30) / 69) * 100)}%`;
        return (
          <div key={k} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1 md:grid-cols-[5.25rem_minmax(0,1fr)_1.5rem] md:gap-2">
            <dt className="truncate text-ink-secondary max-md:col-span-2">{t(ratingName[k])}</dt>
            <dd aria-hidden="true" className="relative h-2.5 overflow-hidden rounded-full border-2 border-stroke bg-surface-muted">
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

/** 四个小人：头的位置，身子和手脚的线，球拍 */
const POSES: Record<string, { head: [number, number]; body: string; racket: [number, number, number] }> = {
  monkey: { head: [15, 17], body: 'M20 22 31 26M31 26 25 34 24 43M31 26 37 34 38 43M21 23 17 31 10 35M24 24 33 17 40 15', racket: [8, 37, -140] },
  trophy: { head: [24, 14], body: 'M24 21V32M24 32 19 37 23 43M24 32 29 37 25 43M24 23 14 18 13 9M24 23 34 18 35 9', racket: [13, 6, 90] },
  dino: { head: [18, 13], body: 'M21 20 27 31M27 31 21 36 22 43M27 31 34 36 33 43M22 22 16 26 12 24M23 24 18 29 14 28', racket: [12, 23, -25] },
  strut: { head: [27, 11], body: 'M25 18 23 30M23 30 15 36 11 43M23 30 32 35 37 42M25 20 16 25 10 21M25 20 33 26 39 22', racket: [40, 21, 40] },
};

function Swatch({ kind, id, value, selfie }: { kind: Kind; id: string; value: number; selfie: string }) {
  const ink = { stroke: '#17140f', strokeWidth: 2.4, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  if (kind === 'win') {
    const { head: [x, y], body, racket: [a, b, turn] } = POSES[id];
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true" className="size-9" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <g transform={`rotate(${turn} ${a} ${b})`}>
          <path d={`M${a} ${b}v-5`} stroke="#17140f" strokeWidth="2.4" />
          <ellipse cx={a} cy={b - 8.5} rx="3.4" ry="4.4" fill="#ffffff" stroke="#17140f" strokeWidth="2" />
        </g>
        <path d={body} stroke="#17140f" strokeWidth="7.6" /><circle cx={x} cy={y} r="5.6" fill="#ffc98f" stroke="#17140f" strokeWidth="2.4" />
        <path d={body} stroke="#ff7d6b" strokeWidth="3.4" />
      </svg>
    );
  }
  if (kind === 'racket') {
    const r = RACKETS.find((x) => x.id === id)!;
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true" className="size-9">
        <g transform="rotate(38 24 24)" fill="none">
          <path d="M24 24v13" stroke="#17140f" strokeWidth="3.4" /><path d="M24 28v4" stroke={r.frame} strokeWidth="2" />
          <path d="M24 35v11" stroke="#17140f" strokeWidth="7" strokeLinecap="round" />
          <path d="M24 36v9" stroke={r.grip} strokeWidth="3.6" strokeLinecap="round" />
          <ellipse cx="24" cy="12.5" rx="9.5" ry="11.5" fill="#fff" stroke="#17140f" strokeWidth="6" />
          <ellipse cx="24" cy="12.5" rx="9.5" ry="11.5" stroke={r.frame} strokeWidth="2.8" />
          <ellipse cx="24" cy="12.5" rx="9.5" ry="11.5" stroke={r.accent} strokeWidth="2.8" pathLength="100" strokeDasharray="12 14 14 20 14 26" />
          <path d="M20 4v17M24 2.5v20M28 4v17M16 9h16M15.5 13h17M16.5 17h15" stroke="#17140f" strokeWidth=".7" opacity=".55" />
        </g>
      </svg>
    );
  }
  if (kind === 'shoes') {
    const s = SHOES.find((x) => x.id === id)!;
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true" className="size-9">
        <path d="M6 15c4 3 9 2 11-1l9 8c4 3 10 3 14 6 2 1.5 2 5 2 6H6V15Z" fill={s.color} {...ink} />
        <path d="M34 25.4c2.4.8 4.4 1.6 6 2.6 2 1.5 2 5 2 6h-9c-1-3 0-6 1-8.6ZM6 15c1.3 1 2.7 1.5 4 1.6.7 6 .5 12-.5 17.4H6V15Z" fill={s.accent} {...ink} strokeWidth="1.6" />
        <path d="M6 34h36v4H6z" fill="#fff" {...ink} /><path d="M7 38h34" stroke={s.gum} strokeWidth="2" />
        <path d="m20 21 4-3.5M24 24.5l4-3.5" fill="none" {...ink} />
      </svg>
    );
  }
  if (kind === 'shirt' && id === 'own') {
    return (
      <svg viewBox="0 0 56 56" aria-hidden="true" className="size-9">
        <path d="M19 6 5 13l5 13 6-2.5V50h24V23.5l6 2.5 5-13-14-7c-1.5 4-4.5 6-9 6s-7.5-2-9-6Z" fill="#ffffff" {...ink} strokeDasharray="4 3" />
      </svg>
    );
  }
  if (POP && kind === 'player' && (id !== 'you' || selfie)) {
    return (
      <span className="relative block">
        {id === 'you' ? <img src={selfie} alt="" className="size-10 rounded-xl border-2 border-stroke object-cover" /> : <Portrait who={id} className="size-10" />}
        <b className="absolute -right-1.5 -bottom-1 rounded-md border-2 border-stroke bg-surface px-1 text-[0.6875rem] leading-tight font-black tabular-nums">{value}</b>
      </span>
    );
  }
  return (
    <Tee look={kind === 'player' ? playerOf(id).look : SHIRTS.find((x) => x.id === id)!} className="size-9">
      {kind === 'player' && <text x="28" y="37" textAnchor="middle" fontSize="17" fontWeight="900" fill="#17140f" stroke="#fff" strokeWidth="4" paintOrder="stroke">{value}</text>}
    </Tee>
  );
}
