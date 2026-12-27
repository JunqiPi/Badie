import { useEffect, useRef, useState, type ReactNode } from 'react';
import { setArea, useArea } from './area';
import { Combobox } from './Combobox';
import { CourtGame } from './CourtGame';
import { CourtList, MyCourts } from './CourtList';
import { useMyCourts } from './courtNames';
import { km } from './Courts';
import { currentLocale, startLocale, t, useLocale } from './i18n';
import { Icon } from './icons';
import { GetTheApp } from './install';
import { CardFan, IconTile, fill, type Tint } from './kit';
import { CourtSearch, type Centre, type Court } from './pickers';
import { QuizEntry } from './Levels';
import { Link, navigate } from './router';
import { signInFirst } from './Shell';
import { supabase, type Game, type NearbyVenue } from './supabase';
import { toast } from './ui';
import { countryName, inLanguage, useWorld, WorldMap } from './WorldMap';

/** 结束后 48 小时内还有没评价的球友 */
export const toReview = (g: Game) =>
  g.status === 'scheduled' && Date.now() > new Date(g.ends_at).getTime() && Date.now() < new Date(g.review_until).getTime() &&
  g.players.some((p) => !p.me && !p.reviewed);

/** 没登录时的首页（登录后的首页是发现页，见 Discover.tsx） */
export function Home() {
  return <Welcome />;
}

/** 其他语言的首页（/zh/、/ja/……）是静态页面，把同一个首页放进去 */
export function HomeIsland() {
  useLocale();
  const [ready, setReady] = useState(false);
  useEffect(() => void startLocale().then(() => setReady(true)), []);
  return ready ? <Welcome /> : <div className="min-h-dvh" />;
}

/** 大标题：星号里的字用荧光笔标出来 */
function Headline({ text, children, size = 'text-[2.375rem] sm:text-[2.75rem] lg:text-[3.25rem]' }: { text: string; children?: ReactNode; size?: string }) {
  const parts = text.split('*');
  return (
    <div className="min-w-0">
      {children}
      <h1 className={`display mt-1 whitespace-pre-line ${size}`}>
        {parts.map((part, i) => (i % 2 ? <mark key={i} className="marker">{part}</mark> : part))}
      </h1>
    </div>
  );
}

/** 附近球馆：最近的 3 家，点进球馆页 */
function NearbyCourts() {
  const area = useArea();
  const [courts, setCourts] = useState<NearbyVenue[]>();
  useEffect(() => {
    if (!area) return;
    supabase!.rpc('venues_near', { lat: area.lat, lng: area.lon, radius_km: 15, max_results: 3 }).then(({ data }) => setCourts((data ?? []) as NearbyVenue[]));
  }, [area?.lat, area?.lon]);

  if (!area) return <AreaPrompt />;
  return (
    <div className="sticker grid p-2">
      {courts === undefined && [0, 1, 2].map((i) => <div key={i} className="skeleton m-2 h-12" />)}
      {courts?.length === 0 && <p className="p-3 text-footnote text-ink-secondary">{t('No courts within {distance} yet', { distance: km(15_000) })}</p>}
      {courts?.slice(0, 3).map(({ venue, distance_m }) => (
        <Link key={venue.id} to={`/courts/?venue=${venue.id}`} className="press flex items-center gap-3 rounded-[14px] p-2 hover:bg-surface-muted/70">
          <IconTile icon="pin" tint="sky" size="sm" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-bold">{venue.name}</span>
            <span className="block truncate text-footnote text-ink-secondary">{venue.city}</span>
          </span>
          <span className="shrink-0 text-footnote font-bold text-ink-secondary tabular-nums">{km(distance_m)}</span>
        </Link>
      ))}
    </div>
  );
}

/** 还不知道你在哪：用定位（不存坐标到服务器，只存在这个浏览器） */
export function AreaPrompt({ tint = 'sky' }: { tint?: Tint }) {
  const [busy, setBusy] = useState(false);
  function locate() {
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setBusy(false);
        setArea({ lat: p.coords.latitude, lon: p.coords.longitude } satisfies Centre);
      },
      () => {
        setBusy(false);
        toast(t('Location is off. Search an area instead.'), 'error');
      },
      { timeout: 10000 },
    );
  }
  return (
    <div className={`tile grid gap-3 p-4 ${fill[tint]}`}>
      <p className="flex items-center gap-3 text-footnote font-bold">
        <IconTile icon="locate" tint="surface" />
        {t('Show what’s near you. Your location is only used to find courts and games nearby.')}
      </p>
      <span className="flex flex-wrap gap-2">
        <button type="button" onClick={locate} disabled={busy} className="button button-sm button-quiet">{t('Use my location')}</button>
        <Link to="/courts/" className="button button-sm button-quiet">{t('Search an area')}</Link>
      </span>
    </div>
  );
}

