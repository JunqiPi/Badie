-- 小游戏的周榜、好友榜、球员名片、最近的比赛，和排位打完“再来一场”。
-- - 周榜：这一周赢来的分加在一起，输了不减，周一零点（UTC）从头来。新来的人也有机会上去
-- - 每周前三名得 600、400、200 点，名字旁边挂一周的奖牌。没有定时任务：谁来看，就顺手把上一周结掉
-- - 名片：点榜上的人能看他的人物、装备、战绩，也能和他的克隆体打。用一串查不回本人的字认人，不把账号编号放出去
-- - 关了“在排行榜显示”的、被封的、互相拉黑的，榜上和名片都看不到

create function public.game_week(p_at timestamptz)
returns date language sql immutable set search_path = '' as $$ select date_trunc('week', p_at at time zone 'utc')::date $$;

create table public.game_weeks (
  week date not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  gained int not null default 0 check (gained >= 0),
  wins int not null default 0,
  -- 到这个分的时间：一样多的，先到的在前
  reached_at timestamptz not null default now(),
  -- 结了以后：第几名（只记前三）、得了多少点
  place smallint check (place between 1 and 3),
  prize int not null default 0,
  primary key (week, user_id)
);
create index game_weeks_board_idx on public.game_weeks (week, gained desc, reached_at);
create index game_weeks_user_idx on public.game_weeks (user_id, week desc);
create table public.game_weeks_closed (week date primary key, closed_at timestamptz not null default now());

alter table public.game_weeks enable row level security;
alter table public.game_weeks_closed enable row level security;
revoke all on public.game_weeks, public.game_weeks_closed from anon, authenticated;
grant all on public.game_weeks, public.game_weeks_closed to service_role;

-- 分数涨了多少就记多少，不管是真人、克隆体还是电脑对手那里赢的
create function public.game_week_add()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.game_weeks as w (week, user_id, gained, wins) values (public.game_week(now()), new.user_id, new.rating - old.rating, 1)
    on conflict (week, user_id) do update set gained = w.gained + excluded.gained, wins = w.wins + 1, reached_at = now();
  return null;
end
$$;
create trigger game_week_add after update of rating on public.game_ladder
  for each row when (new.rating > old.rating) execute function public.game_week_add();

alter table public.game_ladder add column card text generated always as (substr(md5('badie-card-' || user_id::text), 1, 16)) stored;
create unique index game_ladder_card_idx on public.game_ladder (card);

