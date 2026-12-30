-- 小游戏的每日任务、七天奖励、四周一季的奖励路、抽奖。规则写在 docs/daily-season-draw.md。
-- 数字和 Unity 版的 Rules/Daily.cs、Season.cs、Draw.cs 一样，Tools/DailyCheck 会比对。
-- - 该得什么全在这里算：领取（game_claim）不收参数，抽奖（game_draw）只收抽几次
-- - 抽奖券只能打出来：任务全清、七天奖励、奖励路、升级。不能用点数换，也不卖
-- - 每抽一次都记在 game_draws 里，不删
-- - 打完一场报 game_tally：一场只认一次（跟着 game_finish 记的时间走），数字有上限。
--   和点数一样防不住存心作弊的人，但一天能得的就这么多：任务三个、比赛的赛季分 100
-- - 没登录时攒的，第一次登录带过来一次，最多 5 张券、6 格奖励路

-- 奖池：0 普通、1 稀有、2 史诗、3 传说。球拍按 Kit.cs 的 Grade；球衣、球鞋、庆祝按价钱
create table public.game_draw_pool (
  id text primary key references public.game_items (id) on delete cascade,
  grade smallint not null check (grade between 0 and 3)
);
insert into public.game_draw_pool (id, grade)
  select v.id, v.grade from (values
    ('racket:hammer', 0),
    ('racket:feather', 0),
    ('racket:needle', 0),
    ('racket:whip', 0),
    ('racket:gold', 0),
    ('racket:candy', 0),
    ('racket:comet', 1),
    ('racket:bamboo', 1),
    ('racket:brick', 1),
    ('racket:retro', 1),
    ('racket:tabby', 1),
    ('racket:viper', 1),
    ('racket:neon', 1),
    ('racket:disco', 2),
    ('racket:blossom', 2),
    ('racket:anvil', 2),
    ('racket:dart', 2),
    ('racket:quill', 2),
    ('racket:glacier', 2),
    ('racket:galaxy', 3),
    ('racket:storm', 3),
    ('racket:jade', 3),
    ('racket:phoenix', 3),
    ('shirt:sash', 0),
    ('shirt:sky', 0),
    ('shirt:orange', 0),
    ('shirt:halves', 0),
    ('shirt:mint', 0),
    ('shirt:sunset', 0),
    ('shirt:lavender', 0),
    ('shirt:jade', 0),
    ('shirt:bee', 0),
    ('shirt:ink', 0),
    ('shirt:tiger', 1),
    ('shirt:koi', 1),
    ('shirt:stars', 1),
    ('shoes:grip', 1),
    ('shoes:cushion', 1),
    ('shoes:spring', 1),
    ('shoes:berry', 1),
    ('win:dino', 1),
    ('win:strut', 1)
  ) v (id, grade) join public.game_items i on i.id = v.id;

create table public.game_daily (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- 这三个任务是哪一天的（世界时）、哪一季的
  day date not null,
  season int not null,
  quests text[] not null,
  have int[] not null default '{0,0,0}',
  -- 做完了、已经记进待领的
  taken boolean[] not null default '{f,f,f}',
  cleared boolean not null default false,
  played boolean not null default false,
  stamped boolean not null default false,
  -- 七天奖励走到第几格
  week int not null default 0 check (week between 0 and 6),
  -- 赛季分；今天打比赛已经得了多少；奖励路记到第几格
  xp int not null default 0 check (xp >= 0),
  xp_today int not null default 0,
  road int not null default 0 check (road between 0 and 30),
  -- 升级的券给到第几级了
  level int not null default 1 check (level between 1 and 9),
  -- 待领：换日、换季不丢
  points int not null default 0 check (points >= 0),
  coupons int not null default 0 check (coupons >= 0),
  gifts text[] not null default '{}',
  tickets int not null default 0 check (tickets >= 0),
  -- 一共抽过几次；离上一次史诗、传说抽了几次
  draws int not null default 0,
  epic int not null default 0,
  legend int not null default 0,
  -- 最后数过的那一场、那一次训练
  tallied_at timestamptz,
  drilled_at timestamptz
);
create table public.game_draws (
  user_id uuid not null references auth.users (id) on delete cascade,
  n int not null,
  grade smallint not null,
  -- 空的 = 这一档都有了，给的是点数
  item text,
  points int not null default 0,
  at timestamptz not null default now(),
  primary key (user_id, n)
);
alter table public.game_draw_pool enable row level security;
alter table public.game_daily enable row level security;
alter table public.game_draws enable row level security;
revoke all on public.game_draw_pool, public.game_daily, public.game_draws from anon, authenticated;
grant all on public.game_draw_pool, public.game_daily, public.game_draws to service_role;

