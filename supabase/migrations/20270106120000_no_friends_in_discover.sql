-- 发现页不再出现已经是球友的人（2026-12-28 用户定的）：发现是用来认识新的人，球友在“消息”和球友列表里找。
-- 三处一起改，卡片和每天的人数才对得上：附近的人、那天也在找球的人、日历上每天几个人。
-- 只是不在发现里出现：约球友、邀请进房间、快速匹配都不受影响。
-- 编号排在 20270107（另一个分支占着、还没上线）前面：db push 不接受后来补进来的旧编号。

-- 附近的人。is_friend 留着给手机上的旧版本读，现在总是 false
create or replace function public.nearby_players(p_lat double precision, p_lon double precision, p_radius_km double precision)
returns jsonb language sql stable security definer set search_path = '' as $$
  with here as (
    select extensions.st_makepoint(p_lon, p_lat)::extensions.geography as g,
           (least(greatest(p_radius_km, 1), 100) * 1000)::double precision as m),
  me as (
    select p.id, public.open_rating(p.rating, p.gender) as level from public.profiles p where p.id = auth.uid()),
  near as materialized (
    select f.user_id, v.id, v.name, extensions.st_distance(v.location, h.g) as dist
    from here h
    join public.venues v on extensions.st_dwithin(v.location, h.g, h.m)
    join public.favorite_venues f on f.venue_id = v.id
    where f.user_id <> auth.uid()),
  closest as (
    select n.user_id, min(n.dist) as nearest from near n group by n.user_id),
  picked as (
    select p.id,
           (select count(*) from public.favorite_venues a join public.favorite_venues b on b.venue_id = a.venue_id and b.user_id = p.id
            where a.user_id = me.id)::int as shared,
           abs(public.open_rating(p.rating, p.gender) - me.level) as gap,
           c.nearest
    from me
    cross join closest c
    join public.profiles p on p.id = c.user_id
    where p.show_as_regular
      and not public.are_friends(me.id, p.id)
      and not public.hidden_from(me.id, p.id) and not public.hidden_from(p.id, me.id)
      and not public.invite_cooldown(me.id, p.id)
      and not public.invite_open_between(me.id, p.id)
      and not exists (select 1 from public.nearby_skips s
                      where s.user_id = me.id and s.skipped_id = p.id and s.created_at > now() - interval '30 days')
    order by shared desc, gap, nearest, p.id
    limit 30)
  select coalesce(jsonb_agg(jsonb_build_object(
           'user', public.nearby_user(x.id),
           -- TA 收藏的、在我附近的球馆，近的在前
           'venues', (select jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'km', round((n.dist / 1000)::numeric, 1))
                                       order by n.dist, n.id)
                      from near n where n.user_id = x.id),
           'shared_venues', x.shared,
           'is_friend', false,
           'friend_request', case
             when exists (select 1 from public.friend_requests r where r.from_id = auth.uid() and r.to_id = x.id) then 'sent'
             when exists (select 1 from public.friend_requests r where r.from_id = x.id and r.to_id = auth.uid() and r.ignored_at is null)
               then 'received' end)
         order by x.shared desc, x.gap, x.nearest, x.id), '[]'::jsonb)
  from picked x
$$;

-- 那天也在找球的人
create or replace function public.day_candidates(p_from timestamptz, p_to timestamptz, p_lat double precision, p_lon double precision,
                                      p_radius_km double precision)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(c order by c ->> 'starts_at'), '[]') from (
    select jsonb_build_object(
             'ticket', t.id, 'mode', t.mode, 'mixed', t.mixed, 'play_with', t.play_with,
             'starts_at', t.starts_at, 'ends_at', t.ends_at,
             'user', jsonb_build_object('id', p.id, 'nickname', p.nickname, 'tag', p.tag, 'rating', p.rating, 'gender', p.gender,
                                        'recent_no_shows', public.recent_no_shows(p.id), 'avatar', p.avatar_path,
                                        'card_color', p.card_color, 'card_photo', p.card_photo_path),
             -- 每家球馆离我多远：右滑约的时候用最近的那家
             'venues', (select jsonb_agg(jsonb_build_object(
                                'id', v.id, 'name', v.name,
                                'km', round((extensions.st_distance(v.location, extensions.st_makepoint(p_lon, p_lat)::extensions.geography) / 1000)::numeric, 1))
                              order by extensions.st_distance(v.location, extensions.st_makepoint(p_lon, p_lat)::extensions.geography))
                        from public.venues v where v.id = any (t.venue_ids))) as c
    from public.match_tickets t join public.profiles p on p.id = t.user_id
    where auth.uid() is not null and p_to - p_from <= interval '2 days'
      and t.status = 'searching' and t.starts_at >= p_from and t.starts_at < p_to and t.lock_at > now() + interval '30 minutes'
      and public.can_invite(auth.uid(), t)
      and not public.are_friends(auth.uid(), t.user_id)
      and not exists (select 1 from public.candidate_skips s where s.viewer = auth.uid() and s.ticket_id = t.id)
      and exists (select 1 from public.venues v
                  where v.id = any (t.venue_ids)
                    and extensions.st_dwithin(v.location, extensions.st_makepoint(p_lon, p_lat)::extensions.geography,
                                              least(greatest(p_radius_km, 1), 100) * 1000))
    order by t.starts_at
    limit 50) x
$$;

-- 每天有几个人在找：和卡片同样的条件
create or replace function public.pool_by_day(p_lat double precision, p_lon double precision, p_radius_km double precision, p_tz text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(d.day, d.players), '{}') from (
    select (t.starts_at at time zone p_tz)::date::text as day, count(distinct t.user_id) as players
    from public.match_tickets t
    where t.status = 'searching' and t.lock_at > now() + interval '30 minutes' and t.starts_at < now() + interval '31 days'
      and public.can_invite(auth.uid(), t)
      and not public.are_friends(auth.uid(), t.user_id)
      and not exists (select 1 from public.candidate_skips s where s.viewer = auth.uid() and s.ticket_id = t.id)
      and exists (select 1 from public.venues v
                  where v.id = any (t.venue_ids)
                    and extensions.st_dwithin(v.location, extensions.st_makepoint(p_lon, p_lat)::extensions.geography,
                                              least(greatest(p_radius_km, 1), 100) * 1000))
    group by 1) d
  where auth.uid() is not null
$$;
