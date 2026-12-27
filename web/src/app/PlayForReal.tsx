// 打完一局之后：现实里也打球的人，找到自己的球馆，把名字写上去

import { useState } from 'react';
import { CourtList } from './CourtList';
import { t } from './i18n';
import { Icon } from './icons';
import { CourtSearch, type Court } from './pickers';
import { supabase } from './supabase';

export function PlayForReal() {
  const [court, setCourt] = useState<Court | null>(null);
  if (!supabase) return null;
  return (
    <section aria-labelledby="for-real" className="sticker animate-sheet grid gap-3 p-5" style={{ animationDelay: '120ms' }}>
      <h2 id="for-real" className="text-title3 text-balance">{t('Do you play for real too?')}</h2>
      {court ? (
        <>
          <p className="flex items-center gap-2 font-bold">
            <Icon name="pin" className="size-4" />
            <span className="min-w-0 flex-1 truncate">{court.name}</span>
            <button type="button" onClick={() => setCourt(null)} className="link shrink-0 text-footnote">{t('Change')}</button>
          </p>
          <CourtList venueId={court.id} venueName={court.name} compact />
        </>
      ) : (
        <>
          <p className="text-subhead text-ink-secondary">{t('Find your court, put your name down, and see who else plays there.')}</p>
          <CourtSearch onPick={setCourt} />
        </>
      )}
    </section>
  );
}
