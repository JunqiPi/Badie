// 捏人（脸、头发、身体三页）：新玩家第一次点“开打”先到这里，已经随便配好一张；改几下，或者再随便来一张，就开打。
// 以后从更衣室进来改。改的是三维里那个人，马上看得到

import { useEffect, useRef, useState } from 'react';
import { BACK_NAMES, BACKS, BOTTOM_NAMES, BOTTOMS, cutOf, LEG_NAMES, LEGS, legsOf, SHOWN_BOTTOMS, SHOWN, shuffleWear, TOP_NAMES, TOPS, banded, BODY, BODY_GROUPS, BODY_MAX, type BodyPart, BUILDS, CHOICES, DYES, type Features, FRONT_NAMES, FRONTS, HAIRS, hairs, type Pick, shuffle, shuffleBody, shuffleHair, SKINS, tall, withBand, withBuild, withHair } from '../game/features';
import { POP } from '../game/style';
import { HudButton } from './GameHud';
import { t } from './i18n';
import { Icon } from './icons';

const SHAPES = [['eyes', 'Eyes'], ['brows', 'Eyebrows'], ['mouth', 'Mouth'], ['extra', 'Accessories']] as const;

const ALL_PAGES = [['face', 'Face', 'face'], ['hair', 'Hair', 'hair'], ['wear', 'Outfit', 'player'], ['body', 'Body', 'player']] as const;
const PAGES = ALL_PAGES.filter(([id]) => POP || id !== 'wear');

type View = (typeof BODY_GROUPS)[number][1] | 'hair' | 'back';
export function FaceEditor({ face, onChange, onView, onDone, done, onClose }: {
  face: Features;
  onChange: (f: Features) => void;
  /** 在调哪儿，镜头就看哪儿 */
  onView: (part: View) => void;
  onDone: () => void;
  /** 大按钮上写什么：新玩家是“和谁打”，从更衣室来的是“完成” */
  done: string;
  onClose: () => void;
}) {
  const [page, setPage] = useState<(typeof ALL_PAGES)[number][0]>('face');
  // 在哪一页就只换哪一页的，别的页挑好的不动
  const random = {
    face: () => { const f = shuffle(); return { ...face, skin: f.skin, eyes: f.eyes, brows: f.brows, mouth: f.mouth, extra: f.extra }; },
    hair: () => shuffleHair(face),
    wear: () => shuffleWear(face),
    body: () => shuffleBody(face),
  };
  const turn = (k: Pick, by: number) => onChange({ ...face, [k]: (face[k] + by + CHOICES[k]) % CHOICES[k] });
  return (
    <>
      <header className="game-top pointer-events-none flex items-center justify-between gap-2">
        <HudButton icon="x" label={t('Close')} onClick={onClose} />
      </header>
      <section aria-labelledby="face" className="game-panel game-me game-ui grid-rows-[auto_auto_minmax(0,1fr)] lg:my-auto max-lg:max-h-[min(56svh,25rem)]">
        <div className="flex items-center gap-3">
          <h2 id="face" className="min-w-0 flex-1 text-title3">{t('Create player')}</h2>
          <button type="button" onClick={() => onChange(random[page]())} className="button button-quiet min-h-10! px-3.5!"><Icon name="dice" className="size-5" />{t('Randomize')}</button>
        </div>
        <div role="tablist" aria-label={t('Create player')} className={`grid gap-0.5 rounded-full border-2 border-stroke bg-surface-muted p-1 ${POP ? 'grid-cols-4' : 'grid-cols-3'}`}>
          {PAGES.map(([id, name, view]) => (
            <button key={id} type="button" role="tab" aria-selected={page === id} onClick={() => { setPage(id); onView(view); }}
                    className={`press min-h-9 truncate rounded-full px-1.5 text-footnote font-bold ${page === id ? 'bg-ink text-surface' : 'text-ink-secondary'}`}>{t(name)}</button>
          ))}
        </div>
        {page === 'body' ? <BodyPage face={face} onChange={onChange} onView={onView} /> : page === 'hair' ? <HairPage face={face} onChange={onChange} onView={onView} /> : page === 'wear' ? <WearPage face={face} onChange={onChange} onView={onView} /> : (
        <div className="-mx-1 grid min-h-0 content-start gap-3 overflow-y-auto overscroll-contain px-1 pb-1 lg:gap-4">
          <Swatches name={t('Skin')} list={SKINS} value={face.skin} onChange={(skin) => onChange({ ...face, skin })} />
          <ul className="grid gap-2">
            {SHAPES.map(([k, name]) => (
              <li key={k} className="grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center rounded-2xl border-2 border-stroke bg-surface">
                <button type="button" onClick={() => turn(k, -1)} aria-label={t('Previous {name}', { name: t(name) })} className="press grid h-11 place-items-center rounded-l-[0.9rem] bg-surface-muted"><Icon name="chevronLeft" className="size-5" /></button>
                <span className="grid justify-items-center gap-1">
                  <b className="max-w-full truncate px-1 text-subhead">{t(name)}</b>
                  <span aria-hidden="true" className="flex gap-1">{Array.from({ length: CHOICES[k] }, (_, i) => <i key={i} className={`h-1.5 rounded-full ${i === face[k] ? 'w-4 bg-ink' : 'w-1.5 bg-divider'}`} />)}</span>
                </span>
                <button type="button" onClick={() => turn(k, 1)} aria-label={t('Next {name}', { name: t(name) })} className="press grid h-11 place-items-center rounded-r-[0.9rem] bg-lime text-on-accent"><Icon name="chevronRight" className="size-5" /></button>
              </li>
            ))}
          </ul>
          {POP && <Switch name={t('Long lashes')} on={face.lash === 1} onChange={(on) => onChange({ ...face, lash: on ? 1 : 0 })} />}
        </div>
        )}
      </section>
      <div className="game-bar relative max-lg:mt-2 max-lg:grid">
        <button type="button" autoFocus onClick={onDone} className="button button-lg lg:min-w-80">{done}</button>
      </div>
    </>
  );
}

