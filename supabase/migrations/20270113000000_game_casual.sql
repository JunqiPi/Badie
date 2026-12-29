-- 普通对战：不算分，随便找个真人打一局。和排位用同一张等候名单、同一套报比分，分开配对。
-- - game_seek 多一个 p_casual。只传 p_bot 的旧网页照常排位
-- - 先找分数近的，但放宽得快：一开始差 200 分以内，每等一秒再宽 100，几秒就谁都行
-- - 等满 8 秒没有真人，照样给克隆体或电脑对手，网页上写明是电脑在打
-- - 不动排位分、胜负场，不进榜，不进“最近的比赛”；中途走的算对方赢，也不扣分
-- - 比赛点数和别的比赛一样，由 game_finish 给

alter table public.game_queue add column casual boolean not null default false;
alter table public.game_duels add column casual boolean not null default false;

-- 和真人的这一场怎么结。普通对战只记谁赢；算“同两个人一天最多 5 场”时也不数它
create or replace function public.game_settle(p_duel uuid)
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
  if d.casual then
    update public.game_duels set settled_at = now(), winner = won where id = d.id;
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
  if (select count(*) from public.game_duels x where x.winner is not null and not x.casual and x.settled_at > now() - interval '1 day'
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

-- 和电脑打的这一场怎么结。p_won：null = 作废
create or replace function public.game_settle_bot(p_duel uuid, p_won boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.game_duels;
  mine int;
  gain int := 0;
begin
  select * into d from public.game_duels where id = p_duel and bot and settled_at is null for update;
  if d.id is null then return; end if;
  if p_won is null or d.casual then
    update public.game_duels set settled_at = now(), winner = case when p_won then d.a end where id = d.id;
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

-- 这一场在他看来是赢是输；作废的、普通对战是 null：名片和最近的比赛只看排位
create or replace function public.game_duel_won(d public.game_duels, p_user uuid)
returns boolean language sql immutable set search_path = '' as $$
  select case when d.casual then null when d.winner = p_user then true when d.winner is not null then false
    when d.bot and (d.a_change < 0 or (d.a_how = 'done' and d.a_mine < d.a_theirs)) then false end
$$;

drop function public.game_seek(boolean);
create function public.game_seek(p_bot boolean default false, p_casual boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  easy boolean := coalesce(p_casual, false);
  kind jsonb := case when p_casual then '{"casual": true}'::jsonb else '{}'::jsonb end;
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
  select * into d from public.game_duels x where not x.bot and x.casual = easy and (x.a = me or x.b = me) and x.settled_at is null and x.created_at > now() - interval '20 seconds'
    and case when x.a = me then x.a_how else x.b_how end is null order by x.created_at desc limit 1;
  if d.id is null then
    perform public.game_settle_due();
    delete from public.game_queue where seen_at < now() - interval '8 seconds';
    select coalesce((select rating from public.game_ladder where user_id = me), 0) into mine;
    -- 换了一种对战，从头等起
    since := coalesce((select joined_at from public.game_queue where user_id = me and casual = easy), now());
    select * into other from public.game_queue q where q.user_id <> me and q.casual = easy
      and abs(q.rating - mine) <= case when easy then 200 else 100 end + case when easy then 100 else 25 end * extract(epoch from now() - least(since, q.joined_at))
      and not exists (select 1 from public.blocks k where (k.blocker = me and k.blocked = q.user_id) or (k.blocker = q.user_id and k.blocked = me))
      order by abs(q.rating - mine), q.joined_at limit 1;
    code := (select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + get_byte(x.b, i) % 31, 1), '') from (select extensions.gen_random_bytes(8) b) x, generate_series(0, 7) i);
    if other.user_id is null then
      if p_bot is not true or since > now() - interval '8 seconds' then
        insert into public.game_queue (user_id, rating, casual) values (me, mine, easy)
          on conflict (user_id) do update set seen_at = now(), rating = excluded.rating, casual = excluded.casual, joined_at = since;
        return jsonb_build_object('waited', floor(extract(epoch from now() - since))::int);
      end if;
      delete from public.game_queue where user_id = me;
      -- 上一场没打完就关了网页：算输了那一场，不能靠关网页躲。刚配上就断了的不算
      perform public.game_settle_bot(x.id, case when x.created_at < now() - interval '25 seconds' then false end) from public.game_duels x where x.a = me and x.bot and x.settled_at is null;
      select coalesce((select rating from public.game_ladder where user_id = me), 0) into mine;
      twin := public.game_clone_for(me, mine);
      if twin is null then
        lvl := least(15, greatest(1, 1 + (mine + 20) / 100 + floor(random() * 3)::int - 1));
        insert into public.game_duels (room, a, bot, house, theirs, casual) values (code, me, true, lvl, lvl * 100 - 50, easy) returning * into d;
        return kind || jsonb_build_object('duel', d.id, 'house', d.house);
      end if;
      insert into public.game_duels (room, a, bot, clone, theirs, casual)
        values (code, me, true, twin, (select rating from public.game_ladder where user_id = twin), easy) returning * into d;
      return kind || jsonb_build_object('duel', d.id, 'name', (select nickname from public.profiles where id = twin), 'theirs', public.game_ladder_json(twin),
        'clone', (select jsonb_build_object('outfit', s.outfit, 'habit', s.habit, 'trained', case when coalesce(s.outfit ->> 'player', 'you') = 'you' then s.trained else '{}' end)
          from public.game_saves s where s.user_id = twin));
    end if;
    delete from public.game_queue where user_id in (me, other.user_id);
    insert into public.game_duels (room, a, b, casual) values (code, other.user_id, me, easy) returning * into d;
  end if;
  return kind || jsonb_build_object('duel', d.id, 'room', d.room, 'host', d.a = me,
    'name', (select nickname from public.profiles where id = case when d.a = me then d.b else d.a end),
    'theirs', public.game_ladder_json(case when d.a = me then d.b else d.a end));
end
$$;

-- 报一场。普通对战没有分数可等，change 马上是 0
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
  return public.game_ladder_json(me) || jsonb_build_object('change', case when d.casual then 0 when d.settled_at is not null then case when d.a = me then d.a_change else d.b_change end end);
end
$$;

-- 再来一场：刚才是哪一种，新的一场还是哪一种
create or replace function public.game_again(p_duel uuid)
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
    insert into public.game_duels (room, a, b, casual) values (
      (select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + get_byte(x.b, i) % 31, 1), '') from (select extensions.gen_random_bytes(8) b) x, generate_series(0, 7) i), d.b, d.a, d.casual) returning * into n;
    update public.game_duels set next = n.id where id = d.id;
    delete from public.game_queue where user_id in (me, other);
  else
    update public.game_duels set a_again = case when a = me then now() else a_again end, b_again = case when b = me then now() else b_again end where id = d.id;
    return jsonb_build_object('waiting', true);
  end if;
  return case when n.casual then '{"casual": true}'::jsonb else '{}'::jsonb end
    || jsonb_build_object('duel', n.id, 'room', n.room, 'host', n.a = me, 'name', (select nickname from public.profiles where id = other), 'theirs', public.game_ladder_json(other));
end
$$;

revoke execute on function public.game_seek(boolean, boolean) from public, anon, authenticated;
grant execute on function public.game_seek(boolean, boolean) to authenticated;
