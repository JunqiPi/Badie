-- 首页的羽毛球小游戏：点数、买到的球员和装备、打到第几级，存在账号里。
-- - 点数只靠打球挣，不卖钱。价钱和每场最多挣多少在这里定，网页报上来的只能少、不能多
-- - 比赛是在网页里打的，服务器看不到过程，防不住存心作弊的人，只限制速度：
--   两场之间至少隔 20 秒，一天最多挣 4000 点。点数换不成钱，联机时双方能力拉平，作弊也占不到别人便宜
-- - 没登录时攒的点数，第一次登录时带过来，最多 600 点
-- - 花钱只能买外观包（pack 的那几件，见 20270103000000_game_pack.sql）：只有样子，不加能力，也不给点数
-- - 自己的那个人从新手练起：每一项用点数加，越往上越贵，最多 90

create table public.game_items (
  id text primary key check (id ~ '^(player|racket|shoes|shirt|win):[a-z-]+$'),
  -- 多少点；外观包里的没有点数价
  price int check (price > 0),
  pack boolean not null default false,
  check (pack = (price is null))
);
insert into public.game_items (id, price) values
  ('player:nok', 400),
  ('player:min-jun', 600),
  ('player:priya', 800),
  ('player:kai', 2200),
  ('player:miao', 2400),
  ('player:yang', 2600),
  ('player:kirito', 6000),
  ('player:cheng', 6200),
  ('player:wayne', 6500),
  ('player:anders', 6800),
  ('player:zack', 6800),
  ('player:li', 7200),
  ('racket:hammer', 500),
  ('racket:feather', 500),
  ('racket:needle', 500),
  ('racket:whip', 500),
  ('shoes:grip', 400),
  ('shoes:cushion', 400),
  ('shoes:spring', 400),
  ('shirt:sash', 150),
  ('shirt:sky', 150),
  ('shirt:orange', 150),
  ('shirt:halves', 150),
  ('shirt:mint', 150),
  ('shirt:sunset', 150),
  ('shirt:lavender', 150),
  ('shirt:jade', 150),
  ('shirt:bee', 150),
  ('shirt:ink', 150),
  ('win:dino', 150),
  ('win:strut', 150);
insert into public.game_items (id, pack) values
  ('racket:gold', true),
  ('racket:candy', true),
  ('shoes:berry', true),
  ('shirt:tiger', true),
  ('shirt:koi', true),
  ('shirt:stars', true);

