// 联机时说一句：只能挑现成的几句，不能打字，所以不用管骂人。对方说的话冒在他头顶上，不想看可以关

import { useState } from 'react';
import { HudButton } from './GameHud';
import { t } from './i18n';
import { Icon } from './icons';

/** 顺序不能改：传过去的是第几句 */
export const LINES = ['Nice shot', 'Good game', 'Wow', 'That was close', 'My bad', 'One more?'];

export function Chatter({ name, deaf, onSay, onDeaf }: { name: string; deaf: boolean; onSay: (n: number) => void; onDeaf: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <HudButton icon="chat" label={t('Say something')} onClick={() => setOpen(!open)} />
      {open && (
        <div role="menu" className="sticker animate-pop pointer-events-auto absolute top-full right-0 z-10 mt-2 grid w-44 gap-1 p-2">
          {LINES.map((line, n) => (
            <button key={line} type="button" role="menuitem" onClick={() => { onSay(n); setOpen(false); }} className="press min-h-10 rounded-xl px-3 text-left text-subhead font-bold hover:bg-surface-muted">{t(line)}</button>
          ))}
          <button type="button" role="menuitemcheckbox" aria-checked={deaf} onClick={() => { onDeaf(); setOpen(false); }} className="press flex min-h-10 items-center gap-2 rounded-xl border-t-2 border-divider px-3 text-left text-footnote font-bold text-ink-secondary">
            <Icon name={deaf ? 'bell' : 'bellSlash'} className="size-4 shrink-0" /><span className="truncate">{deaf ? t('Hear {name} again', { name }) : t('Mute {name}', { name })}</span>
          </button>
        </div>
      )}
    </div>
  );
}