-- ———— 日子

-- 第几天：2026-12-28 是第 0 天，也是第一季第一天（星期一）
create function public.game_day(p_day date)
returns int language sql immutable set search_path = '' as $$ select p_day - date '2026-12-28' $$;

create function public.game_season(p_day date)
returns int language sql immutable set search_path = '' as $$ select floor(public.game_day(p_day) / 28.0)::int + 1 $$;

-- 双倍赛季分：世界时星期五中午到星期一中午，哪个时区的周六周日都在里面
create function public.game_weekend(p_at timestamptz)
returns boolean language sql immutable set search_path = '' as $$
  select extract(isodow from (p_at at time zone 'utc') - interval '12 hours') in (5, 6, 7)
$$;

-- 这一天的三个任务，大家都一样
create function public.game_day_quests(p_day int)
returns text[] language plpgsql immutable set search_path = '' as $$
declare
  a constant text[] := array['win:1', 'play:2', 'win:2', 'play:3'];
  b constant text[] := array['smash:3', 'rally:12', 'net:3', 'points:15', 'smash:5'];
  c constant text[] := array['drill:1', 'online:1'];
begin
  return '{}'::text[] || a[1 + (p_day % 4 + 4) % 4] || b[1 + (p_day % 5 + 5) % 5] || c[1 + (p_day % 2 + 2) % 2];
end
$$;

-- 奖励路上每季换的四样：第 5 格普通球衣、15 格庆祝、25 格稀有球衣、30 格史诗球拍。按名字排好轮着来；没有就是空
create function public.game_season_item(p_season int, p_tier int)
returns text language sql stable set search_path = '' as $$
  with pool as (
    select p.id, row_number() over (order by p.id collate "C") - 1 as at, count(*) over () as many
    from public.game_draw_pool p
    where p.id like case p_tier when 15 then 'win:%' when 30 then 'racket:%' else 'shirt:%' end
      and p.grade = case p_tier when 5 then 0 when 30 then 2 else 1 end
  )
  select id from pool where at = (p_season - 1) % many
$$;

-- ———— 记账。这几个只给下面的函数用

-- 某一样数了 n：做完一个任务给赛季分
create function public.game_daily_count(d public.game_daily, p_kind text, p_n int, p_twice int)
returns public.game_daily language plpgsql immutable set search_path = '' as $$
declare
  quest_xp constant int := 30;
  goal int;
begin
  for i in 1 .. 3 loop
    goal := split_part(d.quests[i], ':', 2)::int;
    continue when split_part(d.quests[i], ':', 1) <> p_kind or d.have[i] >= goal;
    -- 回合数的是最长的一个，不往上加
    d.have[i] := least(goal, case when p_kind = 'rally' then greatest(d.have[i], p_n) else d.have[i] + p_n end);
    if d.have[i] >= goal then d.xp := d.xp + quest_xp * p_twice; end if;
  end loop;
  return d;
end
$$;