create table public.game_saves (
  user_id uuid primary key references auth.users (id) on delete cascade,
  points int not null default 0 check (points >= 0),
  owned text[] not null default '{}',
  -- 自己的人每一项加了多少，比如 {"speed": 6}
  trained jsonb not null default '{}',
  outfit jsonb not null default '{}',
  -- 打得到的最高一级对手；9 级以后是世界巡回赛
  open_level smallint not null default 1 check (open_level between 1 and 15),
  beaten smallint[] not null default '{}',
  earned_on date,
  earned_today int not null default 0,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.game_items enable row level security;
alter table public.game_saves enable row level security;
-- 客户端对这两张表没有任何权限，全部走下面的函数
revoke all on public.game_items, public.game_saves from anon, authenticated;
grant all on public.game_items, public.game_saves to service_role;

create function public.game_save_json(s public.game_saves)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('points', s.points, 'owned', to_jsonb(s.owned), 'trained', s.trained, 'outfit', s.outfit, 'open', s.open_level, 'beaten', to_jsonb(s.beaten))
$$;

-- 打开游戏：没有存档就建一份，把没登录时的进度带过来；有存档就把打到更高的等级并进去
create function public.game_open(p_points int default 0, p_open int default 1, p_beaten int[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.game_saves;
  lvl int := least(greatest(coalesce(p_open, 1), 1), 15);
  won smallint[] := coalesce((select array_agg(distinct x::smallint order by x::smallint) from unnest(p_beaten[1:15]) x where x between 1 and 15), '{}');
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  insert into public.game_saves (user_id, points, open_level, beaten)
    values (me, least(greatest(coalesce(p_points, 0), 0), 600), lvl, won)
    on conflict (user_id) do nothing;
  update public.game_saves g
    set open_level = greatest(g.open_level, lvl),
        beaten = (select coalesce(array_agg(distinct x order by x), '{}') from unnest(g.beaten || won) x)
    where g.user_id = me returning * into s;
  return public.game_save_json(s);
end
$$;

-- 打完一场。算法和网页的 earned()（src/game/kit.ts）一样，这里取以弱胜强时的上限
create function public.game_finish(p_level int, p_mine int, p_theirs int, p_target int, p_points int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.game_saves;
  today date := (now() at time zone 'utc')::date;
  most int;
  got int;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if p_target is null or p_target not in (5, 11, 21) or p_level is null or p_level not between 1 and 15
     or p_mine is null or p_mine not between 0 and 30 or p_theirs is null or p_theirs not between 0 and 30
     or greatest(p_mine, p_theirs) < p_target or p_mine = p_theirs then
    raise exception 'invalid_result' using errcode = '22023';
  end if;
  perform public.game_open();
  select * into s from public.game_saves where user_id = me for update;
  most := ceil((p_mine * 3 + case when p_mine > p_theirs then (20 + p_level * 12) * power(p_target / 11.0, 0.8) else 0 end) * 1.6);
  got := least(greatest(coalesce(p_points, 0), 0), most);
  if s.finished_at > now() - interval '20 seconds' then got := 0; end if;
  got := least(got, 4000 - case when s.earned_on = today then s.earned_today else 0 end);
  update public.game_saves g
    set points = g.points + got,
        earned_today = case when g.earned_on = today then g.earned_today else 0 end + got,
        earned_on = today,
        finished_at = now()
    where g.user_id = me returning * into s;
  return public.game_save_json(s);
end
$$;

create function public.game_buy(p_item text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.game_saves;
  cost int := (select price from public.game_items where id = p_item and not pack);
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if cost is null then raise exception 'unknown_item' using errcode = '22023'; end if;
  perform public.game_open();
  select * into s from public.game_saves where user_id = me for update;
  if p_item = any (s.owned) then return public.game_save_json(s); end if;
  if s.points < cost then raise exception 'not_enough_points' using errcode = '22023'; end if;
  update public.game_saves g set points = g.points - cost, owned = g.owned || p_item where g.user_id = me returning * into s;
  return public.game_save_json(s);
end
$$;

-- 加点：p_add 是这次每一项加多少。底子、上限、价钱和网页的 roster.ts、trainCost() 一样
create function public.game_train(p_add jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.game_saves;
  start constant jsonb := '{"power": 50, "speed": 52, "stamina": 52, "touch": 50, "defence": 50, "craft": 44, "jump": 44}'::jsonb;
  k text;
  had int;
  more int;
  cost int := 0;
  grown jsonb;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if jsonb_typeof(p_add) is distinct from 'object' then raise exception 'invalid_training' using errcode = '22023'; end if;
  perform public.game_open();
  select * into s from public.game_saves where user_id = me for update;
  grown := s.trained;
  for k in select jsonb_object_keys(p_add) loop
    if not start ? k or (p_add ->> k) !~ '^[0-9]{1,2}$' then raise exception 'invalid_training' using errcode = '22023'; end if;
    more := (p_add ->> k)::int;
    had := coalesce((s.trained ->> k)::int, 0);
    if (start ->> k)::int + had + more > 90 then raise exception 'invalid_training' using errcode = '22023'; end if;
    cost := cost + coalesce((select sum(case when n < 60 then 10 when n < 70 then 20 when n < 80 then 40 else 80 end)
      from generate_series((start ->> k)::int + had, (start ->> k)::int + had + more - 1) n), 0);
    grown := grown || jsonb_build_object(k, had + more);
  end loop;
  if s.points < cost then raise exception 'not_enough_points' using errcode = '22023'; end if;
  update public.game_saves g set points = g.points - cost, trained = grown where g.user_id = me returning * into s;
  return public.game_save_json(s);
end
$$;

-- 换装：没买过、要花钱的穿不上（不要钱的不在价目表里）。face 是捏的脸，一串数字（src/game/features.ts）
create function public.game_wear(p_outfit jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.game_saves;
  clean jsonb;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  perform public.game_open();
  select * into s from public.game_saves where user_id = me for update;
  select coalesce(jsonb_object_agg(k, p_outfit ->> k), '{}') into clean
    from unnest(array['player', 'racket', 'shoes', 'shirt', 'win']) k
    where p_outfit ->> k ~ '^[a-z-]{1,20}$'
      and (k || ':' || (p_outfit ->> k) = any (s.owned)
        or not exists (select 1 from public.game_items i where i.id = k || ':' || (p_outfit ->> k) and not (i.pack and 'pack:style' = any (s.owned))));
  if p_outfit ->> 'face' ~ '^[0-9]{1,2}([.][0-9]{1,2}){6}$' then clean := clean || jsonb_build_object('face', p_outfit ->> 'face'); end if;
  update public.game_saves g set outfit = clean where g.user_id = me returning * into s;
  return public.game_save_json(s);
end
$$;

revoke execute on function public.game_save_json(public.game_saves), public.game_open(int, int, int[]), public.game_finish(int, int, int, int, int),
  public.game_buy(text), public.game_train(jsonb), public.game_wear(jsonb) from public, anon, authenticated;
grant execute on function public.game_open(int, int, int[]), public.game_finish(int, int, int, int, int), public.game_buy(text), public.game_train(jsonb), public.game_wear(jsonb) to authenticated;