-- 能不能给我看
create function public.game_shown(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not distinct from auth.uid() or (
    exists (select 1 from public.profiles p where p.id = p_user and p.show_on_boards)
    and not exists (select 1 from auth.users u where u.id = p_user and u.banned_until > now())
    and not exists (select 1 from public.blocks k where (k.blocker = auth.uid() and k.blocked = p_user) or (k.blocker = p_user and k.blocked = auth.uid())))
$$;

-- 过完的周都结掉。先占住那一周的那一行，两个人同时来也只结一次
create function public.game_week_close()
returns void language plpgsql security definer set search_path = '' as $$
declare
  w date;
begin
  for w in select distinct x.week from public.game_weeks x where x.week < public.game_week(now())
      and not exists (select 1 from public.game_weeks_closed c where c.week = x.week) order by x.week limit 8 loop
    insert into public.game_weeks_closed (week) values (w) on conflict do nothing;
    continue when not found;
    with top as (
      select x.user_id, row_number() over (order by x.gained desc, x.reached_at)::int as place
      from public.game_weeks x join public.profiles p on p.id = x.user_id and p.show_on_boards
      where x.week = w and x.gained >= 50 and not exists (select 1 from auth.users u where u.id = x.user_id and u.banned_until > now())
      order by x.gained desc, x.reached_at limit 3)
    update public.game_weeks x set place = top.place, prize = case top.place when 1 then 600 when 2 then 400 else 200 end
      from top where x.week = w and x.user_id = top.user_id;
    update public.game_saves s set points = s.points + x.prize from public.game_weeks x where x.week = w and x.prize > 0 and s.user_id = x.user_id;
  end loop;
end
$$;

-- 我现在几级、第几名，这周赢了多少；上周得了奖的带上，网页说一声
create or replace function public.game_standing()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  perform public.game_settle_due();
  perform public.game_week_close();
  return public.game_ladder_json(me) || jsonb_build_object(
    'week', coalesce((select gained from public.game_weeks where user_id = me and week = public.game_week(now())), 0),
    'prize', (select jsonb_build_object('week', week, 'place', place, 'points', prize) from public.game_weeks where user_id = me and week = public.game_week(now()) - 7 and prize > 0));
end
$$;

-- 三张榜：week 这周、all 总榜、friends 球友。前 50 名；我在 50 名以外，另外给我和前后各一位
create function public.game_board(p_kind text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  this date := public.game_week(now());
begin
  if p_kind is null or p_kind not in ('week', 'all', 'friends') then raise exception 'invalid_result' using errcode = '22023'; end if;
  perform public.game_settle_due();
  perform public.game_week_close();
  return (with pool as (
      select l.user_id, l.card, l.rating, coalesce(w.gained, 0) as gained, case p_kind when 'week' then w.gained else l.rating end as score,
        case p_kind when 'week' then w.reached_at else l.updated_at end as since
      from public.game_ladder l left join public.game_weeks w on w.user_id = l.user_id and w.week = this
      where case p_kind when 'week' then w.gained > 0 when 'all' then l.rating > 0
          else me is not null and (l.user_id = me or exists (select 1 from public.friendships f where f.user_a = least(me, l.user_id) and f.user_b = greatest(me, l.user_id))) end
        and public.game_shown(l.user_id)),
    placed as (select *, rank() over (order by score desc)::int as rank, row_number() over (order by score desc, since, user_id) as n from pool),
    shown as (
      select x.n, jsonb_build_object('rank', x.rank, 'name', p.nickname, 'level', public.game_level(x.rating), 'rating', x.rating, 'week', x.gained, 'card', x.card, 'me', x.user_id is not distinct from me,
        'medal', (select place from public.game_weeks g where g.user_id = x.user_id and g.week = this - 7)) as line
      from placed x join public.profiles p on p.id = x.user_id
      where x.n <= 50 or x.n between (select n - 1 from placed where user_id = me) and (select n + 1 from placed where user_id = me))
    select jsonb_build_object('rows', coalesce((select jsonb_agg(line order by n) from shown where n <= 50), '[]'),
      'near', coalesce((select jsonb_agg(line order by n) from shown where n > 50), '[]'),
      'ends', (this + 7)::timestamp at time zone 'utc'));
end
$$;

-- 这一场在他看来是赢是输；作废的是 null
create function public.game_duel_won(d public.game_duels, p_user uuid)
returns boolean language sql immutable set search_path = '' as $$
  select case when d.winner = p_user then true when d.winner is not null then false
    when d.bot and (d.a_change < 0 or (d.a_how = 'done' and d.a_mine < d.a_theirs)) then false end
$$;

-- 名片
create function public.game_card(p_card text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.game_ladder_json(l.user_id) || jsonb_build_object('name', p.nickname, 'me', l.user_id is not distinct from auth.uid(), 'outfit', coalesce(s.outfit, '{}'), 'habit', coalesce(s.habit, '{}'),
    'trained', case when coalesce(s.outfit ->> 'player', 'you') = 'you' then coalesce(s.trained, '{}') else '{}' end,
    'medals', (select count(*) from public.game_weeks w where w.user_id = l.user_id and w.place is not null),
    'form', coalesce((select jsonb_agg(won order by settled_at) from (
        select public.game_duel_won(d, l.user_id) as won, d.settled_at from public.game_duels d
        where (d.a = l.user_id or d.b = l.user_id) and d.settled_at is not null and public.game_duel_won(d, l.user_id) is not null order by d.settled_at desc limit 5) x), '[]'))
  from public.game_ladder l join public.profiles p on p.id = l.user_id left join public.game_saves s on s.user_id = l.user_id
  where l.card = p_card and public.game_shown(l.user_id)
$$;

-- 我最近 20 场排位
create function public.game_history()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', x.settled_at, 'house', x.house, 'clone', x.bot and x.house is null, 'won', x.won,
      'name', (select nickname from public.profiles where id = coalesce(x.clone, case when x.a = me then x.b else x.a end) and x.house is null),
      'mine', case when x.a = me then x.a_mine else x.b_mine end, 'theirs', case when x.a = me then x.a_theirs else x.b_theirs end,
      'change', case when x.a = me then x.a_change else x.b_change end) order by x.settled_at desc)
    from (select d.*, public.game_duel_won(d, me) as won from public.game_duels d
      where (d.a = me or d.b = me) and d.settled_at is not null and public.game_duel_won(d, me) is not null order by d.settled_at desc limit 20) x), '[]');
end
$$;

-- 再来一场：两边都点了，就开新的一场，换另一个人开房间、先发球。网页每隔一会儿来问一次，10 秒没来问的当作不打了
alter table public.game_duels
  add column a_again timestamptz,
  add column b_again timestamptz,
  add column next uuid references public.game_duels (id) on delete set null;

create function public.game_again(p_duel uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  d public.game_duels;
  n public.game_duels;
  other uuid;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into d from public.game_duels where id = p_duel and not bot and me in (a, b) and created_at > now() - interval '1 hour' for update;
  other := case when d.a = me then d.b else d.a end;
  if d.id is null or (case when d.a = me then d.a_how else d.b_how end) is null
     or exists (select 1 from public.blocks k where (k.blocker = me and k.blocked = other) or (k.blocker = other and k.blocked = me)) then
    raise exception 'not_found' using errcode = '22023';
  end if;
  if d.next is not null then
    select * into n from public.game_duels where id = d.next and created_at > now() - interval '20 seconds';
    if n.id is null then raise exception 'not_found' using errcode = '22023'; end if;
  elsif (case when d.a = me then d.b_again else d.a_again end) > now() - interval '10 seconds' then
    insert into public.game_duels (room, a, b) values (
      (select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + get_byte(x.b, i) % 31, 1), '') from (select extensions.gen_random_bytes(8) b) x, generate_series(0, 7) i), d.b, d.a) returning * into n;
    update public.game_duels set next = n.id where id = d.id;
    delete from public.game_queue where user_id in (me, other);
  else
    update public.game_duels set a_again = case when a = me then now() else a_again end, b_again = case when b = me then now() else b_again end where id = d.id;
    return jsonb_build_object('waiting', true);
  end if;
  return jsonb_build_object('duel', n.id, 'room', n.room, 'host', n.a = me, 'name', (select nickname from public.profiles where id = other), 'theirs', public.game_ladder_json(other));
end
$$;

revoke execute on function public.game_week(timestamptz), public.game_week_add(), public.game_shown(uuid), public.game_week_close(), public.game_board(text), public.game_duel_won(public.game_duels, uuid),
  public.game_card(text), public.game_history(), public.game_again(uuid) from public, anon, authenticated;
grant execute on function public.game_board(text), public.game_card(text) to anon, authenticated;
grant execute on function public.game_history(), public.game_again(uuid) to authenticated;
