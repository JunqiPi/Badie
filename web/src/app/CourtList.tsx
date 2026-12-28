import { useCallback, useEffect, useId, useMemo, useRef, useState, type SubmitEvent } from 'react';
import { evaluate, tier } from './assessment';
import { useCaptcha } from './captcha';
import { claimCourts, courtNamesChanged, courtPath, courtToken, leaveCourt, setCourtToken, useCourtNamesVersion, useMyCourts, type CourtName, type CourtNames } from './courtNames';
import { startLocale, t, useLocale } from './i18n';
import { Icon } from './icons';
import { Avatar, IconTile, LevelBadge, Tag } from './kit';
import { loadPending } from './quizStore';
import { Link, navigate } from './router';
import { signInFirst } from './Shell';
import { problem, signupProblem, supabase } from './supabase';
import { Button, toast } from './ui';

// 球馆名单：球馆前台那张夹在板子上的报名表。常在这打球的人写上名字和等级，不用注册；
// 下一条空行就是输入框。名字给所有人看；登录后可以直接加名单上的注册用户为球友

const GUEST_NAME = 'badie.guestName'; // 和球群报名（GuestSignup.tsx）共用：同一个人不用再填一遍

function savedName() {
  try {
    return localStorage.getItem(GUEST_NAME) ?? '';
  } catch {
    return '';
  }
}

/** 测过级还没注册的：默认就是测出来的等级（7 级起要认证，访客最多写 6） */
function quizLevel() {
  const answers = loadPending();
  const rating = answers && evaluate(answers)?.rating;
  return rating ? Math.min(6, Math.max(1, Math.round(rating))) : undefined;
}

/**
 * 一家球馆的名单。库里没有这家球馆时整块不显示。
 * title：静态页面构建时的标题（已经按页面语言翻译好）；compact：标题写球馆名、行数少（首页、赛后）；
 * path：登录后回到哪里，默认是现在这一页
 */
