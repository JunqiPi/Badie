-- 球馆名单（网站）：常在这家球馆打球的人写上名字和大概的等级，像球馆前台的那张纸。
-- - 不用注册：一台设备一个身份（court_guests），凭证明文只在第一次写名字时返回一次，库里存哈希。
--   第一次走 guest-signup 函数（先核对 Turnstile），每个 IP 每小时最多 20 个；之后凭凭证可以写到别的球馆，最多 5 家
-- - 注册用户用自己的昵称和实力，最多 10 家；凭证可以认领：名字变成自己的，球馆加进常去球馆
-- - 名单是公开的，只列自己写上去的人，App 里的常客不会自动出现。不登录只看得到名字和等级；
--   登录后，注册用户那一行带 id 和好友状态，可以加球友
-- - 访客的名字被 3 个人举报（管理员 1 个）就不再给别人看；写了一年还在的自动划掉

create table public.court_guests (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 20),
  -- 7 级起要认证，访客只能写 1–6
  level smallint not null check (level between 1 and 6),
  token_hash text not null unique,
  -- 被举报下来的：只有本人还看得到
  hidden_at timestamptz,
  created_at timestamptz not null default now()
);

-- 名单上的一行：注册用户或者访客
create table public.court_names (
  id bigint generated always as identity primary key,
  venue_id text not null references public.venues (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete cascade,
  guest_id uuid references public.court_guests (id) on delete cascade,
  joined_at timestamptz not null default now(),
  constraint court_names_venue_user_key unique (venue_id, user_id),
  constraint court_names_venue_guest_key unique (venue_id, guest_id),
  constraint court_names_member_or_guest check ((user_id is null) <> (guest_id is null))
);
create index court_names_user_idx on public.court_names (user_id);
create index court_names_guest_idx on public.court_names (guest_id);

create table public.court_name_reports (
  guest_id uuid not null references public.court_guests (id) on delete cascade,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (guest_id, reporter_id)
);
create index court_name_reports_reporter_idx on public.court_name_reports (reporter_id);

alter table public.court_guests enable row level security;
alter table public.court_names enable row level security;
alter table public.court_name_reports enable row level security;
-- 客户端对这些表没有任何权限，全部走下面的函数
revoke all on public.court_guests, public.court_names, public.court_name_reports from anon, authenticated;
grant all on public.court_guests, public.court_names, public.court_name_reports to service_role;

-- ---------------------------------------------------------------------------
-- 内部工具
-- ---------------------------------------------------------------------------

-- 现在用的球馆 id：合并过的指向保留的那家；没有这家返回 null（网站目录里有几家不在库里）
create function public.court_of(p_venue text)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(v.merged_into, v.id) from public.venues v where v.id = p_venue
$$;

-- 凭证对应的访客；没有返回 null
create function public.court_guest_of(p_token text)
returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.court_guests where token_hash = public.guest_token_hash(p_token)
$$;

-- 访客写的名字：去掉多余的空格，不能留联系方式，不能有不当词（和球群报名一样的规则）
create function public.court_guest_name(p_name text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  clean text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if char_length(clean) not between 2 and 20 then raise exception 'invalid_guest_name' using errcode = '22023'; end if;
  if clean ~* '(https?:|www\.|@|\d{5,})' then raise exception 'no_contact_info' using errcode = '22023'; end if;
  if public.has_offensive(clean) then raise exception 'objectionable_content' using errcode = '22023'; end if;
  return clean;
end
$$;

-- 合并重复的球馆：名单跟着转到保留的那家（两边都写过的只留一行）
create function public.move_court_names()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.court_names gone using public.court_names kept
    where gone.venue_id = new.id and kept.venue_id = new.merged_into
      and (gone.user_id = kept.user_id or gone.guest_id = kept.guest_id);
  update public.court_names set venue_id = new.merged_into where venue_id = new.id;
  return new;
end
$$;
create trigger venues_move_court_names after update of merged_into on public.venues
  for each row when (new.merged_into is not null and new.merged_into is distinct from old.merged_into)
  execute function public.move_court_names();

revoke execute on function public.court_of(text), public.court_guest_of(text), public.court_guest_name(text), public.move_court_names()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 看名单（不用登录）
-- ---------------------------------------------------------------------------

-- 库里没有这家球馆返回 null。否则返回：
-- {
--   total: 名单上一共几个人,
--   names: 按写上去的先后，最多最近的 500 个：
--     {name, level, member: 是不是注册用户, mine: 是不是我}
--     登录了，注册用户的行（不是我）多 id、avatar、friend（'friends' / 'sent' / 'received' / null）
--     登录了，访客的行（不是我）多 entry（举报用）
--   me: 我是谁：注册用户或凭证对应的访客 {name, level, member, courts: 已经写了几家, limit: 最多几家}；都不是就是 null
-- }
-- level 是 1–9 的实力分，注册用户的带小数。选了“只显示首字母”的，没登录的人看到首字母。
-- 被停用的账号不列；拉黑、举报过的互相看不到
create function public.court_list(p_venue text, p_token text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with here as (select public.court_of(p_venue) as id),
  me as (select auth.uid() as user_id, public.court_guest_of(p_token) as guest_id),
  members as (
    select c.id, c.joined_at, p.id = me.user_id as mine, true as member, p.rating as level,
           case when me.user_id is null and p.public_initials then public.initials(p.nickname) else p.nickname end as name,
           case when me.user_id <> p.id then jsonb_build_object(
             'id', p.id, 'avatar', p.avatar_path,
             'friend', case
               when public.are_friends(me.user_id, p.id) then 'friends'
               when exists (select 1 from public.friend_requests r where r.from_id = me.user_id and r.to_id = p.id) then 'sent'
               when exists (select 1 from public.friend_requests r where r.from_id = p.id and r.to_id = me.user_id and r.ignored_at is null)
                 then 'received' end) end as extra
    from public.court_names c
    join here on here.id = c.venue_id
    join public.profiles p on p.id = c.user_id
    join auth.users u on u.id = p.id
    cross join me
    where coalesce(u.banned_until, '-infinity') < now()
      and (me.user_id is null or (not public.hidden_from(me.user_id, p.id) and not public.hidden_from(p.id, me.user_id)))),
  guests as (
    select c.id, c.joined_at, coalesce(g.id = me.guest_id, false) as mine, false as member, g.level::numeric as level, g.name,
           case when me.user_id is not null and g.id is distinct from me.guest_id then jsonb_build_object('entry', c.id) end as extra
    from public.court_names c
    join here on here.id = c.venue_id
    join public.court_guests g on g.id = c.guest_id
    cross join me
    where g.id = me.guest_id
       or (g.hidden_at is null
           and not exists (select 1 from public.court_name_reports r where r.guest_id = g.id and r.reporter_id = me.user_id))),
  listed as (select * from members union all select * from guests),
  latest as (select * from listed order by joined_at desc, id desc limit 500)
  select jsonb_build_object(
    'total', (select count(*) from listed),
    'names', coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'level', l.level, 'member', l.member, 'mine', coalesce(l.mine, false))
                                          || coalesce(l.extra, '{}') order by l.joined_at, l.id) from latest l), '[]'),
    'me', coalesce(
      (select jsonb_build_object('name', p.nickname, 'level', p.rating, 'member', true, 'limit', 10,
                                 'courts', (select count(*) from public.court_names c where c.user_id = p.id))
       from public.profiles p, me where p.id = me.user_id),
      (select jsonb_build_object('name', g.name, 'level', g.level, 'member', false, 'limit', 5,
                                 'courts', (select count(*) from public.court_names c where c.guest_id = g.id))
       from public.court_guests g, me where g.id = me.guest_id)))
  from here where here.id is not null
