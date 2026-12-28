import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { currentLocale, languages, pathInLanguage, rememberLocale, setLocale, startLocale, t, useLocale, withoutLanguagePrefix, type Locale } from './i18n';
import { Icon, type IconName } from './icons';
import { InstallNudge } from './install';
import { Avatar, CountBadge, IconTile, Wordmark, type Tint } from './kit';
import { Link, navigate } from './router';
import { supabase, type InboxCounts, type Profile } from './supabase';
import { inMenu, Tour, tourTap, useTourStep, type TourStep } from './tour';
import { Toasts } from './ui';

type Tab = { to: string; label: string; icon: IconName; active: IconName; match: RegExp; desktopOnly?: boolean; mobileOnly?: boolean };

/** 顶层的几个 tab：每个都是真正的页面。第一个是发现（登录后的首页，一叠卡片）。球馆只在桌面顶栏里 */
const tabs: Tab[] = [
  { to: '/', label: 'Discover', icon: 'heartOutline', active: 'heart', match: /^\/(notifications\/|nearby\/|day\/.*)?$/ },
  { to: '/games/', label: 'Games', icon: 'ticketOutline', active: 'games', match: /^\/(games|play|rooms|groups|join|challenges|rankings)\// },
  { to: '/courts/', label: 'Courts', icon: 'pin', active: 'pin', match: /^\/courts\//, desktopOnly: true },
  { to: '/messages/', label: 'Messages', icon: 'chatsOutline', active: 'chats', match: /^\/messages\// },
  { to: '/me/', label: 'Me', icon: 'meOutline', active: 'me', match: /^\/(me|settings|verification|levels|level-quiz|admin)\// },
];

/** 没登录的人：首页是小游戏和球馆，球馆排第二；消息和“我”要账号，桌面上不占位置 */
const guestTabs: Tab[] = [
  { to: '/', label: 'Home', icon: 'homeOutline', active: 'home', match: /^\/$/ },
  { to: '/courts/', label: 'Courts', icon: 'pin', active: 'pin', match: /^\/courts\// },
  { to: '/games/', label: 'Games', icon: 'ticketOutline', active: 'games', match: /^\/(games|play|rooms|groups|join|challenges|rankings)\// },
  { to: '/me/', label: 'Me', icon: 'meOutline', active: 'me', match: /^\/(me|settings|verification)\//, mobileOnly: true },
];

/** 没登录时点了要账号的东西：先登录，登录完回到这里 */
export const signInFirst = (next: string) => `/signin/?next=${encodeURIComponent(next)}`;

export function Shell({ path, me, guest, counts, children }: { path: string; me: Profile | null; guest: boolean; counts?: InboxCounts; children: ReactNode }) {
  const menu = useRef<HTMLDialogElement>(null);
  // 没登录的人：顶栏有“测等级”，等级表和问卷算在它下面，不算“我”
  // 其他语言的静态页面，构建时把页面里的站内地址都加了语言前缀（连传进来的 path 也是），判断在哪个 tab 之前先去掉
  const local = withoutLanguagePrefix(path);
  const onLevels = guest && /^\/(levels|level-quiz)\//.test(local);
  const list = me ? tabs : guestTabs;
  const tab = list.find((item) => item.match.test(local));
  const current = onLevels ? undefined : tab;
  const messages = counts ? counts.messages + counts.requests : 0;
  const badge = (tab: Tab) => (tab.to === '/messages/' ? messages : 0);
  const name = (tab: Tab) => (badge(tab) ? t('{label}, {n} unread', { label: t(tab.label), n: badge(tab) }) : t(tab.label));
  const openMenu = () => {
    menu.current?.showModal();
    tourTap('plus');
  };
  // 聊天页和 iOS 一样不显示底部标签栏，输入框贴着屏幕底边
  const chatting = /^\/messages\/(game|group|dm)\//.test(path);

  return (
    <div className={`min-h-dvh bg-canvas ${chatting ? 'max-lg:[--tabbar:0px]' : ''}`}>
      <a href="#main" className="button sr-only z-50 focus:not-sr-only focus:fixed focus:top-3 focus:left-3">{t('Skip to content')}</a>

      <header className="sticky top-0 z-30 bg-bar text-on-bar">
        <div className="page flex h-16 items-center gap-2 lg:gap-6">
          <Link to="/" aria-label={t('Badie home')} className="press -ml-1 shrink-0 rounded-lg px-1">
            <Wordmark inverse className="text-[1.6rem]" />
          </Link>
          <nav aria-label={t('Main')} className="hidden lg:block">
            <ul className="flex gap-1">
              {list.filter((tab) => !tab.mobileOnly).map((tab) => (
                <li key={tab.to}>
                  <Link
                    to={tab.to}
                    aria-current={current === tab ? 'page' : undefined}
                    aria-label={name(tab)}
                    className="relative flex h-10 items-center gap-2 rounded-full px-3 text-subhead whitespace-nowrap xl:px-4 font-bold text-on-bar/80 transition-colors duration-[var(--dur-1)] hover:bg-on-bar/10 hover:text-on-bar aria-[current=page]:bg-lime aria-[current=page]:text-on-accent"
                  >
                    {/* 1280px 以下顶栏放不下图标 + 文字（马来文最长），只留文字 */}
                    <Icon name={current === tab ? tab.active : tab.icon} className="hidden size-5 xl:block" />
                    {t(tab.label)}
                    <CountBadge count={badge(tab)} className="border-bar!" />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          {/* 小屏上没登录时有“测等级”和“登录”两个带字的入口：间距收一点，不到 360 宽时字再小一号，320 宽也放得下最长的语言 */}
          <div className="ml-auto flex shrink-0 items-center gap-1 max-[359px]:gap-0 sm:gap-2">
            {guest && (
              <Link
                to="/level-quiz/"
                aria-current={onLevels ? 'page' : undefined}
                className={`flex h-10 items-center rounded-full px-2 text-subhead font-bold whitespace-nowrap max-[359px]:px-1.5 max-[359px]:text-footnote sm:px-3 ${onLevels ? 'bg-lime text-on-accent' : 'text-on-bar hover:bg-on-bar/10'}`}
              >
                {t('Level test')}
              </Link>
            )}
            {/* 登录以后首页是发现页，小游戏从这里进：每一页都在，带字 */}
            {me && (
              <Link
                to="/arena/"
                aria-current={local.startsWith('/arena/') ? 'page' : undefined}
                className="press mr-1 flex h-9 items-center gap-1 rounded-full bg-butter px-3 text-subhead font-bold whitespace-nowrap text-on-accent aria-[current=page]:bg-lime max-[359px]:px-2.5 max-[359px]:text-footnote"
              >
                {/* 最窄的手机和 1024–1279 的顶栏：马来文放不下图标，只留字 */}
                <Icon name="play" className="size-4 max-[359px]:hidden lg:max-xl:hidden" />
                {t('Mini game')}
              </Link>
            )}
            <LanguageSwitch />
            {me ? (
              <>
                <Link
                  to="/notifications/"
                  aria-label={counts?.updates ? t('Notifications, {n} unread', { n: counts.updates }) : t('Notifications')}
                  className="press relative grid size-10 place-items-center rounded-full text-on-bar hover:bg-on-bar/10"
                >
                  <Icon name="bell" className="size-5" />
                  <CountBadge count={counts?.updates ?? 0} className="absolute -top-0.5 -right-0.5 border-bar!" />
                </Link>
                <Link to="/me/" aria-label={t('My profile')} data-tour="finish" className="press hidden rounded-full lg:block">
                  <Avatar id={me.id} name={me.nickname} photo={me.avatar_path} size={38} className="border-on-bar!" />
                </Link>
              </>
            ) : guest && !path.startsWith('/signin/') && (
              <Link to={signInFirst(path)} className="flex h-10 items-center rounded-full px-2 text-subhead font-bold whitespace-nowrap text-on-bar hover:bg-on-bar/10 max-[359px]:px-1.5 max-[359px]:text-footnote sm:px-3">
                {t('Sign in')}
              </Link>
            )}
            <button type="button" onClick={openMenu} data-tour="plus" className="button button-sm hidden border-lime! whitespace-nowrap shadow-none! lg:inline-flex">
              <Icon name="plus" className="size-4" />
              {t('Set up a game')}
            </button>
          </div>
        </div>
      </header>

      {/* key 让每次换 tab 都重新播放进场动画。只跟地址走、不跟登录状态走：
          查完登录状态（没登录时“测等级”亮）不能让页面重新生成，不然页面脚本改过的内容（分享卡片带来的“你的朋友是 4+”）会被冲掉 */}
      <main id="main" key={tab?.to ?? path} className="page animate-enter pt-5 pb-[calc(var(--tabbar)+1.5rem)] lg:pt-8 lg:pb-16">
        {children}
      </main>
      <Footer />

      {!chatting && <TabBar tabs={list} current={current?.to} badge={badge} name={name} onCreate={openMenu} />}
      <CreateMenu dialog={menu} signedIn={Boolean(me)} />
      {/* 新手引导：资料填完的登录用户，第一次到“发现”时出现 */}
      {me?.gender && <Tour home={local === '/'} menu={menu} />}
      {/* 登录后的安卓浏览器：提一次可以添加到主屏幕（iPhone 的 Safari 有 App Store 横幅，见 layouts/App.astro） */}
      {me && !chatting && <InstallNudge />}
      <Toasts />
    </div>
  );
}

/** 静态页面（球馆目录）用的同一套外壳：自己查登录状态，链接是普通的整页跳转 */
export function SiteShell({ path, children }: { path: string; children?: ReactNode }) {
  const [me, setMe] = useState<Profile | null>();
  const locale = useLocale();
  // 静态页面的文字也跟着界面语言变（页面是英文生成的，搜索引擎看英文）
  useEffect(translateStatic, [locale]);
  useEffect(() => {
    startLocale();
    supabase?.auth.getSession().then(async ({ data }) => {
      if (!data.session) return setMe(null);
      const { data: profile } = await supabase!.from('profiles').select().eq('id', data.session.user.id).maybeSingle();
      setMe((profile as Profile | null) ?? null);
    });
  }, []);
  return <Shell path={path} me={me ?? null} guest={me === null}>{children}</Shell>;
}

/**
 * 静态页面里要翻译的文字：<span data-t="{n} courts" data-n="12">12 courts</span>；
 * data-t-placeholder / data-t-label 翻译输入框提示和读屏名字。数字按界面语言加千位分隔。
 * data-region="us" 的国家名用浏览器自带的译名（英文保持原样）
 */
function translateStatic() {
  for (const element of document.querySelectorAll<HTMLElement>('[data-t]')) {
    const { t: key, ...rest } = element.dataset;
    const params = Object.fromEntries(
      Object.entries(rest).filter(([name]) => !name.startsWith('t')).map(([name, value = '']) => [name, /^\d+$/.test(value) ? Number(value).toLocaleString(currentLocale()) : value]),
    );
    element.textContent = t(key!, params);
  }
  for (const element of document.querySelectorAll<HTMLElement>('[data-t-placeholder]')) element.setAttribute('placeholder', t(element.dataset.tPlaceholder!));
  for (const element of document.querySelectorAll<HTMLElement>('[data-t-label]')) element.setAttribute('aria-label', t(element.dataset.tLabel!));
  const short = new Intl.DisplayNames([currentLocale()], { type: 'region', style: 'short' });
  const full = new Intl.DisplayNames([currentLocale()], { type: 'region' });
  for (const element of document.querySelectorAll<HTMLElement>('[data-region]')) {
    element.dataset.english ??= element.textContent ?? '';
    const code = element.dataset.region!.toUpperCase();
    // 短名最自然（香港、美国），但有的语言短名是缩写（AS、UK），那就用全名
    const name = short.of(code) ?? '';
    element.textContent = currentLocale() === 'en' ? element.dataset.english : /[.॰]|^[A-Z]+$/.test(name) ? (full.of(code) ?? name) : name;
  }
}

/** 页脚：真正的页面链接（不是本页的锚点） */
function Footer() {
  const columns: [string, [string, string][]][] = [
    ['Courts', [['Nearby venues', '/courts/'], ['Level chart', '/levels/'], ['Leaderboard', '/rankings/']]],
    ['Play', [['Badminton Together', '/arena/'], ['Quick Match', '/play/'], ['Nearby games', '/rooms/'], ['Groups', '/groups/'], ['Tournament maker', '/badminton-tournament-maker/']]],
    ['Badie', [['About Badie', '/about/'], ['Find a badminton partner', '/badminton-partner-app/'], ['Run a badminton group', '/badminton-group-app/'], ['Contact us', '/contact/'], ['Me', '/me/'], ['Privacy Policy', '/privacy/'], ['Terms of Service', '/terms/']]],
  ];
  return (
    <footer className="hidden border-t-2 border-stroke/10 lg:block">
      <div className="page grid grid-cols-[2fr_1fr_1fr_1fr] gap-8 py-10 text-footnote">
        <div className="grid content-start gap-2">
          <Wordmark className="text-[1.5rem]" />
          <p className="max-w-xs text-ink-secondary">{t('Badminton courts all over the world, and people to play with. Free.')}</p>
        </div>
        {columns.map(([title, links]) => (
          <nav key={title} aria-label={t(title)} className="grid content-start gap-1.5">
            <p className="font-bold">{t(title)}</p>
            {links.map(([label, to]) => <Link key={to} to={to} className="text-ink-secondary hover:text-ink hover:underline">{t(label)}</Link>)}
          </nav>
        ))}
      </div>
    </footer>
  );
}

/** 手机底部的悬浮标签栏（iOS 的 FloatingTabBar）：中间是柠檬绿的“约球”按钮 */
function TabBar({ tabs, current, badge, name, onCreate }: {
  tabs: Tab[];
  current?: string;
  badge: (tab: Tab) => number;
  name: (tab: Tab) => string;
  onCreate: () => void;
}) {
  const mobile = tabs.filter((tab) => !tab.desktopOnly);
  const item = (tab: Tab) => (
    <li key={tab.to} className="flex-1">
      <Link
        to={tab.to}
        aria-current={current === tab.to ? 'page' : undefined}
        aria-label={name(tab)}
        data-tour={tab.to === '/me/' ? 'finish' : undefined}
        // 标签不换行（“Messages”“Permainan”这样的长词不能断开），最窄的屏幕上字小一号
        className="press group flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-bold whitespace-nowrap text-ink-tertiary aria-[current=page]:text-ink max-[359px]:text-[10px]"
      >
        <span className="relative">
          <Icon name={current === tab.to ? tab.active : tab.icon} className="size-6" />
          <CountBadge count={badge(tab)} className="absolute -top-2 -right-3" />
        </span>
        {t(tab.label)}
        <span aria-hidden="true" className="size-[5px] rounded-full group-aria-[current=page]:bg-ink" />
      </Link>
    </li>
  );
  return (
    <nav aria-label={t('Main')} className="fixed inset-x-0 bottom-0 z-30 px-4 pb-[calc(0.5rem+env(safe-area-inset-bottom))] lg:hidden">
      {/* 标签栏后面用画布色铺满、上沿渐隐，滚动的内容不会从四周露出来 */}
      <div aria-hidden="true" className="absolute inset-x-0 -top-9 bottom-0 bg-linear-to-b from-canvas/0 via-canvas to-canvas" />
      <ul className="sticker relative flex h-[68px] items-center rounded-dock! px-2 shadow-dock!">
        {item(mobile[0])}
        {item(mobile[1])}
        <li className="flex flex-1 justify-center">
          <button
            type="button"
            onClick={onCreate}
            aria-label={t('Set up a game')}
            data-tour="plus"
            className="-mt-9 grid size-[62px] place-items-center rounded-full border-2 border-stroke bg-lime text-on-accent shadow-dock transition-transform duration-[var(--dur-1)] active:scale-92"
          >
            <Icon name="plus" className="size-7" />
          </button>
        </li>
        {item(mobile[2])}
        {item(mobile[3])}
      </ul>
    </nav>
  );
}

const createOptions: { to: string; icon: IconName; tint: Tint; title: string; subtitle: string; tour?: TourStep }[] = [
  { to: '/play/', icon: 'bolt', tint: 'lime', title: 'Quick Match', subtitle: 'Finds buddies by level, time and distance', tour: 'quickMatch' },
  { to: '/rooms/new/', icon: 'court', tint: 'peach', title: 'Start a game', subtitle: 'Fill a court you’ve booked, or play with friends' },
  { to: '/groups/', icon: 'group', tint: 'sky', title: 'Groups', subtitle: 'Same time and venue weekly. One-tap sign-up, auto-waitlist', tour: 'groups' },
  { to: '/matches/new/', icon: 'trophy', tint: 'butter', title: 'Match · round robin, knockout', subtitle: 'Scores, standings and the next game, worked out for you', tour: 'match' },
  { to: '/join/', icon: 'hash', tint: 'lavender', title: 'Enter a room or group code', subtitle: '6-character room or group code from a friend' },
];

/** “约一场”菜单：手机上是底部弹出的面板，桌面上是居中的对话框 */
function CreateMenu({ dialog, signedIn }: { dialog: React.RefObject<HTMLDialogElement | null>; signedIn: boolean }) {
  // 新手引导走到菜单里时，暗层由引导画（盖住整屏），菜单自己的遮罩透明
  const touring = inMenu(useTourStep());
  const go = (to: string) => {
    dialog.current?.close();
    navigate(signedIn ? to : signInFirst(to));
  };
  // 引导亮着这一行时：点了只往下走，不跳转；最后一行（比赛）点完关掉菜单
  const pick = (o: (typeof createOptions)[number]) => {
    if (!o.tour || !tourTap(o.tour)) return go(o.to);
    if (o.tour === 'match') dialog.current?.close();
  };
  return (
    <dialog
      ref={dialog}
      aria-labelledby="create-title"
      // 点到面板外面（遮罩）就关掉
      onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()}
      // 对话框铺满整屏、本身不动，面板在里面滑上来：引导的遮罩放在对话框里才盖得住整屏
      className={`m-0 size-full max-h-none max-w-none flex-col overflow-y-auto bg-transparent p-0 text-ink open:flex ${touring ? 'backdrop:bg-transparent' : ''}`}
    >
      <div className="mt-auto w-full animate-sheet rounded-t-[28px] border-2 border-b-0 border-stroke bg-canvas px-5 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] lg:m-auto lg:max-w-lg lg:animate-pop lg:rounded-[28px] lg:border-b-2 lg:p-6 lg:shadow-card">
        <div aria-hidden="true" className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-ink/20 lg:hidden" />
        <div className="mb-4 flex items-center justify-between">
          <h2 id="create-title" className="text-title">{t('Set up a game')}</h2>
          <form method="dialog">
            <button className="press grid size-10 place-items-center rounded-full hover:bg-surface-muted" aria-label={t('Close')}>
              <Icon name="x" className="size-5" />
            </button>
          </form>
        </div>
        <ul className="grid gap-3">
          {createOptions.map((o) => (
            <li key={o.to}>
              <button type="button" onClick={() => pick(o)} data-tour={o.tour} className="sticker lift flex w-full items-center gap-4 p-4 text-left">
                <IconTile icon={o.icon} tint={o.tint} size="lg" />
                <span className="min-w-0 flex-1">
                  <span className="block text-headline">{t(o.title)}</span>
                  <span className="block text-footnote text-ink-secondary">{t(o.subtitle)}</span>
                </span>
                <Icon name="chevronRight" className="size-4 text-ink-tertiary" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
}

/** 语言切换：在最外层的顶栏里。第一次打开按浏览器语言，选过就记住 */
export function LanguageSwitch() {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const name = languages.find(([code]) => code === locale)?.[1];

  // 打开时焦点落在当前语言上；点菜单外面就关
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    const close = (event: PointerEvent) => box.current?.contains(event.target as Node) || setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  function pick(code: Locale) {
    const fixed = document.documentElement.dataset.fixedLocale;
    if (fixed && code !== fixed) {
      rememberLocale(code);
      location.href = pathInLanguage(location.pathname, fixed as Locale, code) + location.search;
      return;
    }
    setLocale(code, true);
    setOpen(false);
    button.current?.focus();
  }

  // 上下键、Home / End 移动，Esc 关掉回到按钮
  function onKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    const options = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')];
    const index = options.indexOf(document.activeElement as HTMLElement);
    const next = ({ ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: options.length - 1 } as Record<string, number>)[event.key];
    if (next !== undefined) {
      event.preventDefault();
      options[(next + options.length) % options.length].focus();
    } else if (event.key === 'Escape') {
      setOpen(false);
      button.current?.focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${t('Language')}: ${name}`}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => ['ArrowDown', 'ArrowUp'].includes(event.key) && (event.preventDefault(), setOpen(true))}
        className="flex h-10 items-center gap-1.5 rounded-full px-2.5 text-footnote font-bold text-on-bar transition-colors hover:bg-on-bar/10 aria-expanded:bg-on-bar/15 sm:px-3"
      >
        <Icon name="globe" className="size-5" />
        {/* 桌面顶栏放了导航，1280px 以下只留地球图标，免得挤出屏幕 */}
        <span className="hidden sm:inline lg:hidden 2xl:inline">{name}</span>
        <Icon name="chevronDown" className={`hidden size-3 transition-transform sm:block lg:hidden xl:block ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul role="listbox" aria-label={t('Language')} onKeyDown={onKeyDown} className="sticker absolute top-full right-0 z-50 mt-2 grid w-56 origin-top-right animate-pop gap-0.5 p-1.5 text-ink">
          {languages.map(([code, label]) => (
            <li
              key={code}
              role="option"
              aria-selected={code === locale}
              tabIndex={-1}
              lang={code}
              onClick={() => pick(code)}
              onKeyDown={(event) => ['Enter', ' '].includes(event.key) && (event.preventDefault(), pick(code))}
              className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-[12px] px-3 font-bold outline-none hover:bg-surface-muted focus-visible:bg-surface-muted focus-visible:ring-3 focus-visible:ring-focus aria-selected:bg-lime aria-selected:text-on-accent"
            >
              {label}
              {code === locale && <Icon name="check" className="size-4" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 页面加载数据前的整页转圈 */
export function Loading({ text }: { text?: string }) {
  return (
    <p role="status" className="grid min-h-[50dvh] place-items-center font-bold text-ink-secondary">
      <span className="flex items-center gap-3">
        <span aria-hidden="true" className="size-5 animate-spin rounded-full border-[3px] border-current border-t-transparent" />
        {text ?? <span className="sr-only">{t('Loading…')}</span>}
      </span>
    </p>
  );
}
