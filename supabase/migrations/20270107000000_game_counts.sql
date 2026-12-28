-- 小游戏每天的次数：多少人看到、开打、打完第一局、第二天又来。只有每天的总数，不记是谁、不记 IP，也不和账号对应。
-- 是不是“又来了”由浏览器自己记着第一天是哪天，到时候往那一天的格子里加一（src/game/tally.ts）
--
-- 按“那一天”记的：seen 看到游戏的浏览器、player 开打的浏览器、new 第一次开打的、start 开了几局、done 打完几局、half 打了几个半分钟
-- 按“第一次开打那天”记的：first_done 打完了第一局、back1 第二天又来打、back7 七天内又来打

create table public.game_counts (
  day date not null,
  event text not null check (event in ('seen', 'player', 'new', 'start', 'done', 'half', 'first_done', 'back1', 'back7')),
  phone boolean not null,
  n bigint not null default 0 check (n >= 0),
  primary key (day, event, phone)
);
alter table public.game_counts enable row level security;
revoke all on public.game_counts from anon, authenticated;

-- 加一。日期用玩家当地的，所以比 UTC 早一天、晚一天都收；不对的悄悄不收，不打扰打球的人
create function public.game_count(p_event text, p_phone boolean, p_day date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
begin
  if p_phone is null or p_day is null
     or not coalesce(p_event in ('seen', 'player', 'new', 'start', 'done', 'half', 'first_done', 'back1', 'back7'), false)
     or p_day > today + 1
     or p_day < today - (case when p_event in ('first_done', 'back1', 'back7') then 8 else 1 end) then
    return;
  end if;
  insert into public.game_counts as c (day, event, phone, n) values (p_day, p_event, p_phone, 1)
    on conflict (day, event, phone) do update set n = c.n + 1;
end
$$;

-- 管理员看的：最近这些天，每天手机、电脑各一行
create function public.admin_game_counts(p_days int default 35)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.day desc, t.phone desc) from (
    select c.day, c.phone, jsonb_object_agg(c.event, c.n) as n
    from public.game_counts c
    where c.day > (now() at time zone 'utc')::date - least(greatest(coalesce(p_days, 35), 1), 400)
    group by c.day, c.phone) t), '[]');
end
$$;

revoke execute on function public.game_count(text, boolean, date), public.admin_game_counts(int) from public, anon, authenticated;
grant execute on function public.game_count(text, boolean, date) to anon, authenticated;
grant execute on function public.admin_game_counts(int) to authenticated;
