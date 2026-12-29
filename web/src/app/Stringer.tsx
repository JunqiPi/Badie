// 穿线：先挑线和磅数（拍面上的甜区跟着变大变小，下面写着打准和打偏各多快），再上机器自己拉。
// 按住就一根接一根拉，点一下拉一根；不想拉可以跳过。穿完了能在拍面上划，听听这副线

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Sound } from '../game/audio';
import type { Outfit } from '../game/kit';
import { ratingsOf, humanSkill } from '../game/roster';
import { bedOf, cordOf, MAINS, MISHIT, pitchOf, pounds, PULLS, smashAt, steady, STRINGS, sweetSpot, TENSION } from '../game/strings';
import type { Stage } from '../game/scene/stage';
import type { GameSave } from './gameSave';
import { t } from './i18n';
import { Icon } from './icons';
import { count } from './buying';
import { Points } from './PointShop';
import { signInFirst } from './Shell';
import { Button, toast } from './ui';

export function Stringer({ outfit, first, save, points, signedIn, stage, sound, fit, onBuy, onWear, onClose }: {
  outfit: Outfit;
  /** 付完款、登录完回来，接着看哪一种 */
  first?: string;
  save: GameSave | null;
  points: number;
  signedIn: boolean;
  stage: () => Stage | null;
  sound: () => Sound | null;
  /** 镜头给选单、卡片让地方；空 = 收走了 */
  fit: (step: 'pick' | 'pull' | 'done' | null) => void;
  onBuy: (id: string) => Promise<string>;
  onWear: (o: Outfit) => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<'pick' | 'pull' | 'done'>('pick');
  const [string, setString] = useState(() => cordOf(first ?? outfit.string).id);
  const [tension, setTension] = useState(() => pounds(outfit.tension));
  const [pulled, setPulled] = useState(0);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const cord = cordOf(string);
  const next = { ...outfit, string, tension };
  const mine = cord.price === 0 || Boolean(save?.owned.includes(`string:${string}`));
  const need = mine ? 0 : cord.price - points + (save?.owed ?? 0);
  const pitch = pitchOf(next);

  const bench = useCallback(() => stage()?.bench ?? null, [stage]);
  // 换线、换磅数：机器上那支马上变样
  useEffect(() => {
    stage()?.stringing({ ...outfit, string, tension });
  }, [stage, outfit, string, tension]);
  useEffect(() => {
    bench()?.full();
    return () => stage()?.stringing(null);
  }, [bench, stage]);

  useEffect(() => {
    const set = () => fit(step);
    set();
    window.addEventListener('resize', set);
    return () => window.removeEventListener('resize', set);
  }, [fit, step]);
  useEffect(() => () => fit(null), [fit]);

  async function start() {
    if (!mine) {
      setBusy(true);
      const wrong = await onBuy(string);
      setBusy(false);
      if (wrong) return toast(wrong, 'error');
    }
    const b = bench();
    if (!b) return finish();
    sound()?.unlock();
    b.onPull = ({ n, long }) => {
      setPulled(n + 1);
      sound()?.zip(pitch * (n < MAINS ? 1 : 1.12), long);
      navigator.vibrate?.(6);
    };
    b.onTurn = () => sound()?.whoosh();
    b.onDone = finish;
    setPulled(0);
    setStep('pull');
    b.begin();
  }
  function finish() {
    setPulled(PULLS);
    setStep('done');
    onWear(next);
    // 从左到右扫一下，听听穿得怎么样
    for (let i = 0; i < 11; i++) window.setTimeout(() => play(i * 2), 260 + i * 42);
  }
  const last = useRef(-1);
  function play(i: number) {
    const b = bench();
    if (!b?.group.visible) return;
    sound()?.pluck(pitch, b.pluck(i));
  }
  function strum(e: React.PointerEvent) {
    const s = stage();
    const b = bench();
    if (!s || !b) return;
    const box = s.renderer.domElement.getBoundingClientRect();
    const i = b.touch(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2, s.camera);
    if (i === last.current) return;
    // 划得快，中间跳过的那几根也响一下
    if (i >= 0 && last.current >= 0 && Math.abs(i - last.current) < 5) for (let k = last.current; k !== i; ) play((k += Math.sign(i - last.current)));
    else if (i >= 0) play(i);
    last.current = i;
  }
  const hold = useCallback((on: boolean) => {
    if (on) setTouched(true);
    bench()?.hold(on);
  }, [bench]);
  // 键盘：空格或回车按住
  useEffect(() => {
    if (step !== 'pull') return;
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      if ((e.target as HTMLElement).closest?.('button')) return;
      e.preventDefault();
      if (!e.repeat) hold(e.type === 'keydown');
    };
    const off = () => hold(false);
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', off);
    };
  }, [step, hold]);

  const name = `${t(cord.name)} · ${t('{n} lb', { n: tension })}`;
  if (step !== 'pick') {
    const crossing = pulled >= MAINS;
    return (
      <div className="game-bench" data-step={step}
           onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); if (step === 'pull') hold(true); else { last.current = -1; strum(e); } }}
           onPointerMove={(e) => step === 'done' && (e.buttons || e.pointerType === 'mouse') && strum(e)}
           onPointerUp={() => step === 'pull' && hold(false)} onPointerCancel={() => step === 'pull' && hold(false)} onContextMenu={(e) => e.preventDefault()}>
        <div className="game-bench-card" onPointerDown={(e) => e.stopPropagation()}>
          {step === 'pull' ? (
            <>
              <div className="flex items-center gap-3">
                <p className="min-w-0 flex-1 text-headline" role="status">{touched ? (crossing ? t('Crosses') : t('Mains')) : t('Hold the screen to pull the strings')}</p>
                <button type="button" onClick={() => bench()?.finish()} className="button button-quiet min-h-10! px-4!">{t('Skip')}</button>
              </div>
              <div role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={PULLS} aria-valuenow={pulled} className="flex gap-0.5">
                {Array.from({ length: PULLS }, (_, i) => <i key={i} data-on={i < pulled || undefined} className={i === MAINS ? 'ml-1.5' : ''} />)}
              </div>
            </>
          ) : (
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-headline" role="status">{name}</p>
                <p className="text-footnote text-ink-secondary">{t('Run a finger across the strings.')}</p>
              </div>
              <button type="button" autoFocus onClick={onClose} className="button px-6!">{t('Done')}</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const skill = (o: Outfit) => humanSkill(ratingsOf(o, save?.trained ?? {}), o);
  const [now, was] = [skill(next), skill(outfit)];
  const speed = (clean: number) => [smashAt(now, clean), smashAt(was, clean)] as const;
  const calm = (o: Outfit) => { const b = bedOf(o); return b ? 1 / steady(b) : 1; };
  const pace = (o: Outfit) => cordOf(o.string).pace;
  const rows: [string, readonly [number, number], (n: number) => string, (n: number) => number][] = [
    [t('Clean smash'), speed(1), (n) => t('{n} km/h', { n }), (n) => (n - 160) / 380],
    [t('Mishit smash'), speed(MISHIT), (n) => t('{n} km/h', { n }), (n) => (n - 160) / 380],
    [t('Placement'), [calm(next), calm(outfit)], (n) => `${Math.round(n * 100)}`, (n) => (n - 0.6) / 0.9],
    [t('Other shots'), [pace(next), pace(outfit)], (n) => `${Math.round(n * 100)}`, (n) => (n - 0.9) / 0.2],
  ];
  return (
    <>
      <header className="game-top pointer-events-none flex items-center justify-between gap-2">
        <button type="button" onClick={onClose} aria-label={t('Back')} title={t('Back')} className="button button-quiet pointer-events-auto size-11 min-h-0! rounded-full! p-0!"><Icon name="chevronLeft" className="size-5" /></button>
        <Points n={points} />
      </header>
      <section aria-labelledby="strings" className="game-panel game-me game-strings game-ui">
        <h2 id="strings" className="text-title3 max-lg:sr-only">{t('Strings')}</h2>
        <div className="-mx-1 grid min-h-0 content-start gap-3 overflow-y-auto overscroll-contain px-1 pb-1 lg:gap-4">
          <div role="radiogroup" aria-labelledby="strings" className="grid grid-cols-5 gap-1.5">
            {STRINGS.map((x) => {
              const on = x.id === string;
              const have = x.price === 0 || save?.owned.includes(`string:${x.id}`);
              return (
                <button key={x.id} type="button" role="radio" aria-checked={on} onClick={() => { setString(x.id); sound()?.pluck(pitchOf({ string: x.id, tension }), 1); }}
                        className={`press grid min-w-0 justify-items-center gap-0.5 rounded-2xl border-2 px-0.5 py-1.5 text-center ${on ? 'border-stroke bg-lime text-on-accent shadow-low' : 'border-divider bg-surface'}`}>
                  <Reel color={x.color} gauge={x.gauge} />
                  <span className="w-full truncate text-footnote font-bold">{t(x.name)}</span>
                  <span className={`flex h-4 items-center gap-1 text-[0.6875rem] font-bold tabular-nums ${on ? '' : 'text-ink-secondary'}`}>
                    {outfit.string === x.id ? <Icon name="check" className="size-3.5" /> : have ? null : <><Icon name="lock" className="size-3" />{count(x.price)}</>}
                  </span>
                </button>
              );
            })}
          </div>
          <p data-line className="text-footnote text-ink-secondary">{t(cord.line)}</p>
          <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 lg:grid-cols-[5.5rem_minmax(0,1fr)]">
            <Face size={sweetSpot(bedOf(next))} was={sweetSpot(bedOf(outfit))} color={cord.color} />
            <div className="grid min-w-0">
              <label htmlFor="tension" className="flex items-baseline justify-between gap-2 text-footnote font-bold text-ink-secondary">{t('Tension')}<b className="text-title3 font-black tabular-nums text-ink">{t('{n} lb', { n: tension })}</b></label>
              <input id="tension" type="range" min={TENSION.min} max={TENSION.max} step={1} value={tension} aria-valuetext={t('{n} lb', { n: tension })} className="game-range"
                     onChange={(e) => { const lb = pounds(e.target.value); if (lb !== tension) sound()?.pluck(pitchOf({ string, tension: lb }), 1, 0.7); setTension(lb); }} />
              <p className="flex justify-between gap-3 text-[0.6875rem] font-bold text-ink-secondary"><span>{t('Forgives a mishit')}</span><span className="text-right">{t('Rewards a clean hit')}</span></p>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-footnote font-bold lg:grid-cols-1 lg:gap-y-1.5">
            {rows.map(([label, [a, b], text, part]) => {
              const w = (n: number) => `${Math.max(4, Math.min(100, part(n) * 100))}%`;
              return (
                <div key={label} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1 lg:grid-cols-[7rem_minmax(0,1fr)_5.25rem] lg:gap-2">
                  <dt className="truncate text-ink-secondary">{label}</dt>
                  <dd aria-hidden="true" className="relative h-2.5 overflow-hidden rounded-full border-2 border-stroke bg-surface-muted max-lg:order-last max-lg:col-span-2">
                    {a !== b && <i className={`absolute inset-y-0 left-0 ${a > b ? 'bg-mint' : 'bg-pink'}`} style={{ width: w(Math.max(a, b)) }} />}
                    <i className="absolute inset-y-0 left-0 bg-ink" style={{ width: w(Math.min(a, b)) }} />
                  </dd>
                  <dd className="text-right whitespace-nowrap tabular-nums">{text(a)}</dd>
                </div>
              );
            })}
          </dl>
        </div>
      </section>
      <div className="game-bar relative max-lg:mt-2 max-lg:grid">
        {!mine && !signedIn ? <a href={signInFirst('/arena/?locker')} className="button button-lg lg:min-w-80">{t('Sign in to buy players and gear')}</a>
          : need > 0 ? <Button type="button" disabled className="button-lg lg:min-w-80">{t('{n} more points to go', { n: count(need) })}</Button>
            : <Button type="button" autoFocus busy={busy} onClick={start} className="button-lg lg:min-w-80">{mine ? t('String it') : t('Buy for {n} points', { n: count(cord.price) })}</Button>}
      </div>
    </>
  );
}

/** 一卷线：线越细，卷得越密 */
export function Reel({ color, gauge, className = 'size-9' }: { color: string; gauge: number; className?: string }) {
  const n = gauge < 0.65 ? 6 : gauge < 0.69 ? 5 : gauge < 0.71 ? 4 : 3;
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={className} fill="none" stroke="#17140f" strokeWidth="2.4" strokeLinejoin="round">
      <path d="M12 10h24v28H12z" fill={color} />
      {Array.from({ length: n }, (_, i) => <path key={i} d={`M12 ${10 + ((i + 1) * 28) / (n + 1)}l24-2.4`} strokeWidth="1.3" />)}
      <rect x="8" y="5" width="32" height="6.5" rx="3.2" fill="#fff" /><rect x="8" y="36.5" width="32" height="6.5" rx="3.2" fill="#fff" />
      <path d="M36 31c5 .5 7-2 6.5-6" strokeLinecap="round" />
    </svg>
  );
}