export function CourtList({ venueId, venueName, compact = false, title, path }: {
  venueId: string;
  venueName: string;
  compact?: boolean;
  title?: string;
  path?: string;
}) {
  useLocale();
  const headingId = useId();
  // 服务器生成的和刚加载时：只有空行和标题，语言读好了再显示文字，不闪英文
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [list, setList] = useState<CourtNames | null>();
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  /** 没登录的人点进了那条空行：等级和按钮在行下面展开 */
  const [writing, setWriting] = useState(false);
  const changed = useCourtNamesVersion();
  const latest = useRef(0);
  /** 刚写上去：那一行像用笔写出来 */
  const justSigned = useRef(false);

  const load = useCallback(async () => {
    if (!supabase) return;
    const turn = ++latest.current;
    const { data, error } = await supabase.rpc('court_list', { p_venue: venueId, p_token: courtToken() });
    if (latest.current !== turn) return;
    setFailed(Boolean(error));
    if (!error) setList(data as CourtNames | null);
  }, [venueId]);

  useEffect(() => {
    startLocale().finally(() => setReady(true));
    supabase?.auth.getSession().then(({ data }) => {
      setSignedIn(Boolean(data.session));
      if (data.session) claimCourts();
    });
  }, []);
  useEffect(() => {
    load();
    const visible = () => void (document.visibilityState === 'visible' && load());
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, [load, changed]);

  const back = () => path ?? `${location.pathname}${location.search}#names`;
  if (!supabase || list === null) return null;

  const loading = !ready || !list;
  const names = list?.names ?? [];
  const mine = names.some((n) => n.mine);
  const full = Boolean(list?.me && list.me.courts >= list.me.limit);
  // 人多了先折起前面的（新写的在最后，和纸上一样）；自己那一行总是看得到
  const room = compact ? 4 : 8;
  const first = all || names.length <= room ? 0 : names.length - room + 1;
  const offset = (list?.total ?? 0) - names.length;
  const written = names.map((entry, i) => ({ entry, n: offset + i + 1 }));
  const shown = written.filter(({ entry }, i) => i >= first || entry.mine);
  const lines = shown.length + (first ? 1 : 0) + (loading || mine || full ? 0 : 1);
  const next = (list?.total ?? 0) + (mine || full || loading ? 1 : 2);
  const blank = Math.max(compact ? 4 : 5, lines + 1) - lines;
  const actions = names.some((n) => n.member && !n.mine) || signedIn;

  return (
    <section id="names" aria-labelledby={headingId} aria-busy={loading} className="relative pt-3.5">
      <Clip />
      <div className="sticker overflow-hidden">
        <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 border-b-2 border-stroke px-4 pt-7 pb-3 sm:px-5">
          <div className="min-w-0">
            {compact && <p className="text-footnote font-bold text-ink-secondary">{ready ? t('Who plays here') : title}</p>}
            <h2 id={headingId} className="text-title3">{compact ? venueName : ready ? t('Who plays here') : title}</h2>
          </div>
          {!loading && (
            <p className="text-footnote font-bold text-ink-secondary tabular-nums">
              {list.total ? t('{n} name|{n} names', { n: list.total }) : t('No one’s on the list yet')}
            </p>
          )}
        </header>

        {failed && !list ? (
          <div className="grid justify-items-center gap-3 p-6 text-center">
            <p className="text-subhead text-ink-secondary">{t('Couldn’t load the list. Check your connection.')}</p>
            <Button variant="quiet" className="button-sm" onClick={load}>{t('Try again')}</Button>
          </div>
        ) : (
          // 横线纸：左边一条竖线隔开编号
          <div className="relative before:absolute before:inset-y-0 before:left-11 before:w-0.5 before:bg-pink">
            {first > 0 && ready && (
              <button type="button" onClick={() => setAll(true)} className={`${line} w-full text-left text-footnote font-bold text-ink-secondary transition-colors hover:text-ink`}>
                <Icon name="dots" className="absolute left-3 size-5" />
                {t('Show all {n}', { n: list!.total })}
              </button>
            )}
            {ready && shown.length > 0 && (
              <ol>
                {shown.map(({ entry, n }) => (
                  <Name key={entry.id ?? entry.entry ?? `${n}-${entry.name}`} entry={entry} n={n} actions={actions} signedIn={signedIn}
                        justSigned={justSigned} venueId={venueId} back={back} />
                ))}
              </ol>
            )}
            {!loading && !mine && !full && (
              list.me?.member
                ? <MemberLine n={next - 1} me={list.me} />
                : <GuestLine key={list.me?.name} n={next - 1} me={list.me} venueId={venueId} open={writing} onOpen={() => setWriting(true)} onSigned={() => { justSigned.current = true; setWriting(false); }} />
            )}
            {Array.from({ length: blank }, (_, i) => (
              <div key={i} aria-hidden="true" className={`${line} last:border-b-0`}>
                <span className={`${number} opacity-60`}>{next + i}</span>
              </div>
            ))}
          </div>
        )}

        {!(failed && !list) && (
          <footer className="border-t-2 border-stroke p-4 sm:px-5">
            {loading ? <div aria-hidden="true" className="h-[46px]" />
              : mine ? <Signed guest={!list.me?.member} count={list.me?.courts ?? 1} limit={list.me?.limit ?? 5} here={venueId} back={back} />
              : full ? <Full member={list.me!.member} limit={list.me!.limit} back={back} />
              : <Join venueId={venueId} me={list.me} open={writing} onOpen={() => setWriting(true)} onSigned={() => (justSigned.current = true)} />}
          </footer>
        )}
      </div>
    </section>
  );
}

export const line = 'relative flex min-h-[3.25rem] items-center gap-2.5 border-b-[1.5px] border-divider py-1.5 pr-3 pl-14 sm:pr-4';
export const number = 'absolute left-0 w-11 text-center text-footnote font-bold text-ink-tertiary tabular-nums';

/** 还没写上去的等级：虚线框 */
export const unwritten = 'shrink-0 rounded-[7px] border-[1.5px] border-dashed border-ink-tertiary px-2 py-px text-caption font-black whitespace-nowrap text-ink-tertiary';

/** 板夹 */
export function Clip() {
  return (
    <svg viewBox="0 0 92 36" aria-hidden="true" className="absolute top-0 left-1/2 z-10 h-9 w-23 -translate-x-1/2">
      <path d="M11 15h74a5 5 0 0 1 5 5v9a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5v-9a5 5 0 0 1 5-5Z" fill="var(--color-shadow)" />
      <path d="M31 14V9a7 7 0 0 1 7-7h16a7 7 0 0 1 7 7v5Z" fill="var(--color-surface-muted)" stroke="var(--color-stroke)" strokeWidth="2" />
      <circle cx="46" cy="9" r="2.5" fill="var(--color-stroke)" />
      <rect x="4" y="12" width="82" height="19" rx="6" fill="var(--color-butter)" stroke="var(--color-stroke)" strokeWidth="2" />
      <path d="M11 17.5h68" stroke="#fff" strokeOpacity=".6" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** 每个人的字都歪一点点，按名字固定（−1° 到 1°） */
function slant(name: string) {
  let hash = 7;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) % 1000;
  return { transform: `rotate(${(hash % 21) / 10 - 1}deg) translateY(${(hash % 3) - 1}px)`, transformOrigin: 'left center' };
}

/** 名单上的一行 */
function Name({ entry, n, actions, signedIn, justSigned, venueId, back }: {
  entry: CourtName;
  n: number;
  actions: boolean;
  signedIn: boolean;
  justSigned: React.RefObject<boolean>;
  venueId: string;
  back: () => string;
}) {
  const ink = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!entry.mine || !justSigned.current) return;
    justSigned.current = false;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    ink.current?.animate([{ clipPath: 'inset(-30% 100% -30% 0)' }, { clipPath: 'inset(-30% -5% -30% 0)' }], { duration: 700, easing: 'cubic-bezier(0.5, 0, 0.3, 1)' });
  }, [entry.mine]);
  const level = tier(entry.level);
  const name = <span ref={ink} style={slant(entry.name)} className="block truncate py-1 text-headline">{entry.name}</span>;
  return (
    <li className={`${line} ${entry.mine ? 'bg-lime/30' : ''}`}>
      <span className={number} aria-hidden="true">{n}</span>
      {entry.id && <Avatar id={entry.id} name={entry.name} photo={entry.avatar} size={32} />}
      <span className="flex min-w-0 flex-1 items-center gap-2">
        {entry.id ? <Link to={`/players/${entry.id}/`} className="min-w-0 hover:underline">{name}</Link> : <span className="min-w-0">{name}</span>}
        {entry.mine && <Tag tint="lime">{t('You')}</Tag>}
      </span>
      <span className="hidden shrink-0 text-footnote font-bold text-ink-secondary sm:block">{level.name}</span>
      <LevelBadge rating={entry.level} named={false} />
      {entry.mine ? <span className={actions ? 'flex shrink-0 justify-end sm:w-34' : 'shrink-0'}><TakeOff venueId={venueId} member={entry.member} /></span>
        : entry.member ? <AddFriend entry={entry} signedIn={signedIn} back={back} />
        : entry.entry !== undefined ? <ReportName entry={entry} />
        : actions && <span aria-hidden="true" className="w-9 shrink-0 sm:w-34" />}
    </li>
  );
}

