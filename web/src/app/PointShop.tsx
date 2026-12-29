// 点数不够时的那张单子、到账那一条、购买记录。都在更衣室左边那块里换着出现：人还在眼前，穿着想要的那一件。
// 只在点数不够的时候才有；打球挣和花钱买并排放；默认选刚好够的那一份；点了只是去付款页，在那边确认才扣钱

import { type ReactNode, useEffect, useRef, useState } from 'react';
import { offers, type Shop } from '../game/price';
import { t } from './i18n';
import { Icon } from './icons';
import { count, money, type Arrival as Arrived, type Order, type PointShop } from './buying';
import { Button, toast } from './ui';
import { day } from './time';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 点数。变多变少时数字滚过去，最多 0.8 秒 */
export function Points({ n }: { n: number }) {
  const [shown, setShown] = useState(n);
  const now = useRef(n);
  useEffect(() => {
    const from = now.current;
    if (from === n) return;
    const long = calm() ? 0 : Math.min(800, 240 + Math.abs(n - from));
    const began = performance.now();
    let frame = 0;
    const roll = (at: number) => {
      const k = long ? Math.min(1, Math.max(0, (at - began) / long)) : 1;
      now.current = Math.round(from + (n - from) * (1 - (1 - k) ** 3));
      setShown(now.current);
      if (k < 1) frame = requestAnimationFrame(roll);
    };
    frame = requestAnimationFrame(roll);
    return () => cancelAnimationFrame(frame);
  }, [n]);
  return (
    <span className="chip gap-1 bg-butter text-on-accent tabular-nums"><Icon name="coins" className="size-4" /><span aria-hidden="true">{count(shown)}</span><span className="sr-only">{t('Points: {n}', { n: count(n) })}</span></span>
  );
}

