// 捏脸：新玩家第一次点“开打”先到这里，已经随便配好一张；改几下，或者再随便来一张，就开打。
// 以后从更衣室进来改。改的是三维里那个人，马上看得到

import { CHOICES, type Features, HAIRS, shuffle, SKINS } from '../game/features';
import { HudButton } from './GameHud';
import { t } from './i18n';
import { Icon } from './icons';

const COLORS = [['skin', 'Skin', SKINS], ['hair', 'Hair colour', HAIRS]] as const;
const SHAPES = [['cut', 'Hair'], ['eyes', 'Eyes'], ['brows', 'Eyebrows'], ['mouth', 'Mouth'], ['extra', 'Extras']] as const;

export function FaceEditor({ face, onChange, onDone, done, onClose }: {
  face: Features;
  onChange: (f: Features) => void;
  onDone: () => void;
  /** 大按钮上写什么：新玩家是“和谁打”，从更衣室来的是“完成” */
  done: string;
  onClose: () => void;
}) {
  const turn = (k: keyof Features, by: number) => onChange({ ...face, [k]: (face[k] + by + CHOICES[k]) % CHOICES[k] });
  return (
    <>
      <header className="game-top pointer-events-none flex items-center justify-between gap-2">
        <HudButton icon="x" label={t('Close')} onClick={onClose} />
      </header>
      <section aria-labelledby="face" className="game-panel game-me game-ui grid-rows-[auto_minmax(0,1fr)] lg:my-auto max-lg:max-h-[min(56svh,25rem)]">
        <div className="flex items-center gap-3">
          <h2 id="face" className="min-w-0 flex-1 text-title3">{t('Make your player')}</h2>
          <button type="button" onClick={() => onChange(shuffle())} className="button button-quiet min-h-10! px-3.5!"><Icon name="dice" className="size-5" />{t('Random')}</button>
        </div>
        <div className="-mx-1 grid min-h-0 content-start gap-3 overflow-y-auto overscroll-contain px-1 pb-1 lg:gap-4">
          {COLORS.map(([k, name, list]) => (
            <div key={k} role="radiogroup" aria-label={t(name)} className="grid gap-1.5">
              <span aria-hidden="true" className="text-footnote font-bold text-ink-secondary max-lg:sr-only">{t(name)}</span>
              <div className="flex justify-between gap-1">
                {list.map((c, i) => (
                  <button key={c} type="button" role="radio" aria-checked={face[k] === i} aria-label={`${t(name)} ${i + 1}`} onClick={() => onChange({ ...face, [k]: i })}
                          className={`press grid h-10 min-w-0 flex-1 place-items-center rounded-full ${face[k] === i ? 'bg-ink' : ''}`}>
                    <i className="size-7 rounded-full border-2 border-stroke lg:size-8" style={{ background: c }} />
                  </button>
                ))}
              </div>
            </div>
          ))}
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
        </div>
      </section>
      <div className="game-bar relative max-lg:mt-2 max-lg:grid">
        <button type="button" autoFocus onClick={onDone} className="button button-lg lg:min-w-80">{done}</button>
      </div>
    </>
  );
}