const quietIcon = 'press grid size-9 shrink-0 place-items-center rounded-[10px] text-ink-tertiary transition-colors hover:bg-surface-muted hover:text-ink';

/** 把自己划掉：随时能再写，不用再问一遍 */
function TakeOff({ venueId, member }: { venueId: string; member: boolean }) {
  const [busy, setBusy] = useState(false);
  async function leave() {
    setBusy(true);
    const error = await leaveCourt(venueId, member);
    setBusy(false);
    toast(error ? problem(error) : t('Your name is off the list.'), error ? 'error' : 'info');
  }
  return (
    <button type="button" onClick={leave} disabled={busy} aria-label={t('Take my name off')} title={t('Take my name off')} className={`${quietIcon} text-ink!`}>
      <Icon name="x" className="size-4" />
    </button>
  );
}

/** 加球友：没登录的先去登录再回来 */
function AddFriend({ entry, signedIn, back }: { entry: CourtName; signedIn: boolean; back: () => string }) {
  const [friend, setFriend] = useState(entry.friend ?? null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setFriend(entry.friend ?? null), [entry.friend]);

  async function add() {
    if (!signedIn || !entry.id) return navigate(signInFirst(back()));
    setBusy(true);
    const { data, error } = await supabase!.rpc('send_friend_request', { p_user: entry.id });
    setBusy(false);
    if (error) return toast(problem(error), 'error');
    setFriend(data === 'friends' ? 'friends' : 'sent');
    toast(data === 'friends' ? t('You’re now friends') : t('Friend request sent'));
  }

  if (friend === 'friends' || friend === 'sent') {
    return (
      <span className="flex w-9 shrink-0 items-center justify-center gap-1 text-footnote font-bold text-ink-secondary sm:w-34">
        <Icon name={friend === 'friends' ? 'users' : 'check'} className="size-4" />
        <span className="max-sm:sr-only">{friend === 'friends' ? t('Friends') : t('Requested')}</span>
      </span>
    );
  }
  return (
    <Button variant="quiet" busy={busy} onClick={add} aria-label={t('Add {name} as a friend', { name: entry.name })}
            className="button-sm shrink-0 max-sm:w-9 max-sm:px-0! sm:w-34">
      {!busy && <Icon name="userPlus" className="size-4" />}
      <span className="max-sm:hidden">{friend === 'received' ? t('Accept') : t('Add friend')}</span>
    </Button>
  );
}

