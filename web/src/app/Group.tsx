import { useState } from 'react';
import { activityText, courtsOf, scheduleText } from './Groups';
import { forgetToken, guestLink, loadTokens } from './GuestSignup';
import { audienceLabel } from './gender';
import { t } from './i18n';
import { Icon } from './icons';
import { Avatar, Divider, Empty, IconButton, IconTile, LevelBadge, ScreenHeader, SectionTitle, Tag } from './kit';
import { Link, navigate } from './router';
import { problem, supabase, useLive, type GroupCourt, type GroupDetail, type GroupSession, type Schedule } from './supabase';
import { dayName, hours } from './time';
import { Tip, tipDone } from './tips';
import { Button, Skeleton, toast } from './ui';
// 当晚（排场、看排场、付钱、收款）的入口
import { priceText, type TonightSession } from './club';
import { DuesCard } from './Pay';
import { PastTonight, TonightAction } from './Tonight';

export function GroupPage({ id }: { id: string }) {
  const { data: g, refresh } = useLive<GroupDetail | null>('group_page', { args: { p_group: id }, every: 30_000 });
  const { data: tonight, refresh: refreshTonight } = useLive<TonightSession[]>('group_tonight', { args: { p_group: id }, every: 60_000 });
  const [busy, setBusy] = useState<string>();
  const [confirm, setConfirm] = useState<string>();

  async function act(name: string, fn: string, args: Record<string, unknown>, done?: string) {
    setBusy(name);
    const { data, error } = await supabase!.rpc(fn, args);
    setBusy(undefined);
    setConfirm(undefined);
    if (error) toast(problem(error), 'error');
    else if (done) toast(done);
    refresh();
    return error ? undefined : data;
  }

  if (g === undefined) return <Skeleton className="h-96 max-w-3xl" />;
  if (g === null) {
    return <Empty icon="group" tint="lavender" title={t('Group not found')} action={{ label: t('Groups'), to: '/groups/' }}>{t('It may have been removed.')}</Empty>;
  }
  const member = g.my_role === 'owner' || g.my_role === 'organizer' || g.my_role === 'member';
  const organizer = g.my_role === 'owner' || g.my_role === 'organizer';
  const courts = courtsOf(g);
  // 几个球馆时，每周场次后面写在哪个球馆
  const slotText = (sc: Schedule) =>
    courts.length > 1 ? `${scheduleText(sc)} · ${(courts.find((c) => c.id === sc.venue) ?? courts[0]).name}` : scheduleText(sc);
  const withFee = g.schedules.filter((sc) => sc.fee);
  const sameFee = withFee.length === g.schedules.length && new Set(withFee.map((sc) => sc.fee)).size === 1;
  const fees = sameFee ? withFee.slice(0, 1) : withFee;
  // 价格：各场一样就一个标签，不一样就写在每个每周场次后面
  const samePrice = new Set(g.schedules.map((sc) => sc.price ?? null)).size === 1;
  const groupPrice = samePrice ? priceText(g.schedules[0]?.price) : null;
  // 当天能排场时只出“排场”那条提示（当晚的还没拿到也先不出别的）
  const runDay = !tonight || tonight.some((s) => s.can_run);

  async function join() {
    const status = await act('join', 'join_group', { p_group: g!.id });
    if (status) tipDone('groupJoin');
    if (status === 'pending') toast(t('Request sent. An organizer will review it.'));
    else if (status) toast(t('Welcome to {name}.', { name: g!.name }));
  }

  // 解散：以后的场次和报名一起删掉，成员收到通知
  async function disband() {
    setBusy('disband');
    const { error } = await supabase!.rpc('disband_group', { p_group: g!.id });
    setBusy(undefined);
    if (error) return toast(problem(error), 'error');
    toast(t('Group closed. Members will be notified.'));
    navigate('/groups/', true);
  }

  async function copyInvite() {
    tipDone('groupShare');
    const text = t('Join “{name}” on Badie: {times} at {court}. Level {min}–{max}. Open {link} and enter group code {code}.', {
      name: g!.name, times: g!.schedules.map(slotText).join(', '), court: courts.map((c) => c.name).join(' · '), min: g!.level_min, max: g!.level_max,
      link: `${location.origin}/join/?code=${g!.invite_code ?? ''}`, code: g!.invite_code ?? '',
    });
    try {
      await navigator.clipboard.writeText(text);
      toast(t('Invite copied. Paste it into your chat.'));
    } catch {
      toast(t('Group code: {code}', { code: g!.invite_code ?? '' }));
    }
  }

  async function copyGuestLink() {
    tipDone('groupShare');
    try {
      await navigator.clipboard.writeText(guestLink(g!.guest_code!));
      toast(t('Sign-up link copied.'));
    } catch {
      toast(guestLink(g!.guest_code!));
    }
  }

  return (
    <div className="grid gap-6">
      <ScreenHeader title={g.name} back="/groups/">
        {member && <IconButton icon="share" label={t('Copy invite')} onClick={copyInvite} />}
      </ScreenHeader>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start lg:gap-8">
        <div className="grid min-w-0 gap-6">
          <DuesCard group={g.id} onPaid={refreshTonight} />
          <section aria-label={g.venue.name} className="sticker grid gap-3 p-5">
            {/* 球馆：主球馆在前 */}
            {courts.map((c, i) => (
              <div key={c.id} className="flex items-start gap-3">
                <IconTile icon="pin" tint={i === 0 ? 'sky' : 'surface'} size={i === 0 ? 'lg' : 'md'} />
                <div className="min-w-0">
                  {i === 0 ? <h2 className="text-headline">{c.name}</h2> : <p className="font-bold">{c.name}</p>}
                  <p className="text-footnote text-ink-secondary">{i === 0 && courts.length > 1 ? `${c.city} · ${t('Main court')}` : c.city}</p>
                </div>
              </div>
            ))}
            {g.summary && <p className="text-subhead">{g.summary}</p>}
            <ul className="flex flex-wrap gap-1.5">
              {g.coached && <li><Tag icon="user" tint="sky">{t('Coach-led')}</Tag></li>}
              <li><Tag icon="level" tint="lime">{t('Lv.{min}–{max}', { min: g.level_min, max: g.level_max })}</Tag></li>
              {g.gender && <li><Tag icon="users" tint="lavender">{audienceLabel(g.gender)}</Tag></li>}
              <li><Tag icon={g.join_policy === 'approval' ? 'lock' : 'userPlus'}>{g.join_policy === 'approval' ? t('Organizer approves') : t('Join directly')}</Tag></li>
              {groupPrice && <li><Tag icon="coins" tint="mint">{groupPrice}</Tag></li>}
              {g.schedules.map((sc) => (
                <li key={`${sc.weekday}-${sc.start}-${sc.venue}`}>
                  <Tag icon="calendar" tint="butter">{[slotText(sc), !samePrice && priceText(sc.price)].filter(Boolean).join(' · ')}</Tag>
                </li>
              ))}
              {member && g.invite_code && <li><Tag icon="hash">{t('Group code {code}', { code: g.invite_code })}</Tag></li>}
            </ul>
            {/* 收费备注最长 120 字，放不进标签：单独一行；各场一样就只写一次 */}
            {fees.map((sc) => (
              <p key={`${sc.weekday}-${sc.start}-${sc.venue}`} className="flex gap-1.5 text-subhead [overflow-wrap:anywhere]">
                <Icon name="coins" className="mt-0.5 size-4 shrink-0" />
                <span>{sameFee ? sc.fee : `${slotText(sc)}: ${sc.fee}`}</span>
              </p>
            ))}
            <p className="flex items-center gap-1.5 text-footnote text-ink-secondary"><Icon name="bolt" className="size-3.5" />{activityText(g.activity)}</p>
            {member && <Link to={`/messages/group/${g.id}/`} className="button button-quiet w-full"><Icon name="chats" className="size-5" />{t('Group chat')}</Link>}
            {organizer && <Link to={`/groups/${g.id}/payments/`} className="button button-quiet w-full"><Icon name="coins" className="size-5" />{t('Payments')}</Link>}
          </section>

          <section aria-labelledby="sessions" className="grid gap-2">
            <SectionTitle id="sessions" title={t('Upcoming sessions')} detail={t('Leaving within 2 hours of start counts as a late cancellation')} />
            {/* 报过名的就不用教了；群主先看分享那条 */}
            {member && !runDay && !g.sessions.some((s) => s.my_status) && (
              <Tip id="groupWaitlist" after={organizer ? 'groupShare' : undefined}>
                {t('If it’s full, you join the waitlist and get the next open spot. We’ll let you know.')}
              </Tip>
            )}
            <PastTonight tonight={tonight} shown={g.sessions.map((s) => s.id)} group={g.name} tz={courts[0].tz} onChange={refreshTonight} />
            {g.sessions.length === 0 && <p className="text-footnote text-ink-secondary">{t('No sessions scheduled.')}</p>}
            {g.sessions.map((s) => (
              <Session key={s.id} session={s} courts={courts} member={member} organizer={organizer} busy={busy}
                       confirm={confirm} setConfirm={setConfirm} act={act}
                       tonight={tonight?.find((x) => x.id === s.id)} group={g.name} onTonight={refreshTonight} />
            ))}
          </section>

          {g.members && (
            <section aria-labelledby="members" className="grid gap-2">
              <SectionTitle id="members" title={t('Organizers & regulars')} detail={String(g.members.length)} />
              <ul className="sticker grid p-2">
                {g.members.map((m, i) => (
                  <li key={m.id}>
                    {i > 0 && <div className="mx-2"><Divider /></div>}
                    <div className="flex items-center gap-3 p-2">
                      <Link to={`/players/${m.id}/`} className="press flex min-w-0 flex-1 items-center gap-3">
                        <Avatar id={m.id} name={m.nickname} size={40} />
                        <span className="grid min-w-0 justify-items-start gap-0.5">
                          <span className="max-w-full truncate font-bold">{m.nickname}</span>
                          <span className="flex gap-1"><LevelBadge rating={m.rating} named={false} compact />{m.role !== 'member' && <Tag tint="butter">{t(roles[m.role])}</Tag>}</span>
                        </span>
                      </Link>
                      {organizer && m.role === 'member' && (confirm === `remove-${m.id}` ? (
                        <Button variant="danger" className="button-sm" busy={busy === `remove-${m.id}`}
                                onClick={() => act(`remove-${m.id}`, 'remove_member', { p_group: g.id, p_user: m.id }, t('Removed'))}>{t('Remove')}</Button>
                      ) : (
                        <button onClick={() => setConfirm(`remove-${m.id}`)} className="link text-footnote">{t('Remove')}</button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* 还没加入时，“加入”在手机上放到最前面 */}
        <aside className={`grid gap-4 lg:sticky lg:top-24 ${member ? '' : 'order-first lg:order-none'}`} aria-label={t('Membership')}>
          {!g.my_role && <Tip id="groupJoin">{t('Join first, then sign up for each week’s session.')}</Tip>}
          {organizer && !runDay && <Tip id="groupShare">{t('Share the group code or link in your usual group chat. People can join in one tap.')}</Tip>}
          <section className={`sticker grid gap-3 p-5 ${member ? '' : 'bg-lavender text-on-accent'}`}>
            {!g.my_role && (
              <>
                <p className="text-headline">{t('For levels {min}–{max}. Members sign up for sessions and share a group chat.', { min: g.level_min, max: g.level_max })}</p>
                <Button className="button-lg button-inverse" busy={busy === 'join'} onClick={join}>{g.join_policy === 'approval' ? t('Ask to join') : t('Join group')}</Button>
              </>
            )}
            {g.my_role === 'pending' && <p className="font-bold">{t('Request sent. An organizer will review it.')}</p>}
            {member && (
              <>
                <div>
                  <p className="text-footnote font-bold text-ink-secondary">{t('Group code')}</p>
                  <p className="mt-1 font-mono text-[1.75rem] font-black tracking-[0.3em]">{g.invite_code}</p>
                </div>
                <Button onClick={copyInvite}><Icon name="copy" className="size-4" />{t('Copy invite')}</Button>
                {organizer && g.guests_allowed && g.guest_code && (
                  <Button variant="quiet" onClick={copyGuestLink}><Icon name="link" className="size-4" />{t('Copy sign-up link')}</Button>
                )}
                {g.my_role === 'owner' && (
                  <>
                    <Link to={`/groups/${g.id}/edit/`} className="button button-quiet"><Icon name="pencil" className="size-4" />{t('Edit group and sessions')}</Link>
                    {confirm === 'disband' ? (
                      <div role="alert" className="tile grid gap-2 rounded-[16px]! bg-pink p-3 text-on-accent">
                        <p className="text-headline">{t('Close this group?')}</p>
                        <p className="text-footnote font-bold">{t('Upcoming sessions and sign-ups will be deleted. This can’t be undone.')}</p>
                        <div className="flex flex-wrap gap-2">
                          <Button variant="danger" className="button-sm" busy={busy === 'disband'} onClick={disband}>{t('Close group')}</Button>
                          <Button variant="quiet" className="button-sm" disabled={busy === 'disband'} onClick={() => setConfirm(undefined)}>{t('Cancel')}</Button>
                        </div>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setConfirm('disband')} className="min-h-11 text-footnote font-bold text-danger hover:underline">{t('Close group')}</button>
                    )}
                  </>
                )}
                {g.my_role !== 'owner' && (confirm === 'leave' ? (
                  <Button variant="danger" busy={busy === 'leave'} onClick={() => act('leave', 'leave_group', { p_group: g.id }, t('You left the group'))}>
                    {t('Yes, leave group')}
                  </Button>
                ) : (
                  <button type="button" onClick={() => setConfirm('leave')} className="min-h-11 text-footnote font-bold text-danger hover:underline">{t('Leave group')}</button>
                ))}
              </>
            )}
          </section>

          {organizer && g.pending && g.pending.length > 0 && (
            <section aria-labelledby="requests" className="sticker grid gap-3 bg-butter p-5 text-on-accent">
              <h2 id="requests" className="text-headline">{t('Join requests')}</h2>
              {g.pending.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center gap-2">
                  <Link to={`/players/${p.id}/`} className="flex min-w-0 flex-1 items-center gap-2 font-bold hover:underline">
                    <Avatar id={p.id} name={p.nickname} size={32} />
                    <span className="truncate">{p.nickname}</span>
                    <LevelBadge rating={p.rating} named={false} compact />
                  </Link>
                  <Button className="button-sm" busy={busy === `ok-${p.id}`} onClick={() => act(`ok-${p.id}`, 'respond_join_request', { p_group: g.id, p_user: p.id, p_accept: true }, t('Approved'))}>{t('Approve')}</Button>
                  <Button className="button-sm" variant="quiet" disabled={Boolean(busy)} onClick={() => act(`no-${p.id}`, 'respond_join_request', { p_group: g.id, p_user: p.id, p_accept: false })}>{t('Decline')}</Button>
                </div>
              ))}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

const roles: Record<string, string> = { owner: 'Owner', organizer: 'Organizer' };

function Session({ session: s, courts, member, organizer, busy, confirm, setConfirm, act, tonight, group, onTonight }: {
  session: GroupSession;
  /** 球群的球馆：几个球馆时写这一场在哪个，时间按这个球馆的时区 */
  courts: GroupCourt[];
  member: boolean;
  organizer: boolean;
  busy?: string;
  /** 正在二次确认的操作（同一时间只有一个） */
  confirm?: string;
  setConfirm: (key?: string) => void;
  act: (name: string, fn: string, args: Record<string, unknown>, done?: string) => Promise<unknown>;
  /** 当天的场次（开场前 1 小时起）：白底加阴影，多一个当晚的按钮 */
  tonight?: TonightSession;
  group: string;
  onTonight: () => void;
}) {
  const court = courts.find((c) => c.id === s.venue) ?? courts[0];
  const tz = court.tz;
  const going = s.my_status === 'confirmed';
  const waiting = s.my_status?.startsWith('waitlisted');
  const started = new Date(s.starts_at).getTime() <= Date.now();
  const late = new Date(s.starts_at).getTime() - Date.now() < 2 * 3600000;
  const full = s.confirmed >= s.capacity;

  async function signUp() {
    // 这台设备上以访客报过这一场：带上凭证，服务器把那一行改成我的，不占两个位子
    const token = loadTokens()[s.id];
    const status = await act(`sign-${s.id}`, 'sign_up_session', token ? { p_session: s.id, p_guest_token: token } : { p_session: s.id });
    if (status && token) forgetToken(s.id);
    if (status) tipDone('groupWaitlist');
    if (status === 'confirmed') toast(t('You’re signed up.'));
    else if (status === 'waitlisted') toast(t('You’re on the waitlist. You’ll get a notification if a spot opens.'));
  }

  return (
    <article className={`sticker grid gap-3 p-4 ${s.cancelled ? 'bg-surface-muted' : tonight ? '' : going ? 'bg-lime/45' : waiting ? 'bg-butter/50' : ''}`}>
      <div className="flex items-start gap-3">
        <div className="grid min-w-0 flex-1 gap-1">
          <h3 className="text-headline">{dayName(s.starts_at, tz)} · {hours(s.starts_at, s.ends_at, tz)}</h3>
          {courts.length > 1 && <p className="flex items-center gap-1 text-footnote font-bold"><Icon name="pin" className="size-3.5 shrink-0" /><span className="truncate">{court.name}</span></p>}
          {s.cancelled ? (
            <p className="text-footnote font-bold text-ink-secondary">{t('Cancelled by the organizer')}</p>
          ) : (
            <>
              <p className="text-footnote font-bold text-ink-secondary tabular-nums">
                {[t('{n}/{total} signed up', { n: s.confirmed, total: s.capacity }), s.waitlist > 0 && t('{n} waiting', { n: s.waitlist }), priceText(s.price)]
                  .filter(Boolean).join(' · ')}
              </p>
              <span className="block h-2.5 max-w-60 overflow-hidden rounded-full border-2 border-stroke bg-surface" aria-hidden="true">
                <span className="block h-full bg-lime" style={{ width: `${Math.min(100, (s.confirmed / s.capacity) * 100)}%` }} />
              </span>
            </>
          )}
        </div>
        {going && <Tag icon="check" tint="surface">{t('Signed up')}</Tag>}
        {waiting && <Tag tint="peach">{t('Waitlist #{n}', { n: s.my_status!.split(':')[1] })}</Tag>}
      </div>

      {member && s.players && s.players.length > 0 && (
        <details>
          <summary className="cursor-pointer text-footnote font-bold underline underline-offset-4">{t('Who’s going')}</summary>
          <ul className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-footnote">
            {s.players.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-1.5">
                {p.guest ? p.nickname : <Link to={`/players/${p.id}/`} className="hover:underline">{p.nickname}</Link>}
                {p.guest && <Tag tint="mint">{t('Guest')}</Tag>}
                {/* 访客和报了名的成员同名：可能是同一个人注册后又报了一次，组织者看一眼 */}
                {organizer && p.guest && s.players!.some((q) => !q.guest && q.nickname.toLowerCase() === p.nickname.toLowerCase()) && (
                  <Tag tint="muted">{t('Same name')}</Tag>
                )}
                {p.waitlisted && t('(waiting)')}
                {/* 组织者可以把访客移出这一场（和移出成员一样，候补递补） */}
                {organizer && p.guest && !s.cancelled && (confirm === `guest-${p.id}` ? (
                  <Button variant="danger" className="button-sm" busy={busy === `guest-${p.id}`}
                          onClick={() => act(`guest-${p.id}`, 'remove_guest', { p_signup: p.id }, t('Removed'))}>{t('Remove from this session')}</Button>
                ) : (
                  <button type="button" onClick={() => setConfirm(`guest-${p.id}`)} aria-label={t('Remove {name} from this session', { name: p.nickname })}
                          className="press grid size-8 place-items-center rounded-full text-ink-tertiary hover:bg-surface-muted hover:text-ink">
                    <Icon name="xCircle" className="size-4" />
                  </button>
                ))}
              </li>
            ))}
          </ul>
          {/* 开场前 2 小时内退出的（组织者才有） */}
          {s.late_cancels && s.late_cancels.length > 0 && (
            <p className="mt-2 text-footnote text-ink-secondary">
              {t('Dropped out late: {names}', { names: s.late_cancels.map((p) => (p.guest ? `${p.nickname} (${t('Guest')})` : p.nickname)).join(', ') })}
            </p>
          )}
        </details>
      )}

      {member && !s.cancelled && !started && (
        <div className="flex flex-wrap gap-2">
          {going || waiting ? (
            confirm === `out-${s.id}` ? (
              <Button variant="danger" busy={busy === `out-${s.id}`} onClick={() => act(`out-${s.id}`, 'cancel_signup', { p_session: s.id }, t('Signed out'))}>
                {going && late ? t('Sign out (counts as late)') : t('Yes, sign out')}
              </Button>
            ) : (
              <Button className="button-sm" variant="quiet" onClick={() => setConfirm(`out-${s.id}`)}>{t('Can’t make it')}</Button>
            )
          ) : (
            <Button className="button-sm" busy={busy === `sign-${s.id}`} onClick={signUp}>{full ? t('Join waitlist') : t('Sign up')}</Button>
          )}
          {organizer && (confirm === `cancel-${s.id}` ? (
            <Button variant="danger" busy={busy === `cancel-${s.id}`} onClick={() => act(`cancel-${s.id}`, 'cancel_session', { p_session: s.id }, t('Session cancelled'))}>
              {t('Yes, cancel for everyone')}
            </Button>
          ) : (
            <button onClick={() => setConfirm(`cancel-${s.id}`)} className="link self-center text-footnote">{t('Cancel session')}</button>
          ))}
        </div>
      )}
      {tonight && !s.cancelled && <TonightAction tonight={tonight} group={group} tz={tz} onChange={onTonight} />}
    </article>
  );
}
