// 新手关的界面：一张卡片说现在做什么、旁边手势在动；最上面一条进度。教什么、什么时候往下走在 game/course.ts

import type { Move, Steer, Step } from '../game/course';
import { JUMP_FROM } from '../game/ratings';
import type { Stroke } from '../game/strokes';
import { lessons, strokeName, tips } from '../game/words';
import { Serve } from './GameHud';
import { t } from './i18n';
import { Icon } from './icons';

export interface Drill {
  step: Step;
  move: Move | null;
  at: number;
  total: number;
  got: number;
  need: number;
  /** 这一下打出来是什么球 */
  stroke: Stroke;
  /** 已经停住了 */
  held: boolean;
  /** 自己的人练到能跳杀了 */
  leaps: boolean;
  /** 选一种、学完了：画面停住了，可以出来了 */
  card: boolean;
}

const title = (move: Move, touch: boolean) => ({
  serve: '', up: t('Slide up'), down: t('Slide down'), tap: touch ? t('Tap') : t('Click'),
  left: t('Slide up and left'), right: t('Slide up and right'),
  spot: touch ? t('Pick a spot, then slide') : t('Hold A or D, then slide'),
  hold: touch ? t('Press and hold') : t('Press Space'),
  jump: touch ? t('Tap Take off, then slide down') : t('Hold the right button, then slide down'),
  stand: t('Slide up again'),
}[move]);

function why({ step, move, held, leaps }: Drill, touch: boolean): string {
  switch (step) {
    case 'deep':
    case 'soft':
    case 'attack':
      return t(lessons[step]);
    case 'side':
      return t('It goes the way you slide.');
    case 'spot':
      return touch ? t('Left thumb picks the spot. Right thumb hits.') : t('A left, D right, W deep, S short.');
    case 'hold':
      return move === 'hold' ? t('They move first. Then you hit.') : held ? t('They’re stuck. Hit it now.') : t('No time to hold this one. Send it back.');
    case 'block':
      return move === 'tap' ? t('Just meet it. It drops over the net.') : t('Send it high and let them smash.');
    case 'stand':
      return move === 'stand' ? t('Your shot is still in the air. Step in and take the net.') : move === 'tap' ? t('You’re already there. Drop it short.') : t('Send it back first.');
    case 'jump':
      return move === 'jump' ? (leaps ? t('You meet it higher, so it comes down steeper.') : t('Try it here. In a match you need Jump at {n}.', { n: JUMP_FROM }))
        : move === 'down' ? t(lessons.attack) : t('Too low to jump for. Send it back.');
    default:
      return '';
  }
}

/** 会动的手势：手指（或者鼠标）照着要做的动作走一遍，一直重复 */
export function Motion({ move, touch }: { move: Move; touch: boolean }) {
  const tint = move === 'down' || move === 'jump' ? 'bg-butter' : move === 'tap' ? 'bg-lime' : move === 'hold' ? 'bg-peach' : 'bg-sky';
  const pad = move === 'spot';
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" data-move={move} className={`game-motion size-16 shrink-0 rounded-2xl border-2 border-stroke text-on-accent ${tint}`} fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
      {pad && touch && <g strokeWidth="2.4"><rect x="7" y="17" width="23" height="30" rx="3" fill="var(--game-court, #1fa97b)" /><path d="M18.5 17v20M7 37h23" stroke="#fff" strokeWidth="1.6" /><circle data-part="spot" cx="12" cy="23" r="4.6" fill="var(--color-lime)" /></g>}
      {pad && !touch && <g data-part="key"><rect x="6" y="21" width="22" height="22" rx="6" fill="#fff" /><path d="m13 38 4-12 4 12M14.4 34h5.2" strokeWidth="2.8" /></g>}
      <g transform={pad ? 'translate(14 0)' : undefined}>
        {move === 'tap' || move === 'hold' ? <circle data-part="ring" cx="32" cy="32" r="17" /> : <path data-part="trail" d={move === 'down' || move === 'jump' ? 'M32 17v30M24.5 40l7.5 7.5 7.5-7.5' : move === 'left' ? 'M44 47 22 18M20.5 28 21 16.6l10.6 4' : move === 'right' ? 'M20 47 42 18M43.5 28 43 16.6l-10.6 4' : 'M32 47V17M24.5 24l7.5-7.5 7.5 7.5'} opacity="0.32" />}
        <g data-part="hand">
          {touch ? <circle cx="32" cy="32" r="8.5" fill="currentColor" stroke="none" /> : (
            <g strokeWidth="2.8">
              <rect x="23" y="19" width="18" height="26" rx="9" fill="#fff" />
              <path d={move === 'jump' ? 'M32 19v10h9v-1a9 9 0 0 0-9-9Z' : 'M32 19v10h-9v-1a9 9 0 0 1 9-9Z'} fill="currentColor" />
            </g>
          )}
        </g>
      </g>
    </svg>
  );
}