/** 一排颜色 */
function Swatches({ name, list, value, onChange }: { name: string; list: readonly string[]; value: number; onChange: (i: number) => void }) {
  return (
    <div role="radiogroup" aria-label={name} className="grid gap-1.5">
      <span aria-hidden="true" className="text-footnote font-bold text-ink-secondary max-lg:sr-only">{name}</span>
      <div className="flex justify-between gap-1">
        {list.map((c, i) => (
          <button key={c} type="button" role="radio" aria-checked={value === i} aria-label={`${name} ${i + 1}`} onClick={() => onChange(i)}
                  className={`press grid h-10 min-w-0 flex-1 place-items-center rounded-full ${value === i ? 'bg-ink' : ''}`}>
            <i className="size-7 rounded-full border-2 border-stroke lg:size-8" style={{ background: c }} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** 头发这一页：刘海、后发随便搭，再挑颜色、染几束或者染发梢、戴不戴发带 */
function HairPage({ face, onChange, onView }: { face: Features; onChange: (f: Features) => void; onView: (part: View) => void }) {
  const [front, back] = hairs(face);
  const count = DYES.length;
  // 0 不染；1… 挑几束；再往后染发梢，颜色一样排
  const [tips, setTips] = useState(face.streak > count);
  const dye = face.streak ? (face.streak - 1) % count : -1;
  const paint = (i: number, ends = tips) => onChange({ ...face, streak: i < 0 ? 0 : 1 + i + (ends ? count : 0) });
  return (
    <div className="-mx-1 grid min-h-0 content-start gap-3 overflow-y-auto overscroll-contain px-1 pb-1 lg:gap-4">
      <Styles name={t('Bangs')} sheet="fronts" names={FRONTS.slice(0, SHOWN.front).map((k) => t(FRONT_NAMES[k]))} value={front} onChange={(i) => { onChange(withHair(face, 'front', i)); onView('hair'); }} />
      <Styles name={t('Back hair')} sheet="backs" names={BACKS.slice(0, SHOWN.back).map((k) => t(BACK_NAMES[k]))} value={back} onChange={(i) => { onChange(withHair(face, 'back', i)); onView('back'); }} />
      <Swatches name={t('Hair color')} list={HAIRS.slice(0, SHOWN.hair)} value={face.hair} onChange={(hair) => onChange({ ...face, hair })} />
      <div className="grid gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span id="dye" className="text-footnote font-bold text-ink-secondary">{t('Dye')}</span>
          <div role="group" aria-labelledby="dye" className="flex gap-1">
            {[[false, t('Hair highlights')], [true, t('Hair tips')]].map(([ends, name]) => (
              <button key={String(ends)} type="button" aria-pressed={tips === ends} onClick={() => { setTips(ends as boolean); if (face.streak) paint(dye, ends as boolean); }}
                      className={`press min-h-10 rounded-full border-2 px-3.5 text-footnote font-bold ${tips === ends ? 'border-stroke bg-ink text-surface' : 'border-divider text-ink-secondary'}`}>{name}</button>
            ))}
          </div>
        </div>
        <div role="radiogroup" aria-labelledby="dye" className="grid grid-cols-6 gap-y-1">
          <button type="button" role="radio" aria-checked={dye < 0} aria-label={t('No dye')} onClick={() => paint(-1)} className={`press grid h-10 place-items-center rounded-full ${dye < 0 ? 'bg-ink' : ''}`}>
            <i className="grid size-7 place-items-center rounded-full border-2 border-stroke bg-surface lg:size-8"><Icon name="x" className="size-4" /></i>
          </button>
          {DYES.map((c, i) => (
            <button key={c} type="button" role="radio" aria-checked={dye === i} aria-label={`${t('Dye')} ${i + 1}`} onClick={() => paint(i)} className={`press grid h-10 place-items-center rounded-full ${dye === i ? 'bg-ink' : ''}`}>
              <i className="size-7 rounded-full border-2 border-stroke lg:size-8" style={{ background: c }} />
            </button>
          ))}
        </div>
      </div>
      {!POP && <Switch name={t('Headband')} on={banded(face)} onChange={(on) => { onChange(withBand(face, on)); onView('hair'); }} />}
    </div>
  );
}

/** 开关：一行字，右边一个拨钮 */
function Switch({ name, on, onChange }: { name: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center justify-between gap-3 text-subhead font-bold">
      {name}
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)}
             className="relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-stroke bg-surface-muted transition-colors duration-[var(--dur-1)] before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:border-2 before:border-stroke before:bg-white before:transition-transform before:duration-[var(--dur-2)] checked:bg-lime checked:before:translate-x-5" />
    </label>
  );
}

/** 衣服这一页：上衣一件、下装一件、腿上一件，随便搭 */
function WearPage({ face, onChange, onView }: { face: Features; onChange: (f: Features) => void; onView: (part: View) => void }) {
  const worn = legsOf({ bottom: BOTTOMS[face.bottom], legs: LEGS[face.legs - 1] });
  return (
    <div className="-mx-1 grid min-h-0 content-start gap-3 overflow-y-auto overscroll-contain px-1 pb-1 lg:gap-4">
      <Styles name={t('Tops')} sheet="tops" names={TOPS.map((k) => t(TOP_NAMES[k]))} value={face.top} onChange={(top) => { onChange({ ...face, top }); onView('shirt'); }} />
      <Styles name={t('Bottoms')} sheet="bottoms" names={BOTTOMS.map((k) => t(BOTTOM_NAMES[k]))} value={face.bottom} onChange={(bottom) => { onChange({ ...face, bottom }); onView('legs'); }} />
      {worn && <Styles name={t('Legs')} sheet="legs" names={LEGS.map((k) => t(LEG_NAMES[k]))} value={LEGS.indexOf(worn as (typeof LEGS)[number])} onChange={(i) => { onChange({ ...face, legs: i + 1 }); onView('legs'); }} />}
    </div>
  );
}

/** 一格一款的小图（scripts/game/styles.mjs 拍的，一条横着排）。手机上横着滑，电脑上铺开 */
function Styles({ name, sheet, names, value, onChange }: { name: string; sheet: 'fronts' | 'backs' | 'tops' | 'bottoms' | 'legs'; names: string[]; value: number; onChange: (i: number) => void }) {
  const picked = useRef<HTMLButtonElement>(null);
  const selected = sheet === 'bottoms' && !SHOWN_BOTTOMS.includes(value) ? BOTTOMS.indexOf(cutOf(BOTTOMS[value]) as (typeof BOTTOMS)[number]) : value;
  // 打开这一页时，选中的那格要看得见
  useEffect(() => { picked.current?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, []);
  return (
    <div role="radiogroup" aria-label={name} className="grid min-w-0 gap-1.5">
      <span aria-hidden="true" className="text-footnote font-bold text-ink-secondary">{name}</span>
      <div className="-mx-1 flex snap-x gap-1.5 overflow-x-auto overscroll-x-contain px-1 pb-1 lg:grid lg:max-h-41 lg:auto-rows-max lg:grid-cols-5 lg:overflow-y-auto lg:pt-0.5">
        {names.map((label, i) => sheet === 'bottoms' && !SHOWN_BOTTOMS.includes(i) ? null : (
          <button key={label} ref={i === selected ? picked : undefined} type="button" role="radio" aria-checked={i === selected} aria-label={label} title={label} onClick={() => onChange(i)}
                  className={`press aspect-square w-17 shrink-0 snap-start overflow-hidden rounded-xl border-2 lg:w-auto ${i === selected ? 'border-stroke bg-lime shadow-low' : 'border-divider bg-surface-muted'}`}>
            <i className="block size-full bg-no-repeat" style={{ backgroundImage: `url(/game/${POP ? 'pop/icons' : 'hair'}/${sheet}.webp)`, backgroundSize: `${names.length * 100}% 100%`, backgroundPositionX: `${(i / (names.length - 1)) * 100}%` }} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** 身体这一页：先挑一个现成的体型，想细调再打开滑杆 */
function BodyPage({ face, onChange, onView }: { face: Features; onChange: (f: Features) => void; onView: (part: View) => void }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState(0);
  const [, view, sliders] = BODY_GROUPS[group];
  const now = face.body.join();
  const set = (k: BodyPart, v: number) => onChange({ ...face, body: face.body.map((x, i) => (BODY[i] === k ? v : x)) });
  return (
    <div className="-mx-1 grid min-h-0 content-start gap-3 overflow-y-auto overscroll-contain px-1 pt-1 pb-1">
      <div role="group" aria-label={t('Body type')} className={`grid grid-cols-3 gap-1.5 ${open ? 'max-lg:hidden' : ''}`}>
        {BUILDS.map(([name, build]) => {
          const next = withBuild(face, build);
          const on = next.body.join() === now;
          return (
            <button key={name} type="button" aria-pressed={on} onClick={() => { onChange(next); if (!open) onView('player'); }}
                    className={`press min-h-11 truncate rounded-xl border-2 px-1 text-subhead font-bold ${on ? 'border-stroke bg-lime text-on-accent shadow-low' : 'border-divider bg-surface'}`}>{t(name)}</button>
          );
        })}
      </div>
      <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); onView(open ? 'player' : view); }} className="link inline-flex min-h-9 items-center gap-1 justify-self-start text-footnote">
        {t('Fine-tune')}<Icon name="chevronDown" className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <>
          <div role="tablist" aria-label={t('Fine-tune')} className="grid grid-cols-[repeat(4,auto)] gap-0.5 rounded-full border-2 border-stroke bg-surface-muted p-1">
            {BODY_GROUPS.map(([name, part], i) => (
              <button key={name} type="button" role="tab" aria-selected={i === group} onClick={() => { setGroup(i); onView(part); }}
                      className={`press min-h-8 truncate rounded-full px-1.5 text-footnote font-bold ${i === group ? 'bg-ink text-surface' : 'text-ink-secondary'}`}>{t(name)}</button>
            ))}
          </div>
          <ul className="grid gap-1">
            {sliders.map(([k, name]) => <Slider key={k} name={t(name)} value={face.body[BODY.indexOf(k)]} tall={k === 'height'} onChange={(v) => set(k, v)} />)}
          </ul>
        </>
      )}
    </div>
  );
}

/** 一根滑杆，中间是标准身材；连点两下回到中间 */
function Slider({ name, value, tall: isHeight, onChange }: { name: string; value: number; tall: boolean; onChange: (v: number) => void }) {
  const last = useRef(0);
  const cm = t('{n} cm', { n: Math.round(tall(value) * 100) });
  return (
    <li>
      <label className="grid min-h-10 grid-cols-[6.5rem_minmax(0,1fr)_3.25rem] items-center gap-2">
        <span className="truncate text-footnote font-bold">{name}</span>
        <span className="relative grid items-center">
          <i aria-hidden="true" className="absolute left-1/2 h-5 w-0.5 -translate-x-1/2 rounded-full bg-stroke" />
          <input
            type="range" min={0} max={BODY_MAX} step={1} value={value} aria-valuetext={isHeight ? cm : undefined}
            onChange={(e) => onChange(Number(e.target.value))}
            onPointerUp={(e) => {
              const twice = e.timeStamp - last.current < 350;
              last.current = twice ? 0 : e.timeStamp;
              if (twice) onChange(BODY_MAX / 2);
            }}
            className="game-range"
          />
        </span>
        <span aria-hidden="true" className="text-right text-footnote tabular-nums text-ink-secondary">{isHeight ? cm : value === BODY_MAX / 2 ? '' : `${value > BODY_MAX / 2 ? '+' : '−'}${Math.abs(value - BODY_MAX / 2)}`}</span>
      </label>
    </li>
  );
}