-- 该得的都记进待领
create function public.game_daily_settle(d public.game_daily, p_level int)
returns public.game_daily language plpgsql stable set search_path = '' as $$
declare
  quest_points constant int := 30;
  full_tickets constant int := 1;
  week_points constant int[] := '{30, 30, 0, 40, 40, 50, 0}'::int[];
  week_tickets constant int[] := '{0, 0, 1, 0, 0, 0, 2}'::int[];
  -- 正数是点数，负数是几张券，0 是东西
  road constant int[] := '{-1, 30, 30, -1, 0, 40, 40, -1, 40, -2, 50, 50, -1, 50, 0, 60, 60, -1, 60, -2, 70, 70, -1, 70, 0, 80, 80, -1, 100, 0}'::int[];
  whole boolean := true;
  gift text;
begin
  for i in 1 .. 3 loop
    if d.have[i] < split_part(d.quests[i], ':', 2)::int then
      whole := false;
    elsif not d.taken[i] then
      d.taken[i] := true;
      d.points := d.points + quest_points;
    end if;
  end loop;
  if whole and not d.cleared then
    d.cleared := true;
    d.coupons := d.coupons + full_tickets;
  end if;
  if d.played and not d.stamped then
    d.stamped := true;
    d.points := d.points + week_points[d.week + 1];
    d.coupons := d.coupons + week_tickets[d.week + 1];
    d.week := (d.week + 1) % 7;
  end if;
  while d.road < least(30, d.xp / 100) loop
    d.road := d.road + 1;
    if road[d.road] > 0 then
      d.points := d.points + road[d.road];
    elsif road[d.road] < 0 then
      d.coupons := d.coupons - road[d.road];
    else
      gift := public.game_season_item(d.season, d.road);
      -- 那一档还没有东西：给点数
      if gift is null then d.points := d.points + 1000; else d.gifts := d.gifts || gift; end if;
    end if;
  end loop;
  if least(9, p_level) > d.level then
    d.coupons := d.coupons + least(9, p_level) - d.level;
    d.level := least(9, p_level);
  end if;
  return d;
end
$$;

create function public.game_daily_keep(d public.game_daily)
returns void language sql set search_path = '' as $$
  update public.game_daily g set day = d.day, season = d.season, quests = d.quests, have = d.have, taken = d.taken, cleared = d.cleared, played = d.played, stamped = d.stamped,
    week = d.week, xp = d.xp, xp_today = d.xp_today, road = d.road, level = d.level, points = d.points, coupons = d.coupons, gifts = d.gifts, tickets = d.tickets,
    draws = d.draws, epic = d.epic, legend = d.legend, tallied_at = d.tallied_at, drilled_at = d.drilled_at
  where g.user_id = d.user_id
$$;

-- 历史最高打到第几级
create function public.game_reach(p_user uuid)
returns int language sql stable set search_path = '' as $$
  select coalesce((select public.game_level(l.peak) from public.game_ladder l where l.user_id = p_user), 1)
$$;

create function public.game_daily_json(d public.game_daily)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('day', public.game_day(d.day), 'season', d.season, 'quests', to_jsonb(d.quests), 'have', to_jsonb(d.have), 'taken', to_jsonb(d.taken),
    'full', d.cleared, 'played', d.played, 'stamped', d.stamped, 'week', d.week, 'xp', d.xp, 'today', d.xp_today, 'road', d.road, 'level', d.level, 'reach', public.game_reach(d.user_id),
    'points', d.points, 'coupons', d.coupons, 'gifts', to_jsonb(d.gifts), 'tickets', d.tickets, 'draws', d.draws, 'epic', d.epic, 'legend', d.legend)
$$;

-- 翻到今天，锁住这一行。先锁 game_saves 再锁 game_daily，几个函数都是这个顺序
create function public.game_daily_roll(p_user uuid)
returns public.game_daily language plpgsql set search_path = '' as $$
declare
  today constant date := (now() at time zone 'utc')::date;
  s public.game_saves;
  d public.game_daily;
