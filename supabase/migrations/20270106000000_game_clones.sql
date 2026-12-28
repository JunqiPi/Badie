-- 排位不再空等：8 秒没有真人，就和另一位玩家的“克隆体”打——他的人物和加点、他平时的打法，由电脑来操作。
-- 附近分数没有合适的玩家，就和球馆里的电脑对手打。网页上写明是电脑在打，不冒充真人
-- - 赢了加分，比赢真人少四分之一；输了扣得少，300 分以下不扣。所以打得多就能一直往上走
-- - 克隆体的主人分数不变。关了“在排行榜显示”的、被封的、互相拉黑的，不会被做成克隆体
-- - 只有自己这边报比分，防不住存心作弊的，只限制速度：30 秒以内赢的不算，一天最多算 60 场

-- 平时怎么打：各种球用多少、爱不爱打斜线、停不停顿、打得正不正，都是 0 到 1；games = 记了几场
alter table public.game_saves add column habit jsonb not null default '{}';

alter table public.game_duels alter column b drop not null;
alter table public.game_duels
  add column bot boolean not null default false,
  -- 克隆的是谁；和电脑对手打时是空的
  add column clone uuid references auth.users (id) on delete set null,
  -- 电脑对手几级，1–15
  add column house smallint check (house between 1 and 15),
  -- 配上时对手多少分
  add column theirs int,
  add check (bot = (b is null)),
  add check (not bot or theirs is not null);
create index game_duels_clone_idx on public.game_duels (clone, created_at) where clone is not null;