/** 换进来的一页：标题、返回。打开时焦点放到标题上，Esc 回去 */
function Page({ title, sub, onBack, children }: { title: string; sub?: ReactNode; onBack: () => void; children: ReactNode }) {
  const head = useRef<HTMLHeadingElement>(null);
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    head.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      back.current();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  return (
    <section aria-labelledby="point-page" className="game-panel game-me game-ui animate-enter grid-rows-[auto_minmax(0,1fr)_auto] max-lg:max-h-[min(72svh,36rem)]">
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={onBack} aria-label={t('Back')} className="press -ml-1.5 grid size-11 shrink-0 place-items-center rounded-full"><Icon name="chevronRight" className="size-5 rotate-180" /></button>
        <div className="min-w-0 flex-1">
          <h2 id="point-page" ref={head} tabIndex={-1} className="text-title3 text-balance outline-none">{title}</h2>
          {sub && <p className="text-footnote font-bold text-ink-secondary tabular-nums">{sub}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

const Terms = () => <a href="/game-points/" target="_blank" rel="noopener" className="link">{t('Purchase terms')}</a>;

export function BuyPoints({ name, cost, points, owed, shop, wins, rival, orders, onPlay, onPay, onOrders, onBack }: {
  /** 想要的那一件，和它要多少点 */
  name: string;
  cost: number;
  points: number;
  owed: number;
  shop: Shop;
  /** 再赢几局就够了，和谁打 */
  wins: number;
  rival: string;
  orders: boolean;
  onPlay: () => void;
  onPay: (points: number) => Promise<string>;
  onOrders: () => void;
  onBack: () => void;
}) {
  const need = cost - points + owed;
  const list = offers(need, shop);
  const [picked, setPicked] = useState(0);
  const [busy, setBusy] = useState(false);
  const choice = list[picked] ?? list[0];
  const opened = useRef(0);
  useEffect(() => {
    opened.current = performance.now();
    // 从付款页按“后退”回来：浏览器把这一页原样端回来，按钮别一直转
    const again = (e: PageTransitionEvent) => e.persisted && setBusy(false);
    window.addEventListener('pageshow', again);
    return () => window.removeEventListener('pageshow', again);
  }, []);
  async function pay() {
    // 打开这一页的那一下连点了两次，第二下正好落在这里：不算
    if (performance.now() - opened.current < 400) return;
    setBusy(true);
    const wrong = await onPay(choice.points);
    // 正在跳去付款页。跳到一半被停掉的，过一会儿还能再按
    if (!wrong) return void window.setTimeout(() => setBusy(false), 15_000);
    setBusy(false);
    toast(wrong, 'error');
  }
  return (
    <Page title={name} onBack={onBack} sub={owed > 0 ? t('{n} points to go, {owed} of them owed from a refund', { n: count(need), owed: count(owed) }) : t('{n} points to go. You have {have}.', { n: count(need), have: count(points) })}>
      <div className="-mx-1 grid min-h-0 content-start gap-2.5 overflow-y-auto overscroll-contain px-1 pb-1">
        <div aria-hidden="true" className="h-3 overflow-hidden rounded-full border-2 border-stroke bg-surface-muted"><i className="block h-full bg-butter" style={{ width: `${Math.max(2, (points / (cost + owed)) * 100)}%` }} /></div>
        <button type="button" onClick={onPlay} className="press flex min-h-16 items-center gap-3 rounded-2xl border-2 border-stroke bg-sky px-3.5 py-2 text-left text-on-accent">
          <Icon name="play" className="size-5 shrink-0" />
          <span className="min-w-0 flex-1">
            <b className="block text-headline">{t('Play to earn points')}</b>
            <span className="block text-footnote font-bold">{t('About {n} more win to level up|About {n} more wins to level up', { n: wins, name: rival })}</span>
          </span>
          <b className="text-title3">{t('Free')}</b>
        </button>
        <fieldset className="grid gap-2">
          <legend className="pb-1.5 text-footnote font-bold text-ink-secondary">{t('Or buy points now')}</legend>
          {list.map((x, i) => (
            <label key={x.points} className={`press flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border-2 px-3.5 py-1.5 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 ${i === picked ? 'border-stroke bg-lime text-on-accent shadow-low' : 'border-divider bg-surface'}`}>
              <input type="radio" name="points" checked={i === picked} onChange={() => setPicked(i)} className="sr-only" />
              <span className="min-w-0 flex-1">
                <b className="block text-subhead tabular-nums">{t('+{n} points', { n: count(x.points) })}</b>
                <span className={`block text-footnote ${i === picked ? 'font-bold' : 'text-ink-secondary'}`}>{x.left > 0 ? t('Balance: {n}', { n: count(x.left) }) : x.left < 0 ? t('{n} more points needed', { n: count(-x.left) }) : t('Balance: 0')}</span>
              </span>
              <b className="text-title3 font-black tabular-nums">{money(x.price, shop.currency)}</b>
            </label>
          ))}
        </fieldset>
      </div>
      <div className="grid gap-2 border-t-2 border-divider pt-3">
        <Button type="button" busy={busy} onClick={pay} className="button-lg w-full">{t('Continue · {price}', { price: money(choice.price, shop.currency) })}</Button>
        <p className="text-footnote text-ink-secondary">
          {t('Tax included. You confirm on the next page. Points you haven’t used can be refunded for 14 days.')} <Terms />{orders && <> · <button type="button" onClick={onOrders} className="link">{t('Purchases')}</button></>}
        </p>
      </div>
    </Page>
  );
}

/** 付完回来的那一条 */
export function Arrival({ arrival }: { arrival: Arrived }) {
  const paid = arrival.state === 'paid';
  return (
    <p role="status" className={`animate-sheet flex shrink-0 items-center gap-2.5 rounded-2xl border-2 border-stroke px-3.5 py-2.5 text-subhead font-bold text-on-accent ${paid ? 'bg-lime' : 'bg-sky'}`}>
      {paid ? <Icon name="check" className="size-5 shrink-0" /> : <span aria-hidden="true" className="size-4 shrink-0 animate-spin rounded-full border-[3px] border-current border-t-transparent" />}
      {paid ? t('{n} points added.', { n: count(arrival.points) })
        : arrival.state === 'processing' ? t('Your bank is still confirming the payment. The points will show up here.')
          : arrival.state === 'late' ? t('Payment received. The points will show up here soon, you can keep playing.') : t('Checking your payment')}
    </p>
  );
}

/** 购买记录：什么时候、多少钱、多少点；没花掉的能退 */
export function Purchases({ orders, onRefund, onBack }: { orders: Order[]; onRefund: PointShop['refund']; onBack: () => void }) {
  const [asking, setAsking] = useState('');
  const [busy, setBusy] = useState(false);
  async function refund(id: string) {
    setBusy(true);
    const wrong = await onRefund(id);
    setBusy(false);
    setAsking('');
    toast(wrong || t('Refunded. The money goes back the way you paid, usually in 5–10 business days.'), wrong ? 'error' : 'info');
  }
  return (
    <Page title={t('Purchases')} onBack={onBack}>
      <ul className="-mx-1 grid min-h-0 content-start gap-2 overflow-y-auto overscroll-contain px-1 pb-1">
        {orders.map((o) => {
          const price = money(o.amount, o.currency);
          return (
            <li key={o.id} className="grid gap-2.5 rounded-2xl border-2 border-divider px-3.5 py-2.5">
              <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1">
                  <b className="block text-subhead tabular-nums">{t('+{n} points', { n: count(o.points) })}</b>
                  <span className="block text-footnote text-ink-secondary tabular-nums">{day(o.paid_at)} · {price}</span>
                </span>
                {o.refunded ? <span className="chip bg-surface-muted">{t('Refunded')}</span>
                  : o.back > 0 && !o.returnable ? <span className="chip bg-surface-muted">{t('Partly refunded')}</span>
                    : o.returnable && asking !== o.id && <button type="button" onClick={() => setAsking(o.id)} className="link min-h-11 px-1 text-subhead">{t('Refund')}</button>}
              </div>
              {asking === o.id && (
                <div className="grid gap-2.5 border-t-2 border-divider pt-2.5">
                  <p className="text-subhead">{t('Refund {price}? The {n} points go back.', { price, n: count(o.points) })}</p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button type="button" autoFocus disabled={busy} onClick={() => setAsking('')} className="button button-quiet">{t('Keep the points')}</button>
                    <Button type="button" busy={busy} onClick={() => refund(o.id)} className="bg-peach! text-on-accent!">{t('Refund')}</Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="border-t-2 border-divider pt-3 text-footnote text-ink-secondary">{t('Points you haven’t used can be refunded for 14 days.')} <a href="/contact/" className="link">{t('Something wrong? Write to us')}</a> · <Terms /></p>
    </Page>
  );
}
