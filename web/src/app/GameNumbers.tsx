import { useState } from 'react';
import { day as localDay } from '../game/progress';
import { type DayRow, type Share, summary, total } from '../game/tally';
import { currentLocale, t } from './i18n';
import { useLive } from './supabase';
import { dayName } from './time';
import { EmptyState, Skeleton } from './ui';

const device = { all: 'All', phone: 'Phone', computer: 'Computer' } as const;

/** 小游戏留不留得住人：多少人开打、打完第一局、第二天又来。只有每天的总数（counts.ts） */
export function GameNumbers() {
  const { data, failed } = useLive<DayRow[]>('admin_game_counts', { every: 300_000 });
  const [on, setOn] = useState<keyof typeof device>('all');
  const rows = data?.filter((r) => on === 'all' || r.phone === (on === 'phone')) ?? [];
  const sum = summary(rows, localDay(new Date()));
  const days = [...new Set(rows.map((r) => r.day))].slice(0, 14).map((day) => ({ day, rows: rows.filter((r) => r.day === day) }));
  const number = new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 1 });
  const label = { all: t('All'), phone: t('Phone'), computer: t('Computer') };

  const rate = (name: string, { n, of }: Share) => (
    <Figure name={name} value={of ? `${Math.round((n / of) * 100)}%` : '–'} note={of ? t('{n} of {total}', { n: number.format(n), total: number.format(of) }) : t('Too early to tell')} />
  );
  return (
    <section aria-labelledby="game-numbers" className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="game-numbers" className="text-title2">{t('The game')}</h2>
        <div role="radiogroup" aria-label={t('The game')} className="flex flex-wrap gap-2">
          {(Object.keys(device) as (keyof typeof device)[]).map((value) => (
            <button key={value} type="button" role="radio" aria-checked={on === value} onClick={() => setOn(value)} className="toggle">{label[value]}</button>
          ))}
        </div>
      </div>
      {!data ? (failed ? <EmptyState title={t('No games counted yet')} /> : <Skeleton className="h-60" />) : rows.length === 0 ? (
        <EmptyState title={t('No games counted yet')} />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Figure name={t('New players')} value={number.format(sum.fresh)} note={t('Last 7 days')} />
            {rate(t('Played after seeing it'), sum.started)}
            {rate(t('Finished their first game'), sum.finished)}
            {rate(t('Came back the next day'), sum.nextDay)}
            {rate(t('Came back within a week'), sum.week)}
            <Figure name={t('Minutes per player, per day')} value={sum.minutes.of ? number.format(sum.minutes.n / sum.minutes.of) : '–'} note={t('Last 7 days')} />
          </dl>
          <div className="sticker overflow-x-auto p-4" tabIndex={0} role="group" aria-label={t('Day by day')}>
            <table className="w-full text-end text-footnote tabular-nums [overflow-wrap:normal]">
              <caption className="sr-only">{t('Day by day')}</caption>
              <thead className="text-ink-secondary">
                <tr>
                  <th scope="col" className="py-1.5 text-start align-bottom">{t('Day')}</th>
                  {[t('Saw it'), t('Played it'), t('First time'), t('Games finished'), t('Back next day')].map((head) => <th key={head} scope="col" className="py-1.5 ps-4 align-bottom font-semibold">{head}</th>)}
                </tr>
              </thead>
              <tbody>
                {days.map((d) => (
                  <tr key={d.day} className="border-t border-ink/10">
                    <th scope="row" className="py-1.5 text-start font-semibold whitespace-nowrap">{dayName(`${d.day}T12:00:00`)}</th>
                    {(['seen', 'player', 'new', 'done', 'back1'] as const).map((event) => <td key={event} className="py-1.5 ps-4 whitespace-nowrap">{number.format(total(d.rows, event))}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-footnote text-ink-secondary">{t('Daily totals only, not tied to anyone.')}</p>
        </>
      )}
    </section>
  );
}

function Figure({ name, value, note }: { name: string; value: string; note: string }) {
  return (
    <div className="sticker grid content-start gap-0.5 p-4">
      <dt className="text-footnote text-ink-secondary">{name}</dt>
      <dd className="text-title">{value}</dd>
      <dd className="text-footnote text-ink-secondary">{note}</dd>
    </div>
  );
}