-- 每场打完记一次。只认这几项，旧的占七成，慢慢跟着人变
create function public.game_habit(p_habit jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  old jsonb;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if jsonb_typeof(p_habit) is distinct from 'object' then raise exception 'invalid_result' using errcode = '22023'; end if;
  select habit into old from public.game_saves where user_id = me for update;
  if not found then return; end if;
  update public.game_saves set habit = (
      select coalesce(jsonb_object_agg(k, round(case
          when now_v is null then old_v
          when old_v is null then now_v
          else old_v * 0.7 + now_v * 0.3 end, 3)), '{}')
      from (select k, (old ->> k)::numeric as old_v,
              case when jsonb_typeof(p_habit -> k) = 'number' then least(greatest((p_habit ->> k)::numeric, 0), 1) end as now_v
            from unnest(array['clear', 'drop', 'smash', 'lift', 'soft', 'drive', 'jump', 'cross', 'body', 'hold', 'good']) k) x
      where coalesce(now_v, old_v) is not null)
      || jsonb_build_object('games', least(coalesce((old ->> 'games')::int, 0) + 1, 999))
    where user_id = me;
end
$$;

-- 和电脑打的这一场怎么结。p_won：null = 作废
create function public.game_settle_bot(p_duel uuid, p_won boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.game_duels;
  mine int;
  gain int := 0;
begin
  select * into d from public.game_duels where id = p_duel and bot and settled_at is null for update;
  if d.id is null then return; end if;
  if p_won is null then
    update public.game_duels set settled_at = now() where id = d.id;
    return;
  end if;
  insert into public.game_ladder (user_id) values (d.a) on conflict (user_id) do nothing;
  select rating into mine from public.game_ladder where user_id = d.a for update;
  if (select count(*) from public.game_duels x where x.a = d.a and x.bot and x.a_change <> 0 and x.settled_at > now() - interval '1 day') < 60 then
    gain := case when p_won then greatest(4, round(public.game_gain(mine, d.theirs) * 0.75))
      else -least(mine, round(public.game_gain(d.theirs, mine) * case when mine < 300 then 0 when mine < 500 then 0.25 else 0.5 end)) end;
  end if;
  update public.game_ladder set rating = rating + gain, peak = greatest(peak, rating + gain),
    wins = wins + p_won::int, losses = losses + (not p_won)::int, updated_at = now() where user_id = d.a;
  update public.game_duels set settled_at = now(), winner = case when p_won then d.a end, a_change = gain where id = d.id;
end
$$;

-- 到时间的都结掉（一次最多 20 场）。和电脑打可以暂停，所以等一天；一直没报的算走了
create or replace function public.game_settle_due()
returns void language plpgsql security definer set search_path = '' as $$
declare
  one record;
begin
  for one in select id, bot from public.game_duels where settled_at is null
      and ((not bot and coalesce(a_at, b_at) < now() - interval '1 minute') or created_at < now() - case when bot then interval '1 day' else interval '40 minutes' end) order by created_at limit 20 loop
    if one.bot then perform public.game_settle_bot(one.id, false);
    else perform public.game_settle(one.id);
    end if;
  end loop;
end
$$;

-- 分数差 150 以内的一位玩家；今天和他打过的、还没记下打法的往后排，今天打过 3 场的不再选。没有合适的返回空
create function public.game_clone_for(p_user uuid, p_rating int)
returns uuid language sql volatile security definer set search_path = '' as $$
  select l.user_id
  from public.game_ladder l
  join public.profiles p on p.id = l.user_id and p.show_on_boards
  join public.game_saves s on s.user_id = l.user_id
  cross join lateral (select count(*) n from public.game_duels d where d.a = p_user and d.clone = l.user_id and d.created_at > now() - interval '1 day') met
  where l.user_id <> p_user and l.rating > 0 and abs(l.rating - p_rating) <= 150 and met.n < 3
    and not exists (select 1 from auth.users u where u.id = l.user_id and u.banned_until > now())
    and not exists (select 1 from public.blocks k where (k.blocker = p_user and k.blocked = l.user_id) or (k.blocker = l.user_id and k.blocked = p_user))
  order by met.n, s.habit = '{}', abs(l.rating - p_rating) + random() * 60 limit 1
$$;

-- 和以前一样先找真人。p_bot：新网页传 true，等满 8 秒就给一场和克隆体或电脑对手的（以前打开没刷新的网页不传，照旧等）
drop function public.game_seek();
create function public.game_seek(p_bot boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mine int;
  since timestamptz;
  d public.game_duels;
  other public.game_queue;
  twin uuid;
  lvl int;
  code text;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if not exists (select 1 from public.profiles where id = me) then raise exception 'no_profile' using errcode = '22023'; end if;
  -- 一次只配一对，不会把同一个人配给两个人
  perform pg_advisory_xact_lock(hashtext('game_seek'));
  -- 别人刚把我配上
  select * into d from public.game_duels x where not x.bot and (x.a = me or x.b = me) and x.settled_at is null and x.created_at > now() - interval '20 seconds'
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
    code := (select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + get_byte(x.b, i) % 31, 1), '') from (select extensions.gen_random_bytes(8) b) x, generate_series(0, 7) i);
    if other.user_id is null then
      if p_bot is not true or since > now() - interval '8 seconds' then
        insert into public.game_queue (user_id, rating) values (me, mine) on conflict (user_id) do update set seen_at = now(), rating = excluded.rating;
        return jsonb_build_object('waited', floor(extract(epoch from now() - since))::int);
      end if;
      delete from public.game_queue where user_id = me;
      -- 上一场没打完就关了网页：算输了那一场，不能靠关网页躲。刚配上就断了的不算
      perform public.game_settle_bot(x.id, case when x.created_at < now() - interval '25 seconds' then false end) from public.game_duels x where x.a = me and x.bot and x.settled_at is null;
      select coalesce((select rating from public.game_ladder where user_id = me), 0) into mine;
      twin := public.game_clone_for(me, mine);
      if twin is null then
        lvl := least(15, greatest(1, 1 + (mine + 20) / 100 + floor(random() * 3)::int - 1));
        insert into public.game_duels (room, a, bot, house, theirs) values (code, me, true, lvl, lvl * 100 - 50) returning * into d;
        return jsonb_build_object('duel', d.id, 'house', d.house);
      end if;
      insert into public.game_duels (room, a, bot, clone, theirs)
        values (code, me, true, twin, (select rating from public.game_ladder where user_id = twin)) returning * into d;
      return jsonb_build_object('duel', d.id, 'name', (select nickname from public.profiles where id = twin), 'theirs', public.game_ladder_json(twin),
        'clone', (select jsonb_build_object('outfit', s.outfit, 'habit', s.habit, 'trained', case when coalesce(s.outfit ->> 'player', 'you') = 'you' then s.trained else '{}' end)
          from public.game_saves s where s.user_id = twin));
    end if;
    delete from public.game_queue where user_id in (me, other.user_id);
    insert into public.game_duels (room, a, b) values (code, other.user_id, me) returning * into d;
  end if;
  return jsonb_build_object('duel', d.id, 'room', d.room, 'host', d.a = me,
    'name', (select nickname from public.profiles where id = case when d.a = me then d.b else d.a end),
    'theirs', public.game_ladder_json(case when d.a = me then d.b else d.a end));
end
$$;

create or replace function public.game_duel_end(p_duel uuid, p_how text, p_mine int, p_theirs int)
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
  if d.bot then
    -- 电脑不会走；刚开场就退出的、快得不可能的，都不算
    perform public.game_settle_bot(d.id, case
      when p_how = 'i_left' then case when d.created_at < now() - interval '25 seconds' then false end
      when p_how = 'they_left' then null
      when p_mine < p_theirs then false
      when d.created_at < now() - interval '30 seconds' then true end);
  else
    perform public.game_settle(d.id);
  end if;
  select * into d from public.game_duels where id = p_duel;
  return public.game_ladder_json(me) || jsonb_build_object('change', case when d.settled_at is not null then case when d.a = me then d.a_change else d.b_change end end);
end
$$;

-- 第几名也只数排行榜上看得到的人
create or replace function public.game_ladder_json(p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('rating', l.rating, 'level', public.game_level(l.rating), 'peak', l.peak, 'wins', l.wins, 'losses', l.losses,
    'rank', case when l.rating > 0 then (select count(*) + 1 from public.game_ladder o join public.profiles p on p.id = o.user_id and p.show_on_boards where o.rating > l.rating) end)
  from (select coalesce(max(rating), 0) rating, coalesce(max(peak), 0) peak, coalesce(max(wins), 0) wins, coalesce(max(losses), 0) losses
        from public.game_ladder where user_id = p_user) l
$$;

-- 排行榜：关了“在排行榜显示”的不放出来，自己看得到自己
create or replace function public.game_top()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.game_settle_due();
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.rank, t.name) from (
    select rank() over (order by l.rating desc)::int as rank, p.nickname as name, public.game_level(l.rating) as level, l.rating, l.wins,
      s.outfit ->> 'face' as face, l.user_id is not distinct from auth.uid() as me
    from public.game_ladder l join public.profiles p on p.id = l.user_id left join public.game_saves s on s.user_id = l.user_id
    where l.rating > 0 and (p.show_on_boards or l.user_id = auth.uid())
      and not exists (select 1 from auth.users u where u.id = l.user_id and u.banned_until > now())
      and not exists (select 1 from public.blocks k where k.blocker = auth.uid() and k.blocked = l.user_id)
    order by l.rating desc, l.updated_at limit 50) t), '[]');
end
$$;

revoke execute on function public.game_habit(jsonb), public.game_settle_bot(uuid, boolean), public.game_clone_for(uuid, int), public.game_seek(boolean) from public, anon, authenticated;
grant execute on function public.game_habit(jsonb), public.game_seek(boolean) to authenticated;
