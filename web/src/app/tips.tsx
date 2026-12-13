// 第一次用到某个功能时的一句提示（iOS 的 DesignSystem/TipBanner.swift）。
// 看过（点了“Got it”，或者做过那件事、调了 tipDone）就记在这个浏览器里，不再出现。
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { t } from './i18n';
import { Notice } from './kit';

export type TipId =
  | 'discoverSwipe' | 'discoverTime' | 'discoverDay'
  | 'matchSetup' | 'matchWaiting' | 'matchOffer'
  | 'groupsWhat' | 'groupJoin' | 'groupWaitlist' | 'groupShare' | 'nightRun' | 'nightPay'
  | 'tournamentFormat' | 'tournamentQR' | 'tournamentScore';

const listeners = new Set<() => void>();
const subscribe = (f: () => void) => (listeners.add(f), () => listeners.delete(f));

export function tipSeen(id: TipId) {
  try {
    return localStorage.getItem(`tip.${id}`) === '1';
  } catch {
    return true; // 存不了就不打扰
  }
}

export function tipDone(id: TipId) {
  if (tipSeen(id)) return;
  try {
    localStorage.setItem(`tip.${id}`, '1');
  } catch {}
  listeners.forEach((f) => f());
}

/** 同一页有几条时用 after 排队：前一条在这次打开页面之前就看过了，这一条才出现。每次最多出一条新的。 */
export function Tip({ id, after, children }: { id: TipId; after?: TipId; children: ReactNode }) {
  const [ready] = useState(() => !after || tipSeen(after));
  const seen = useSyncExternalStore(subscribe, () => tipSeen(id), () => true);
  if (!ready || seen) return null;
  return <Notice icon="info" action={{ label: t('Got it'), onClick: () => tipDone(id) }}>{children}</Notice>;
}
