-- 小游戏的排位：分数、一到九级、排行榜，和随机找人对战。
-- - 100 分一级，9 级从 800 分起，往上不封顶。双方能力拉平，拼的是手上的功夫
-- - 跟电脑打也能升，最高升到 5 级（400 分），只加不减；再往上要赢真人
-- - 真人对战：两边打完各报一次比分，对得上才算。自己认输（报的是输、或者中途走了）马上算；
--   说自己赢了、对方走了的，等对方一分钟，没有异议才算；两边说的不一样就作废。配上不到 25 秒就散了的不算
-- - 同两个人一天最多算 5 场，防互相送分
-- 没有定时任务：谁来看分数、找对手、看排行，就顺手把到时间的结掉

create table public.game_ladder (
  user_id uuid primary key references auth.users (id) on delete cascade,
  rating int not null default 0 check (rating >= 0),
  peak int not null default 0,
  wins int not null default 0,
  losses int not null default 0,
  updated_at timestamptz not null default now()
);
create index game_ladder_rating_idx on public.game_ladder (rating desc, updated_at);

create table public.game_queue (
  user_id uuid primary key references auth.users (id) on delete cascade,
  rating int not null,
  joined_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);

create table public.game_duels (
  id uuid primary key default gen_random_uuid(),
  room text not null unique check (room ~ '^[a-z2-9]{8}$'),
  a uuid not null references auth.users (id) on delete cascade,
  b uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- 各人报的：done 打完了，they_left 对方走了，i_left 我走了；分数是自己几分、对方几分
  a_how text check (a_how in ('done', 'they_left', 'i_left')),
  a_mine smallint, a_theirs smallint, a_at timestamptz,
  b_how text check (b_how in ('done', 'they_left', 'i_left')),
  b_mine smallint, b_theirs smallint, b_at timestamptz,
  settled_at timestamptz,
  -- 作废的没有赢家
  winner uuid,
  a_change int not null default 0,
  b_change int not null default 0,
  check (a <> b)
);
create index game_duels_a_idx on public.game_duels (a, created_at desc);
create index game_duels_b_idx on public.game_duels (b, created_at desc);
create index game_duels_open_idx on public.game_duels (created_at) where settled_at is null;

alter table public.game_ladder enable row level security;
alter table public.game_queue enable row level security;
alter table public.game_duels enable row level security;
revoke all on public.game_ladder, public.game_queue, public.game_duels from anon, authenticated;
grant all on public.game_ladder, public.game_queue, public.game_duels to service_role;

create function public.game_level(p_rating int)
returns int language sql immutable set search_path = '' as $$ select least(9, 1 + p_rating / 100) $$;

-- 赢了加多少：对手越强加得越多，5 到 40
create function public.game_gain(p_winner int, p_loser int)
returns int language sql immutable set search_path = '' as $$
  select greatest(5, round(40 * (1 - 1 / (1 + power(10::float8, (p_loser - p_winner) / 300.0)))))::int
$$;