begin
  select * into s from public.game_saves where user_id = p_user for update;
  insert into public.game_daily (user_id, day, season, quests) values (p_user, today, public.game_season(today), public.game_day_quests(public.game_day(today)))
    on conflict (user_id) do nothing;
  select * into d from public.game_daily where user_id = p_user for update;
  -- 练过的那一次算在练的那天
  if s.drilled_at > coalesce(d.drilled_at, '-infinity') and (s.drilled_at at time zone 'utc')::date = d.day then
    d := public.game_daily_count(d, 'drill', 1, case when public.game_weekend(s.drilled_at) then 2 else 1 end);
    d.played := true;
    d.drilled_at := s.drilled_at;
  end if;
  if d.day < today then
    d := public.game_daily_settle(d, public.game_reach(p_user));
    d.day := today;
    d.quests := public.game_day_quests(public.game_day(today));
    d.have := '{0,0,0}';
    d.taken := '{f,f,f}';
    d.cleared := false;
    d.played := false;
    d.stamped := false;
    d.xp_today := 0;
    if d.season <> public.game_season(today) then
      d.season := public.game_season(today);
      d.xp := 0;
      d.road := 0;
    end if;
    if s.drilled_at > coalesce(d.drilled_at, '-infinity') and (s.drilled_at at time zone 'utc')::date = today then
      d := public.game_daily_count(d, 'drill', 1, case when public.game_weekend(s.drilled_at) then 2 else 1 end);
      d.played := true;
      d.drilled_at := s.drilled_at;
    end if;
  end if;
  perform public.game_daily_keep(d);
  return d;
end
$$;

-- ———— 手机叫得到的四个