// MARK: 没登录时的首页：上面是能玩的羽毛球小游戏，下面是世界各地的球馆。找球友这些功能照样能用，放在后面

function Welcome() {
  return (
    <div className="grid gap-20 pb-4 lg:gap-28">
      <CourtGame>
        <div className="grid gap-2.5">
          <Headline text={t('Play here.\nThen find *your court*.')} size="text-[clamp(1.375rem,6.5vw,1.75rem)] sm:text-[2.5rem] lg:text-[2.875rem]" />
          <p className="text-ink-secondary lg:text-[1.0625rem]">{t('Badminton courts all over the world. Free, no account.')}</p>
        </div>
      </CourtGame>
      <Courts />
      <Regulars />
      <InTheApp />
    </div>
  );
}

const heading = 'text-title text-balance lg:text-[2.5rem]';

/** 世界各地的球馆：地图、搜索、附近的、按国家看 */
function Courts() {
  const world = useWorld();
  const area = useArea();
  // 自己所在的国家排最前，其余按球馆多少排
  const home = navigator.languages?.map((tag) => tag.split('-').at(-1)!.toLowerCase()).find((code) => world?.countries.some((c) => c[0] === code));
  const top = world ? [...world.countries].sort((a, b) => Number(b[0] === home) - Number(a[0] === home) || b[2] - a[2]).slice(0, 12) : undefined;
  const number = (n: number) => n.toLocaleString(currentLocale());
  return (
    <section id="courts" aria-labelledby="courts-title" className="grid scroll-mt-24 gap-8 lg:gap-10">
      <div className="tile relative overflow-hidden rounded-[28px]! bg-sky text-on-accent">
        <div className="grid gap-5 p-5 pb-0 sm:p-8 sm:pb-0 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-end lg:p-10 lg:pb-0">
          <div className="grid gap-1.5">
            <h2 id="courts-title" className={heading}>{t('Where the world plays badminton')}</h2>
            <p className="min-h-6 font-bold">{world && t('{n} courts in {countries} countries', { n: number(world.total), countries: world.countries.length })}</p>
          </div>
          <PlaceSearch />
        </div>
        <div className="py-3 sm:p-6 lg:px-10 lg:pb-10"><WorldMap world={world} /></div>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-2 lg:gap-12">
        <div className="grid gap-4">
          <h3 className="text-title2">{t('Near you')}</h3>
          <NearbyCourts />
          {area && <Link to="/courts/" className="link justify-self-start text-subhead">{t('See all courts nearby')}</Link>}
        </div>
        <div className="grid gap-4">
          <h3 className="text-title2">{t('By country')}</h3>
          <ul className="flex flex-wrap gap-2">
            {top
              ? top.map(([code, path, count]) => (
                <li key={code}>
                  <Link to={inLanguage(path)} className="toggle">
                    {countryName(code)} <span className="text-ink-secondary tabular-nums">{number(count)}</span>
                  </Link>
                </li>
              ))
              : Array.from({ length: 12 }, (_, i) => <li key={i} className="skeleton h-[38px] w-28" />)}
          </ul>
          <Link to="/courts/" className="link justify-self-start text-subhead">{t('All countries')}</Link>
        </div>
      </div>
    </section>
  );
}

type Place = { k: 'city' | 'court'; n: string; s: string; p: string; key?: string };
let places: Promise<Place[]> | undefined;
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const loadPlaces = () =>
  (places ??= fetch('/search.json').then((r) => r.json() as Promise<Place[]>).then((all) => all.map((p) => ({ ...p, key: fold(p.n) }))).catch(() => {
    places = undefined;
    return [];
  }));