/** 举报访客写的名字：点一下变成“举报”，再点才发 */
function ReportName({ entry }: { entry: CourtName }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const timer = setTimeout(() => setAsking(false), 5000);
    return () => clearTimeout(timer);
  }, [asking]);
  async function report() {
    setBusy(true);
    const { error } = await supabase!.rpc('report_court_name', { p_entry: entry.entry });
    setBusy(false);
    if (error) return toast(problem(error), 'error');
    toast(t('Reported. You won’t see this name anymore.'));
    courtNamesChanged();
  }
  return (
    <span className="flex shrink-0 justify-end sm:w-34">
      {asking ? <Button variant="danger" className="button-sm" busy={busy} onClick={report}>{t('Report')}</Button> : (
        <button type="button" onClick={() => setAsking(true)} aria-label={t('Report the name {name}', { name: entry.name })} className={quietIcon}>
          <Icon name="dots" className="size-5" />
        </button>
      )}
    </span>
  );
}

// MARK: 写名字

/** 登录的人：下一行已经写好是谁，按一下按钮就行 */
function MemberLine({ n, me }: { n: number; me: NonNullable<CourtNames['me']> }) {
  return (
    <div className={line}>
      <span className={number} aria-hidden="true">{n}</span>
      <span className="min-w-0 flex-1 truncate text-headline text-ink-tertiary">{me.name}</span>
      <span className={unwritten}>Lv.{tier(me.level).label}</span>
    </div>
  );
}

/**
 * 表最下面的按钮。知道是谁的（登录了，或者这台设备在别的球馆写过）：按一下就写上；
 * 不知道的：去填那条空行，填的时候按钮在那一行里，这里只留一句话
 */
function Join({ venueId, me, open, onOpen, onSigned }: { venueId: string; me: CourtNames['me']; open: boolean; onOpen: () => void; onSigned: () => void }) {
  const [busy, setBusy] = useState(false);
  async function join() {
    if (!me) return onOpen();
    setBusy(true);
    const { error } = me.member
      ? await supabase!.rpc('join_court_list', { p_venue: venueId })
      : await supabase!.rpc('court_guest_add', { p_token: courtToken(), p_venue: venueId });
    setBusy(false);
    if (error) return toast(problem(error), 'error');
    onSigned();
    courtNamesChanged();
    toast(t('Your name is on the list.'));
  }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
      {!open && <Button busy={busy} onClick={join} className="max-sm:w-full">{!busy && <Icon name="pencil" className="size-4" />}{t('Put my name down')}</Button>}
      <p className="text-footnote text-ink-secondary">{me?.member ? t('Anyone can see this list.') : t('Anyone can see this list. No account needed.')}</p>
    </div>
  );
}

type Check = ReturnType<typeof useCaptcha>;

/** 人机验证：开始填了才加载。多数人看不到它，要点一下的时候才显示 */
function HumanCheck({ onChange }: { onChange: (check: Check) => void }) {
  const check = useCaptcha();
  useEffect(() => onChange(check), [check.token, check.failed]);
  // 要点一下的验证框有 300px 宽：窄屏上往左伸到编号那一栏
  return <div ref={check.container} className="max-sm:-mr-2 max-sm:-ml-13" />;
}