-- 今天的任务、奖励路走到哪、有几张券。p_from：没登录时攒的，只在这个账号还没有账的时候收一次
create function public.game_today(p_from jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  d public.game_daily;
  fresh boolean;
  goal int;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if p_from is not null and jsonb_typeof(p_from) <> 'object' then raise exception 'invalid_daily' using errcode = '22023'; end if;
  perform public.game_open();
  fresh := not exists (select 1 from public.game_daily where user_id = me);
  d := public.game_daily_roll(me);
  if fresh and p_from is not null then
    begin
      d.tickets := greatest(0, least(5, coalesce((p_from ->> 'tickets')::int, 0) + coalesce((p_from ->> 'coupons')::int, 0)));
      d.points := greatest(0, least(200, coalesce((p_from ->> 'points')::int, 0)));
      d.week := greatest(0, least(6, coalesce((p_from ->> 'week')::int, 0)));
      d.level := greatest(1, least(9, coalesce((p_from ->> 'level')::int, 1)));
      if (p_from ->> 'season')::int = d.season then
        d.xp := greatest(0, least(699, coalesce((p_from ->> 'xp')::int, 0)));
        d.road := greatest(0, least(d.xp / 100, coalesce((p_from ->> 'road')::int, 0)));
        -- 东西要登录了才给：走过的格子上的那几样进待领
        d.gifts := array(select i from generate_series(1, d.road) t, public.game_season_item(d.season, t) i where t in (5, 15, 25, 30) and i is not null);
      end if;
      if (p_from ->> 'day')::int = public.game_day(d.day) then
        for i in 1 .. 3 loop
          goal := split_part(d.quests[i], ':', 2)::int;
          -- 没登录的人没有联机任务，做的是训练
          continue when coalesce(p_from -> 'quests' ->> (i - 1), '') <> d.quests[i];
          d.have[i] := greatest(d.have[i], least(goal, coalesce((p_from -> 'have' ->> (i - 1))::int, 0)));
          d.taken[i] := d.have[i] >= goal and coalesce((p_from -> 'taken' ->> (i - 1))::boolean, false);
        end loop;
        d.cleared := coalesce((p_from ->> 'full')::boolean, false);
        d.played := coalesce((p_from ->> 'played')::boolean, false);
        d.stamped := coalesce((p_from ->> 'stamped')::boolean, false);
        d.xp_today := greatest(0, least(100, coalesce((p_from ->> 'today')::int, 0)));
      end if;
    exception when data_exception then
      raise exception 'invalid_daily' using errcode = '22023';
    end;
    perform public.game_daily_keep(d);
  end if;
  return jsonb_build_object('daily', public.game_daily_json(d));
end
$$;

-- 打完一场：紧跟着 game_finish 报。那一场数过了就不再数，两场之间和 game_finish 一样至少隔 20 秒
create function public.game_tally(p_mine int, p_theirs int, p_target int, p_smashes int, p_nets int, p_rally int, p_online boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  play_xp constant int := 12;
  win_xp constant int := 8;
  day_xp constant int := 100;
  me uuid := auth.uid();
  played timestamptz;
  d public.game_daily;
  twice int;
  smashes int;
  got int;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if p_target is null or p_target not in (5, 11, 21) or p_mine is null or p_mine not between 0 and 30 or p_theirs is null or p_theirs not between 0 and 30 or p_mine = p_theirs
     or p_smashes is null or p_nets is null or p_rally is null then
    raise exception 'invalid_result' using errcode = '22023';
  end if;
  perform public.game_open();
  d := public.game_daily_roll(me);
  select finished_at into played from public.game_saves where user_id = me;
  -- 前一天打的、今天才报上来的，算今天的
  if played is null or played < d.tallied_at + interval '20 seconds' then return jsonb_build_object('daily', public.game_daily_json(d)); end if;
  twice := case when public.game_weekend(played) then 2 else 1 end;
  d.tallied_at := played;
  d.played := true;
  smashes := greatest(0, least(p_mine, p_smashes));
  d := public.game_daily_count(d, 'play', 1, twice);
  if p_mine > p_theirs then d := public.game_daily_count(d, 'win', 1, twice); end if;
  -- 联机的：真的有这么一场
  if p_online and exists (select 1 from public.game_duels g where me in (g.a, g.b) and g.created_at > now() - interval '2 hours') then
    d := public.game_daily_count(d, 'online', 1, twice);
  end if;
  d := public.game_daily_count(d, 'points', p_mine, twice);
  d := public.game_daily_count(d, 'smash', smashes, twice);
  d := public.game_daily_count(d, 'net', greatest(0, least(p_mine - smashes, p_nets)), twice);
  d := public.game_daily_count(d, 'rally', greatest(0, least(200, p_rally)), twice);
  got := least(day_xp - d.xp_today, (play_xp + case when p_mine > p_theirs then win_xp else 0 end) * case p_target when 5 then 1 when 11 then 2 else 4 end / 2);
  d.xp_today := d.xp_today + got;
  d.xp := d.xp + got * twice;
  perform public.game_daily_keep(d);
  return jsonb_build_object('daily', public.game_daily_json(d));
end
$$;

-- 领取：做完的、走到的、待领的一次全给。已经有的东西折成一半价钱的点数
create function public.game_claim()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.game_saves;
  d public.game_daily;
  gift text;
  items text[] := '{}'::text[];
  got jsonb;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  perform public.game_open();
  d := public.game_daily_settle(public.game_daily_roll(me), public.game_reach(me));
  select * into s from public.game_saves where user_id = me;
  foreach gift in array d.gifts loop
    if gift = any (s.owned) or gift = any (items) then
      d.points := d.points + coalesce((select i.price / 2 from public.game_items i where i.id = gift), 0);
    else
      items := items || gift;
    end if;
  end loop;
  if d.points > 0 or cardinality(items) > 0 then
    update public.game_saves g set points = g.points + d.points, owned = g.owned || items where g.user_id = me returning * into s;
  end if;
  d.tickets := d.tickets + d.coupons;
  got := jsonb_build_object('points', d.points, 'tickets', d.coupons, 'items', to_jsonb(items));
  d.points := 0;
  d.coupons := 0;
  d.gifts := '{}';
  perform public.game_daily_keep(d);
  return jsonb_build_object('save', public.game_save_json(s), 'daily', public.game_daily_json(d), 'got', got);
end
$$;

-- 抽一次、抽十次。p_seen：手机知道的一共抽过几次。对不上就是上一次抽了但没收到回答，把那几样再说一遍，不再抽
create function public.game_draw(p_count int, p_seen int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  -- 普通、稀有、史诗、传说，万分之几
  odds constant int[] := '{6000, 3000, 850, 150}'::int[];
  -- 这一档都有了，折成多少点数
  spare constant int[] := '{30, 80, 300, 1500}'::int[];
  epic_by constant int := 10;
  legend_by constant int := 60;
  me uuid := auth.uid();
  s public.game_saves;
  d public.game_daily;
  u double precision;
  g int;
  what text;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if p_count is null or p_count not in (1, 10) or p_seen is null or p_seen < 0 then raise exception 'invalid_draw' using errcode = '22023'; end if;
  perform public.game_open();
  d := public.game_daily_roll(me);
  select * into s from public.game_saves where user_id = me;
  if p_seen >= d.draws then
    if d.tickets < p_count then raise exception 'not_enough_tickets' using errcode = '22023'; end if;
    p_seen := d.draws;
    for i in 1 .. p_count loop
      d.tickets := d.tickets - 1;
      d.draws := d.draws + 1;
      d.epic := d.epic + 1;
      d.legend := d.legend + 1;
      u := random();
      g := case
        when d.legend >= legend_by then 3
        -- 保底那一抽只在史诗和传说里分，比例不变
        when d.epic >= epic_by then case when u * (odds[3] + odds[4]) < odds[4] then 3 else 2 end
        when u * 10000 < odds[4] then 3
        when u * 10000 < odds[4] + odds[3] then 2
        when u * 10000 < odds[4] + odds[3] + odds[2] then 1
        else 0 end;
      if g >= 2 then d.epic := 0; end if;
      if g = 3 then d.legend := 0; end if;
      -- 这一档里还没有的，每样机会一样
      select p.id into what from public.game_draw_pool p where p.grade = g and p.id <> all (s.owned) order by random() limit 1;
      if what is null then
        s.points := s.points + spare[g + 1];
      else
        s.owned := s.owned || what;
      end if;
      insert into public.game_draws (user_id, n, grade, item, points) values (me, d.draws, g, what, case when what is null then spare[g + 1] else 0 end);
    end loop;
    update public.game_saves x set points = s.points, owned = s.owned where x.user_id = me returning * into s;
    perform public.game_daily_keep(d);
  end if;
  return jsonb_build_object('save', public.game_save_json(s), 'daily', public.game_daily_json(d),
    'drops', (select coalesce(jsonb_agg(jsonb_build_object('item', coalesce(r.item, ''), 'grade', r.grade, 'points', r.points) order by r.n), '[]')
      from public.game_draws r where r.user_id = me and r.n > p_seen and r.n <= p_seen + 10));
end
$$;

revoke execute on function public.game_day(date), public.game_season(date), public.game_weekend(timestamptz), public.game_day_quests(int), public.game_season_item(int, int),
  public.game_daily_count(public.game_daily, text, int, int), public.game_daily_settle(public.game_daily, int), public.game_daily_keep(public.game_daily), public.game_reach(uuid),
  public.game_daily_json(public.game_daily), public.game_daily_roll(uuid), public.game_today(jsonb), public.game_tally(int, int, int, int, int, int, boolean),
  public.game_claim(), public.game_draw(int, int) from public, anon, authenticated;
grant execute on function public.game_today(jsonb), public.game_tally(int, int, int, int, int, int, boolean), public.game_claim(), public.game_draw(int, int) to authenticated;