/** 搜城市或者球馆名字，选了就过去。目录里没有页面的球馆到数据库里找 */
function PlaceSearch() {
  const [hits, setHits] = useState<Place[]>([]);
  const latest = useRef(0);
  async function search(raw: string) {
    const turn = ++latest.current;
    const q = fold(raw.trim());
    if (q.length < 2) return setHits([]);
    const all = await loadPlaces();
    if (turn !== latest.current) return;
    const local = all.filter((p) => p.key!.includes(q)).sort((a, b) => Number(b.key!.startsWith(q)) - Number(a.key!.startsWith(q)) || (a.k === b.k ? 0 : a.k === 'city' ? -1 : 1)).slice(0, 8);
    setHits(local);
    if (local.length >= 6 || !supabase) return;
    const { data } = await supabase.rpc('search_venues', { q: raw.trim(), lat: null, lng: null, max_results: 8 });
    if (turn !== latest.current) return;
    const more = ((data ?? []) as { id: string; name: string; city: string; lat: number; lon: number }[])
      .filter((v) => !local.some((p) => p.n.startsWith(v.name)))
      .map((v) => ({ k: 'court' as const, n: v.name, s: v.city, p: `/courts/?venue=${encodeURIComponent(v.id)}&at=${v.lat},${v.lon}` }));
    setHits([...local, ...more].slice(0, 8));
  }
  return (
    <Combobox
      label={t('Search a city or court')}
      placeholder={t('Search a city or court')}
      options={hits}
      onQuery={(q) => void search(q)}
      onPick={(place) => navigate(inLanguage(place.p))}
      render={(place) => (
        <span className="flex items-center gap-3">
          <Icon name={place.k === 'city' ? 'building' : 'pin'} className="size-4 text-ink-secondary" />
          <span className="min-w-0">
            <span className="block truncate font-extrabold">{place.n}</span>
            <span className="block truncate text-footnote text-ink-secondary">{place.s}</span>
          </span>
        </span>
      )}
    />
  );
}

/** 球馆名单：把名字写在常去的球馆，看看还有谁在那打 */
function Regulars() {
  const [court, setCourt] = useState<Court | null>(null);
  const { courts } = useMyCourts();
  if (!supabase) return null;
  return (
    <section aria-labelledby="regulars" className="grid items-start gap-8 lg:grid-cols-2 lg:gap-16">
      <div className="grid gap-4">
        <h2 id="regulars" className={heading}>{t('Put your name down where you play')}</h2>
        <p className="max-w-prose text-[1.0625rem] leading-relaxed text-ink-secondary">
          {t('Add your rough level, on as many courts as you like. Others who play there can see it and add you as a friend.')}
        </p>
        <CourtSearch onPick={setCourt} label={t('Search courts by name')} />
      </div>
      <div className="grid gap-6">
        {court ? <CourtList key={court.id} venueId={court.id} venueName={court.name} title={court.name} /> : courts?.length ? <MyCourts title={t('Your courts')} removable /> : <Paper />}
      </div>
    </section>
  );
}

/** 还没选球馆时：一张空白的名单，第一行留给你 */
function Paper() {
  return (
    <div aria-hidden="true" className="sticker grid bg-butter! px-5 pt-3 pb-1 text-on-accent">
      <span className="flex justify-between border-b-2 border-[#17140f] pb-2 text-footnote font-bold"><span>{t('Players')}</span><span>{t('Level')}</span></span>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="flex h-14 items-center gap-4 border-b-2 border-[#17140f]/20 last:border-0">
          <b className="w-4 text-subhead font-black tabular-nums opacity-60">{i + 1}</b>
          {i === 0 && <span className="marker flex-1 rounded-lg! px-3! py-1.5 text-headline">{t('Your name')}</span>}
          {i === 0 && <span className="chip bg-white">?</span>}
        </span>
      ))}
    </div>
  );
}

/** 其余的功能在 App 里：找同实力的球友、约球、记比分。网页上也能用，所以留一个入口 */
function InTheApp() {
  return (
    <section aria-labelledby="in-app" className="sticker grid gap-6 bg-[#17140f]! p-6 text-[#f5f0e6] sm:p-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:p-12">
      <div className="grid gap-5">
        <h2 id="in-app" className={heading}>{t('Need someone to play with?')}</h2>
        <p className="max-w-prose text-[1.0625rem] leading-relaxed opacity-80">{t('Badie finds players at your level near you. Free.')}</p>
        <div className="flex flex-wrap items-center gap-3">
          <GetTheApp className="button button-lg" noteClassName="text-footnote opacity-70" />
          <Link to={signInFirst('/play/')} className="link px-2 py-3 text-subhead">{t('Use it on the web')}</Link>
        </div>
        <div className="max-w-sm"><QuizEntry /></div>
      </div>
      <div className="max-lg:hidden lg:px-10"><CardFan className="lg:scale-110" /></div>
    </section>
  );
}