/** 没登录的人：下一条空行就是输入框，点进去展开等级 */
function GuestLine({ n, me, venueId, open, onOpen, onSigned }: {
  n: number;
  me: CourtNames['me'];
  venueId: string;
  open: boolean;
  onOpen: () => void;
  onSigned: () => void;
}) {
  const [name, setName] = useState(() => me?.name ?? savedName());
  const [level, setLevel] = useState<number | undefined>(() => me?.level ?? quizLevel());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: 'name' | 'level'; text: string }>();
  // 按了按钮、人机验证还没好：好了自动发
  const [waiting, setWaiting] = useState(false);
  const [check, setCheck] = useState<Check>();
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const picked = level ? tier(level) : undefined;
  const clean = name.trim().replace(/\s+/g, ' ');

  function done() {
    try {
      localStorage.setItem(GUEST_NAME, clean);
    } catch {
      // 存不下：下次再填一遍
    }
    onSigned();
    courtNamesChanged();
    toast(t('Your name is on the list.'));
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    onOpen();
    if (clean.length < 2) {
      input.current?.focus();
      return setError({ field: 'name', text: t('Enter your name (2–20 characters).') });
    }
    if (!level) return setError({ field: 'level', text: t('Pick your level.') });
    setError(undefined);
    setBusy(true);
    if (courtToken()) {
      const { error } = await supabase!.rpc('court_guest_add', { p_token: courtToken(), p_venue: venueId, p_name: clean, p_level: level });
      if (!error) {
        setBusy(false);
        return done();
      }
      if (error.message !== 'court_guest_not_found') {
        setBusy(false);
        return setError({ text: problem(error) });
      }
      // 名字早就划掉了，服务器清掉了这个身份：当作第一次写
      setCourtToken(null);
    }
    setWaiting(true);
  }

  // 从下面的按钮点进来的：光标放进输入框（名字早就有了就不弹键盘，直接选等级或再按一下）
  useEffect(() => {
    if (open && !clean && document.activeElement !== input.current) input.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!waiting || !check) return;
    if (check.failed) {
      setWaiting(false);
      setBusy(false);
      return setError({ text: t('The security check didn’t load. Turn off content blockers for this page and refresh.') });
    }
    if (!check.ready) return;
    setWaiting(false);
    supabase!.functions.invoke('guest-signup', { body: { court: venueId, name: clean, level, captcha: check.token } }).then(async ({ data, error }) => {
      check.reset();
      setBusy(false);
      if (error) return setError({ text: await signupProblem(error) });
      setCourtToken((data as { token: string }).token);
      done();
    });
  }, [waiting, check]);

  return (
    <form onSubmit={submit} noValidate className="relative border-b-[1.5px] border-divider bg-butter/25 pr-3 pl-14 transition-colors focus-within:bg-butter/35 sm:pr-4">
      <div className="flex min-h-[3.25rem] items-center gap-2.5">
        <span className={number} aria-hidden="true">{n}</span>
        <label htmlFor={`${id}-name`} className="sr-only">{t('Your name')}</label>
        <input ref={input} id={`${id}-name`} value={name} maxLength={20} autoComplete="given-name" placeholder={t('Your name')} enterKeyHint="done"
               onFocus={onOpen} onChange={(e) => { setName(e.target.value); setError(undefined); }}
               aria-invalid={error?.field === 'name' || undefined} aria-describedby={error ? `${id}-error` : undefined}
               className="min-h-11 min-w-0 flex-1 bg-transparent text-headline outline-none placeholder:text-ink-tertiary" />
        {picked ? <LevelBadge rating={picked.level} named={false} /> : (
          <button type="button" onClick={onOpen} aria-label={t('Your level')} aria-expanded={open}
                  className={`press ${unwritten}`}>Lv.?</button>
        )}
      </div>
      <div className={`grid transition-[grid-template-rows] duration-[var(--dur-2)] ease-[var(--ease-out)] ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        {/* 收起时要裁掉；左右留 6px，焦点框才不会也被裁 */}
        <div className={`-mx-1.5 min-h-0 overflow-hidden px-1.5 ${open ? '' : 'invisible'}`} inert={!open}>
          <div className="grid gap-3 pt-1 pb-5">
            <fieldset className="grid gap-2.5">
              <legend className="sr-only">{t('Your level')}</legend>
              <div className="grid max-w-80 grid-cols-6 gap-1.5">
                {[1, 2, 3, 4, 5, 6].map((l) => (
                  <button key={l} type="button" aria-pressed={level === l} aria-label={`${l} ${tier(l).name}`}
                          onClick={() => { setLevel(l); setError(undefined); }}
                          className="press min-h-10 rounded-[12px] border-2 border-stroke bg-surface text-headline tabular-nums aria-pressed:bg-lime aria-pressed:text-on-accent">{l}</button>
                ))}
              </div>
              {/* 手机上先留三行的高度，换等级时下面不跳 */}
              <p className="text-footnote text-ink-secondary max-sm:min-h-[3.4rem]">
                {picked ? <><strong className="text-ink">{picked.name}.</strong> {picked.summary}</> : t('Roughly how you play. 1 is new to badminton, 6 is the best at the club.')}
              </p>
            </fieldset>
            {error && <p id={`${id}-error`} role="alert" className="text-footnote font-bold text-danger">{error.text}</p>}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              <Button type="submit" busy={busy} className="max-sm:w-full">{!busy && <Icon name="pencil" className="size-4" />}{t('Put my name down')}</Button>
              <a href="/level-quiz/" className="link text-footnote">{t('Not sure? Take the level test')}</a>
            </div>
          </div>
          {open && !courtToken() && <HumanCheck onChange={setCheck} />}
        </div>
      </div>
    </form>
  );
}

// MARK: 写好以后、写满了

/** 写上了：我写过的球馆，再去写下一家 */
function Signed({ guest, count, limit, here, back }: { guest: boolean; count: number; limit: number; here: string; back: () => string }) {
  const { courts } = useMyCourts();
  const others = courts?.filter((c) => c.id !== here) ?? [];
  return (
    <div className="grid gap-3">
      <p className="text-footnote font-bold text-ink-secondary">
        {count < limit ? t('Play at other courts too? You can be on up to {n} lists.', { n: limit }) : t('You’re on {n} lists, the most you can be on.', { n: limit })}
      </p>
      <div className="flex flex-wrap gap-2">
        {others.map((court) => <a key={court.id} href={courtPath(court)} className="toggle max-w-full"><Icon name="pin" className="size-4" /><span className="truncate">{court.name}</span></a>)}
        {count < limit && <a href="/courts/#near" className="toggle bg-butter! text-on-accent!"><Icon name="plus" className="size-4" />{t('Add another court')}</a>}
      </div>
      {guest && <a href={signInFirst(back())} className="link justify-self-start text-footnote">{t('Create an account to add friends')}</a>}
    </div>
  );
}

/** 写满了：先划掉一家；没注册的也可以注册（注册用户能写 10 家） */
function Full({ member, limit, back }: { member: boolean; limit: number; back: () => string }) {
  return (
    <div className="grid gap-2">
      <p className="text-subhead font-bold">{t('You’re on {n} lists already. Take your name off one to add this court.', { n: limit })}</p>
      <MyCourts member={member} removable />
      {!member && <a href={signInFirst(back())} className="link justify-self-start text-footnote">{t('Create an account to be on up to {n} lists', { n: 10 })}</a>}
    </div>
  );
}

/**
 * 我写过名字的球馆（登录的账号，或者这台设备）。首页、赛后也用；一家都没有时什么都不显示。
 * removable：每一行后面能把自己划掉
 */
export function MyCourts({ title, member = false, removable = false }: { title?: string; member?: boolean; removable?: boolean }) {
  useLocale();
  const { courts } = useMyCourts();
  const rows = useMemo(() => courts ?? [], [courts]);
  if (!rows.length) return null;
  return (
    <div className="grid gap-2">
      {title && <h2 className="text-title3">{title}</h2>}
      <ul className={title ? 'sticker px-3' : ''}>
        {rows.map((court, i) => (
          <li key={court.id} className={`flex items-center gap-2 ${i ? 'border-t-[1.5px] border-divider' : ''}`}>
            <a href={courtPath(court)} className="press flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2">
              <IconTile icon="pin" tint="sky" size="sm" />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 leading-snug font-bold">{court.name}</span>
                <span className="block truncate text-footnote text-ink-secondary">{[court.city, t('{n} name|{n} names', { n: court.names })].filter(Boolean).join(' · ')}</span>
              </span>
              {!removable && <Icon name="chevronRight" className="size-3.5 text-ink-tertiary" />}
            </a>
            {removable && <TakeOff venueId={court.id} member={member} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