-- 一场对战该不该结、怎么结
create function public.game_settle(p_duel uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.game_duels;
  won uuid;
  lost uuid;
  -- 各人自己说赢没赢；没报是 null
  a_says boolean;
  b_says boolean;
  void boolean := false;
  w int;
  l int;
  up int;
  down int;
begin
  select * into d from public.game_duels where id = p_duel and settled_at is null for update;
  if d.id is null then return; end if;
  a_says := case d.a_how when 'done' then d.a_mine > d.a_theirs when 'they_left' then true when 'i_left' then false end;
  b_says := case d.b_how when 'done' then d.b_mine > d.b_theirs when 'they_left' then true when 'i_left' then false end;
  if a_says is null and b_says is null then
    if d.created_at > now() - interval '40 minutes' then return; end if;
    void := true;
  elsif a_says = b_says then
    -- 都说自己赢了（比如两边都断了网）；都认输不会同时发生，真有也作废
    void := true;
  elsif a_says is false or b_says is false then
    -- 刚连上就退出：还没打，不算
    void := coalesce(d.a_how = 'i_left' and d.a_at < d.created_at + interval '25 seconds', false)
      or coalesce(d.b_how = 'i_left' and d.b_at < d.created_at + interval '25 seconds', false);
    won := case when a_says is false then d.b else d.a end;
  else
    -- 只有一边报了，说自己赢了：等对方一分钟
    if coalesce(d.a_at, d.b_at) > now() - interval '1 minute' then return; end if;
    -- 刚配上就说对方走了：那是没打起来
    if coalesce(d.a_at, d.b_at) < d.created_at + interval '25 seconds' then void := true; end if;
    won := case when a_says then d.a else d.b end;
  end if;
  if void then
    update public.game_duels set settled_at = now() where id = d.id;
    return;
  end if;
  lost := case when won = d.a then d.b else d.a end;
  insert into public.game_ladder (user_id) values (won), (lost) on conflict (user_id) do nothing;
  -- 两行按固定顺序锁，两场同时结也不会互相等死
  perform 1 from public.game_ladder where user_id in (won, lost) order by user_id for update;
  select rating into w from public.game_ladder where user_id = won;
  select rating into l from public.game_ladder where user_id = lost;
  up := public.game_gain(w, l);
  -- 低级别输了少扣，打得多就能往上走；6 级以上加多少扣多少
  down := least(l, round(up * case when l < 300 then 0.5 when l < 500 then 0.75 else 1 end))::int;
  if (select count(*) from public.game_duels x where x.winner is not null and x.settled_at > now() - interval '1 day'
      and least(x.a, x.b) = least(d.a, d.b) and greatest(x.a, x.b) = greatest(d.a, d.b)) >= 5 then
    up := 0;
    down := 0;
  end if;
  update public.game_ladder set rating = rating + up, peak = greatest(peak, rating + up), wins = wins + 1, updated_at = now() where user_id = won;
  update public.game_ladder set rating = rating - down, losses = losses + 1, updated_at = now() where user_id = lost;
  update public.game_duels set settled_at = now(), winner = won,
    a_change = case when won = d.a then up else -down end, b_change = case when won = d.b then up else -down end where id = d.id;
end
$$;

-- 到时间的都结掉（一次最多 20 场）
create function public.game_settle_due()
returns void language plpgsql security definer set search_path = '' as $$
declare
  one uuid;
begin
  for one in select id from public.game_duels where settled_at is null
      and (coalesce(a_at, b_at) < now() - interval '1 minute' or created_at < now() - interval '40 minutes') order by created_at limit 20 loop
    perform public.game_settle(one);
  end loop;
end
$$;

create function public.game_ladder_json(p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('rating', l.rating, 'level', public.game_level(l.rating), 'peak', l.peak, 'wins', l.wins, 'losses', l.losses,
    'rank', case when l.rating > 0 then (select count(*) + 1 from public.game_ladder o where o.rating > l.rating) end)
  from (select coalesce(max(rating), 0) rating, coalesce(max(peak), 0) peak, coalesce(max(wins), 0) wins, coalesce(max(losses), 0) losses
        from public.game_ladder where user_id = p_user) l
$$;

-- 我现在几级、第几名
create function public.game_standing()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  perform public.game_settle_due();
  return public.game_ladder_json(auth.uid());
end
$$;

-- 跟电脑打赢了：最高升到 5 级。对手至少得是自己这一级的；打更低级的不加分。游戏打完时和 game_finish 一起报
create function public.game_climb(p_level int, p_mine int, p_theirs int, p_target int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  l public.game_ladder;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if p_target is null or p_target not in (5, 11, 21) or p_level is null or p_level not between 1 and 15
     or p_mine is null or p_mine not between 0 and 30 or p_theirs is null or p_theirs not between 0 and 30
     or greatest(p_mine, p_theirs) < p_target or p_mine = p_theirs then
    raise exception 'invalid_result' using errcode = '22023';
  end if;
  insert into public.game_ladder (user_id, updated_at) values (me, now() - interval '1 hour') on conflict (user_id) do nothing;
  select * into l from public.game_ladder where user_id = me for update;
  if p_mine > p_theirs and l.rating < 400 and p_level >= public.game_level(l.rating) and l.updated_at < now() - interval '40 seconds' then
    update public.game_ladder set rating = least(400, rating + case p_target when 5 then 12 when 11 then 25 else 40 end),
      peak = greatest(peak, least(400, rating + case p_target when 5 then 12 when 11 then 25 else 40 end)), updated_at = now() where user_id = me;
  end if;
  return public.game_ladder_json(me);
end
$$;

-- 找对手。网页每 2 秒来问一次；8 秒没来问的当作走了。先找分数近的，等得越久放得越宽，30 秒左右谁都行
create function public.game_seek()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mine int;
  since timestamptz;
  d public.game_duels;
  other public.game_queue;
  code text;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if not exists (select 1 from public.profiles where id = me) then raise exception 'no_profile' using errcode = '22023'; end if;
  -- 一次只配一对，不会把同一个人配给两个人
  perform pg_advisory_xact_lock(hashtext('game_seek'));
  -- 别人刚把我配上
  select * into d from public.game_duels x where (x.a = me or x.b = me) and x.settled_at is null and x.created_at > now() - interval '20 seconds'
    and case when x.a = me then x.a_how else x.b_how end is null order by x.created_at desc limit 1;
  if d.id is null then
    perform public.game_settle_due();
    delete from public.game_queue where seen_at < now() - interval '8 seconds';
    select coalesce((select rating from public.game_ladder where user_id = me), 0) into mine;
    since := coalesce((select joined_at from public.game_queue where user_id = me), now());
    select * into other from public.game_queue q where q.user_id <> me
      and abs(q.rating - mine) <= 100 + 25 * extract(epoch from now() - least(since, q.joined_at))
      and not exists (select 1 from public.blocks k where (k.blocker = me and k.blocked = q.user_id) or (k.blocker = q.user_id and k.blocked = me))
      order by abs(q.rating - mine), q.joined_at limit 1;
    if other.user_id is null then
      insert into public.game_queue (user_id, rating) values (me, mine) on conflict (user_id) do update set seen_at = now(), rating = excluded.rating;
      return jsonb_build_object('waited', floor(extract(epoch from now() - since))::int);
    end if;
    delete from public.game_queue where user_id in (me, other.user_id);
    code := (select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + get_byte(x.b, i) % 31, 1), '') from (select extensions.gen_random_bytes(8) b) x, generate_series(0, 7) i);
    insert into public.game_duels (room, a, b) values (code, other.user_id, me) returning * into d;
  end if;
  return jsonb_build_object('duel', d.id, 'room', d.room, 'host', d.a = me,
    'name', (select nickname from public.profiles where id = case when d.a = me then d.b else d.a end),
    'theirs', public.game_ladder_json(case when d.a = me then d.b else d.a end));
end
$$;

create function public.game_unseek()
returns void language sql security definer set search_path = '' as $$ delete from public.game_queue where user_id = auth.uid() $$;

-- 打完了（或者有人走了），报一次。返回自己现在的分数；change 是这场加减多少，还没结是 null
create function public.game_duel_end(p_duel uuid, p_how text, p_mine int, p_theirs int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  d public.game_duels;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if p_how is null or p_how not in ('done', 'they_left', 'i_left') or p_mine is null or p_mine not between 0 and 30 or p_theirs is null or p_theirs not between 0 and 30
     or (p_how = 'done' and (greatest(p_mine, p_theirs) < 11 or p_mine = p_theirs)) then
    raise exception 'invalid_result' using errcode = '22023';
  end if;
  select * into d from public.game_duels where id = p_duel and me in (a, b) for update;
  if d.id is null then raise exception 'not_found' using errcode = '22023'; end if;
  -- 只认第一次报的
  if d.settled_at is null and d.a = me and d.a_how is null then
    update public.game_duels set a_how = p_how, a_mine = p_mine, a_theirs = p_theirs, a_at = now() where id = d.id;
  elsif d.settled_at is null and d.b = me and d.b_how is null then
    update public.game_duels set b_how = p_how, b_mine = p_mine, b_theirs = p_theirs, b_at = now() where id = d.id;
  end if;
  perform public.game_settle(d.id);
  select * into d from public.game_duels where id = p_duel;
  return public.game_ladder_json(me) || jsonb_build_object('change', case when d.settled_at is not null then case when d.a = me then d.a_change else d.b_change end end);
end
$$;

-- 排行榜：前 50 名。没登录也能看，只有昵称、等级、分数和捏的脸
create function public.game_top()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.game_settle_due();
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.rank, t.name) from (
    select rank() over (order by l.rating desc)::int as rank, p.nickname as name, public.game_level(l.rating) as level, l.rating, l.wins,
      s.outfit ->> 'face' as face, l.user_id is not distinct from auth.uid() as me
    from public.game_ladder l join public.profiles p on p.id = l.user_id left join public.game_saves s on s.user_id = l.user_id
    where l.rating > 0 and not exists (select 1 from auth.users u where u.id = l.user_id and u.banned_until > now())
      and not exists (select 1 from public.blocks k where k.blocker = auth.uid() and k.blocked = l.user_id)
    order by l.rating desc, l.updated_at limit 50) t), '[]');
end
$$;

revoke execute on function public.game_level(int), public.game_gain(int, int), public.game_settle(uuid), public.game_settle_due(), public.game_ladder_json(uuid), public.game_standing(),
  public.game_climb(int, int, int, int), public.game_seek(), public.game_unseek(), public.game_duel_end(uuid, text, int, int), public.game_top() from public, anon, authenticated;
grant execute on function public.game_standing(), public.game_climb(int, int, int, int), public.game_seek(), public.game_unseek(), public.game_duel_end(uuid, text, int, int) to authenticated;
grant execute on function public.game_top() to anon, authenticated;