$$;

-- 几家球馆各有多少人写了名字（地图、列表上用）：{球馆 id: 人数}，没人的不列；一次最多 200 家
create function public.court_list_counts(p_venues text[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.venue_id, x.n), '{}')
  from (select c.venue_id, count(*) as n
        from public.court_names c left join public.court_guests g on g.id = c.guest_id
        where c.venue_id = any (p_venues[1:200]) and g.hidden_at is null
        group by c.venue_id) x
$$;

-- 我写过名字的球馆（登录的账号，加上这台设备的凭证）：[{id, name, city, country, lat, lon, names: 名单上几个人}]，先写的在前
create function public.my_courts(p_token text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'city', v.city, 'country', v.country_code, 'lat', v.lat, 'lon', v.lon,
                                               'names', coalesce((public.court_list_counts(array[v.id]) -> v.id)::int, 0))
                            order by mine.since, v.id), '[]')
  from (select c.venue_id, min(c.joined_at) as since from public.court_names c
        where c.user_id = auth.uid() or c.guest_id = public.court_guest_of(p_token)
        group by c.venue_id) mine
  join public.venues v on v.id = mine.venue_id
$$;

-- ---------------------------------------------------------------------------
-- 访客写名字
-- ---------------------------------------------------------------------------

-- 这台设备第一次写名字（只给 guest-signup 函数调：它先核对人机验证、带上 IP）。返回 {token}
create function public.court_guest_join(p_venue text, p_name text, p_level int, p_ip text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  venue text := public.court_of(p_venue);
  clean_name text := public.court_guest_name(p_name);
  -- 和球群报名分开计数：一群人在球馆的同一个 Wi-Fi 上，两边不互相占次数
  ip text := public.guest_token_hash('court ' || coalesce(p_ip, ''));
  token text := translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_');
  guest uuid;
begin
  if venue is null then raise exception 'venue_not_found' using errcode = 'P0002'; end if;
  if p_level is null or p_level not between 1 and 6 then raise exception 'invalid_guest_level' using errcode = '22023'; end if;
  delete from public.guest_signup_ips where ip_hash = ip and at < now() - interval '1 hour';
  if (select count(*) from public.guest_signup_ips where ip_hash = ip) >= 20 then
    raise exception 'too_many_signups' using errcode = '54000';
  end if;
  insert into public.guest_signup_ips (ip_hash) values (ip);

  insert into public.court_guests (name, level, token_hash) values (clean_name, p_level, public.guest_token_hash(token)) returning id into guest;
  insert into public.court_names (venue_id, guest_id) values (venue, guest);
  return jsonb_build_object('token', token);
end
$$;

-- 同一台设备写到又一家球馆；名字或等级填了就一起改（几家球馆是同一个人）。已经在这家名单上的只改名字和等级
create function public.court_guest_add(p_token text, p_venue text, p_name text default null, p_level int default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  venue text := public.court_of(p_venue);
  guest uuid;
begin
  -- 锁住这个访客：连点两下不会超过 5 家
  select id into guest from public.court_guests where token_hash = public.guest_token_hash(p_token) for update;
  if guest is null then raise exception 'court_guest_not_found' using errcode = 'P0002'; end if;
  if venue is null then raise exception 'venue_not_found' using errcode = 'P0002'; end if;
  if p_level not between 1 and 6 then raise exception 'invalid_guest_level' using errcode = '22023'; end if;
  if not exists (select 1 from public.court_names where venue_id = venue and guest_id = guest)
     and (select count(*) from public.court_names where guest_id = guest) >= 5 then
    raise exception 'too_many_courts' using errcode = '54000';
  end if;
  update public.court_guests
    set name = case when p_name is null then name else public.court_guest_name(p_name) end, level = coalesce(p_level, level)
    where id = guest;
  insert into public.court_names (venue_id, guest_id) values (venue, guest) on conflict do nothing;
end
$$;

-- 从这家划掉。身份留着，回头再写不用重新验证（一家都没有的，第二天清掉）
create function public.court_guest_leave(p_token text, p_venue text)
returns void language sql security definer set search_path = '' as $$
  delete from public.court_names where venue_id = public.court_of(p_venue) and guest_id = public.court_guest_of(p_token)
$$;

-- ---------------------------------------------------------------------------
-- 注册用户写名字
-- ---------------------------------------------------------------------------

create function public.join_court_list(p_venue text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  venue text := public.court_of(p_venue);
begin
  perform 1 from public.profiles where id = me for update;
  if not found then raise exception 'not_allowed' using errcode = '42501'; end if;
  if venue is null then raise exception 'venue_not_found' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.court_names where venue_id = venue and user_id = me)
     and (select count(*) from public.court_names where user_id = me) >= 10 then
    raise exception 'too_many_courts' using errcode = '54000';
  end if;
  insert into public.court_names (venue_id, user_id) values (venue, me) on conflict do nothing;
end
$$;

create function public.leave_court_list(p_venue text)
returns void language sql security definer set search_path = '' as $$
  delete from public.court_names where venue_id = public.court_of(p_venue) and user_id = auth.uid()
$$;

-- 注册或登录后认领这台设备上的名字：那几行变成自己的（位置不变），球馆加进常去球馆。返回认领了几家
create function public.claim_court_guest(p_token text)
returns int language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  guest public.court_guests;
  claimed int := 0;
begin
  if not exists (select 1 from public.profiles where id = me) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into guest from public.court_guests where token_hash = public.guest_token_hash(p_token) for update;
  if guest.id is null then return 0; end if;
  -- 被举报下来的不带过来
  if guest.hidden_at is null then
    insert into public.favorite_venues (user_id, venue_id)
      select me, c.venue_id from public.court_names c where c.guest_id = guest.id
      on conflict do nothing;
    update public.court_names c set user_id = me, guest_id = null
      where c.guest_id = guest.id
        and not exists (select 1 from public.court_names o where o.venue_id = c.venue_id and o.user_id = me);
    get diagnostics claimed = row_count;
  end if;
  delete from public.court_guests where id = guest.id;
  return claimed;
end
$$;

-- 举报访客写的名字（注册用户走资料页的举报）。举报的人马上看不到；3 个人举报或者管理员举报，别人也看不到
create function public.report_court_name(p_entry bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  guest uuid := (select guest_id from public.court_names where id = p_entry);
begin
  if not exists (select 1 from public.profiles where id = auth.uid()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if guest is null then raise exception 'signup_not_found' using errcode = 'P0002'; end if;
  insert into public.court_name_reports (guest_id, reporter_id) values (guest, auth.uid()) on conflict do nothing;
  if public.is_admin() or (select count(*) from public.court_name_reports where guest_id = guest) >= 3 then
    update public.court_guests set hidden_at = now() where id = guest and hidden_at is null;
  end if;
  if public.is_admin() then
    insert into public.moderation_log (admin_id, target_type, target_id, action, note)
      select auth.uid(), 'court_guest', g.id::text, 'hide', g.name from public.court_guests g where g.id = guest;
  end if;
end
$$;

revoke execute on function public.court_list(text, text), public.my_courts(text), public.court_list_counts(text[]),
  public.court_guest_join(text, text, int, text), public.court_guest_add(text, text, text, int), public.court_guest_leave(text, text),
  public.join_court_list(text), public.leave_court_list(text), public.claim_court_guest(text), public.report_court_name(bigint)
  from public, anon, authenticated;
grant execute on function public.court_list(text, text), public.my_courts(text), public.court_list_counts(text[]),
  public.court_guest_add(text, text, text, int), public.court_guest_leave(text, text) to anon, authenticated;
grant execute on function public.join_court_list(text), public.leave_court_list(text), public.claim_court_guest(text),
  public.report_court_name(bigint) to authenticated;
grant execute on function public.court_guest_join(text, text, int, text) to service_role;

-- 每天清一次：写了一年的划掉（还在打的人会再写），一家球馆都没有的访客删掉
select cron.schedule('court-names', '47 4 * * *', $$
  delete from public.court_names where joined_at < now() - interval '1 year';
  delete from public.court_guests g where g.created_at < now() - interval '1 day'
    and not exists (select 1 from public.court_names c where c.guest_id = g.id);
$$);

-- ---------------------------------------------------------------------------
-- 名单上的注册用户，登录的人能看资料、加球友（最后一行是新加的，其余和 20261213000000 一样）
-- ---------------------------------------------------------------------------

create or replace function public.related(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select a = b or public.are_friends(a, b)
    or exists (select 1 from public.game_players x join public.game_players y on y.game_id = x.game_id
               where x.user_id = a and y.user_id = b)
    or exists (select 1 from public.match_seats x join public.match_seats y on y.offer_id = x.offer_id
               where x.user_id = a and y.user_id = b)
    or exists (select 1 from public.friend_requests where (from_id = a and to_id = b) or (from_id = b and to_id = a))
    or exists (select 1 from public.group_members x join public.group_members y on y.group_id = x.group_id
               where x.user_id = a and y.user_id = b and not x.pending and not y.pending)
    or exists (select 1 from public.profiles where id = b and discoverable)
    or exists (select 1 from public.profiles p join public.favorite_venues fb on fb.user_id = p.id
               join public.favorite_venues fa on fa.venue_id = fb.venue_id and fa.user_id = a
               where p.id = b and p.show_as_regular)
    or exists (select 1 from public.friend_link_opens where viewer = a and owner = b)
    -- 首页卡片：b 正在找人、a 能约 b，就能看 b 的资料（卡片上的照片和“看资料”）
    or exists (select 1 from public.match_tickets t
               where t.user_id = b and t.status = 'searching' and t.lock_at > now() and public.can_invite(a, t))
    -- 附近的人：b 在大厅里（开了显示、定过级、收藏了球馆）。大厅按位置给任何登录的人看，资料也一样
    or (exists (select 1 from public.profiles p where p.id = b and p.show_as_regular
                and exists (select 1 from public.favorite_venues f where f.user_id = b))
        and public.has_level(b))
    -- 一对一的邀请（发过、收到过）
    or exists (select 1 from public.rooms r
               where r.invitee_id is not null and ((r.owner_id = a and r.invitee_id = b) or (r.owner_id = b and r.invitee_id = a)))
    -- 球馆名单：b 自己把名字写在公开的名单上
    or exists (select 1 from public.court_names c where c.user_id = b)
$$;