/** 拍面和甜区。虚线是现在穿着的那副 */
function Face({ size, was, color }: { size: number; was: number; color: string }) {
  const r = (k: number) => Math.sqrt(k);
  return (
    <svg viewBox="0 0 72 92" aria-hidden="true" className="h-auto w-full">
      <ellipse cx="36" cy="44" rx="31" ry="39" fill="#1f9d76" stroke="#17140f" strokeWidth="6.5" />
      <g stroke={color} strokeWidth="1.1" opacity=".9">
        {Array.from({ length: 9 }, (_, i) => { const x = 36 + (i - 4) * 6.4; const h = 36 * Math.sqrt(1 - ((x - 36) / 29) ** 2); return <path key={i} d={`M${x} ${44 - h}V${44 + h}`} />; })}
        {Array.from({ length: 11 }, (_, i) => { const y = 44 + (i - 5) * 6.4; const w = 28.5 * Math.sqrt(1 - ((y - 44) / 37) ** 2); return <path key={i} d={`M${36 - w} ${y}H${36 + w}`} />; })}
      </g>
      <ellipse cx="36" cy="42" rx={13.5 * r(size)} ry={17 * r(size)} fill="#d4f33f" fillOpacity=".78" stroke="#17140f" strokeWidth="2.4" className="transition-[rx,ry] duration-200" />
      {Math.abs(size - was) > 0.02 && <ellipse cx="36" cy="42" rx={13.5 * r(was)} ry={17 * r(was)} fill="none" stroke="#17140f" strokeWidth="1.6" strokeDasharray="3.5 3" />}
      <ellipse cx="36" cy="44" rx="31" ry="39" fill="none" stroke="#fff" strokeWidth="2.2" />
    </svg>
  );
}