/** 现在做什么。做对一次点亮一个点；做成别的就晃一下，不说错 */
export function CourseCard({ drill, touch, nudge }: { drill: Drill; touch: boolean; nudge: number }) {
  const { step, move, stroke, got, need } = drill;
  if (!move) return null;
  if (move === 'serve') return <Serve device={touch ? 'touch' : 'mouse'} />;
  const plain = step === 'deep' || step === 'soft' || step === 'attack';
  return (
    <div key={`${step}${move}`} data-step={step} className="sticker animate-pop w-full max-w-md">
      <div key={nudge} data-nudge={nudge > 0 || undefined} className="game-lesson">
        {move === 'hold' && !touch ? <kbd aria-hidden="true" className="game-motion grid h-16 w-24 shrink-0 place-items-center rounded-2xl border-2 border-stroke bg-peach text-subhead font-black text-on-accent"><span data-part="key">{t('Space')}</span></kbd> : <Motion move={move} touch={touch} />}
        <div className="min-w-0 flex-1">
          <p className="text-title3">{title(move, touch)}{plain && <> · {t(strokeName[stroke])}</>}</p>
          <p className="text-subhead text-ink-secondary">{why(drill, touch)}</p>
        </div>
        {need > 1 && <span aria-hidden="true" className="grid gap-1.5">{Array.from({ length: need }, (_, i) => <i key={i} data-on={i < got || undefined} className="game-pip" />)}</span>}
      </div>
    </div>
  );
}

/** 学到第几样了 */
export function CourseBar({ drill }: { drill: Drill }) {
  const n = drill.total - 1;
  return (
    <div role="progressbar" aria-label={t('How to play')} aria-valuemin={0} aria-valuemax={n} aria-valuenow={Math.min(n, drill.at)} className="game-course">
      <b>{t('How to play')}</b>
      <span>{Array.from({ length: n }, (_, i) => <i key={i} data-on={i < drill.at || undefined} data-now={i === drill.at || undefined} />)}</span>
    </div>
  );
}

const WAYS = [['slide', 'Slide', 'Slide toward the side you want.'], ['pad', 'Small court', 'Your left thumb picks the spot.']] as const;

/** 两种都试过了：选一种 */
export function PickCard({ onPick }: { onPick: (steer: Steer) => void }) {
  return (
    <div role="dialog" aria-labelledby="steer" className="sticker animate-sheet pointer-events-auto grid w-full max-w-md gap-3 p-4">
      <h2 id="steer" className="text-title3">{t('Which way do you like to aim?')}</h2>
      <div className="grid grid-cols-2 gap-2.5">
        {WAYS.map(([id, name, line]) => (
          <button key={id} type="button" onClick={() => onPick(id)} className="press grid justify-items-center gap-1.5 rounded-2xl border-2 border-stroke bg-surface p-3 text-center">
            <Motion move={id === 'pad' ? 'spot' : 'left'} touch />
            <b>{t(name)}</b>
            <span className="text-footnote text-ink-secondary">{t(line)}</span>
          </button>
        ))}
      </div>
      <button type="button" onClick={() => onPick('both')} className="button button-quiet">{t('Keep both')}</button>
      <p className="text-center text-footnote text-ink-secondary">{t('You can change this in the menu.')}</p>
    </div>
  );
}

/** 都做过一遍了 */
export function EndCard({ name, onPlay, onAgain }: { name: string; onPlay: () => void; onAgain: () => void }) {
  return (
    <div role="dialog" aria-labelledby="learned" className="sticker animate-sheet pointer-events-auto grid w-full max-w-md gap-3 p-4">
      <h2 id="learned" className="text-title3">{t('That’s every shot.')}</h2>
      <p className="text-subhead text-ink-secondary">{t(tips[4][0])}</p>
      <button type="button" autoFocus onClick={onPlay} className="button button-lg"><Icon name="play" className="size-5" />{t('Play {name}', { name })}</button>
      <button type="button" onClick={onAgain} className="button button-quiet">{t('Go through it again')}</button>
    </div>
  );
}
