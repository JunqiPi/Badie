-- 小游戏的点数也能在 iPhone 上用苹果内购买（functions/game-apple）。和网页买的记在同一张订单表里：
-- - 编号 ap_<苹果的交易号>；沙盒（TestFlight、审核员）的是 aps_，不是真钱，对账时用 sandbox 这一列分开
-- - 同一笔交易只到账一次，退款收回点数、花掉的记欠账，都走原来那几个函数
-- - 苹果买的只能找苹果退：网页和 App 里的“自己退”不管它

alter table public.game_orders drop constraint game_orders_id_check;
alter table public.game_orders
  add constraint game_orders_id_check check (id ~ '^(cs_[a-zA-Z0-9_]{10,120}|aps?_[0-9]{4,40})$'),
  -- 看编号就知道，不用记的人自己说，不会记错
  add column sandbox boolean not null generated always as (id like 'aps\_%' or id like 'cs\_test\_%') stored,
  -- 苹果最后一次说这笔退没退是什么时候：通知会乱序，旧的不算
  add column told_at timestamptz;

-- 买好了。返回 new / again / no_user（付完就注销了）/ full（沙盒的给够了）
create function public.game_apple_paid(p_transaction text, p_user uuid, p_points int, p_amount int, p_currency text, p_sandbox boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  ref text := case when p_sandbox then 'aps_' else 'ap_' end || p_transaction;
begin
  if exists (select 1 from public.game_orders where id = ref) then return 'again'; end if;
  if p_sandbox then
    -- 沙盒里买多少都不花钱：每个账号 30 天最多 30000 点，够审核员把每一样都买一遍
    perform pg_advisory_xact_lock(hashtextextended('game_apple:' || p_user::text, 0));
    if p_points + (select coalesce(sum(points), 0) from public.game_orders where user_id = p_user and id like 'aps\_%' and paid_at > now() - interval '30 days') > 30000 then return 'full'; end if;
  end if;
  return public.game_points_paid(ref, p_user, p_points, p_amount, p_currency, ref);
end
$$;

-- 苹果说这笔退了几成（0 = 没退，或者退款撤回了）。没有这笔、或者是比上次还旧的消息，返回 false
create function public.game_apple_settle(p_transaction text, p_sandbox boolean, p_share numeric, p_at timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  ref text := case when p_sandbox then 'aps_' else 'ap_' end || p_transaction;
begin
  update public.game_orders set told_at = p_at where id = ref and (told_at is null or told_at <= p_at);
  if not found then return false; end if;
  return public.game_points_settle(ref, p_share, false);
end
$$;

-- 沙盒里买的不算次数：审核员会一样一样地买
create or replace function public.game_points_allowed(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select count(*) < 5 from public.game_orders where user_id = p_user and paid_at > now() - interval '1 day' and id not like 'aps\_%'
$$;

create or replace function public.game_order_returnable(o public.game_orders, p_have int)
returns boolean language sql stable set search_path = '' as $$
  select o.id like 'cs\_%' and o.refunded_at is null and (o.asked_at is not null or (o.back = 0 and o.paid_at > now() - interval '14 days' and p_have >= o.points))
$$;

-- 我的购买记录：苹果买的多写一项 store，沙盒的再多写一项 sandbox
create or replace function public.game_orders_mine()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  have int;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select points into have from public.game_saves where user_id = me;
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'points', o.points, 'amount', o.amount, 'currency', o.currency, 'paid_at', o.paid_at, 'back', o.back,
      'refunded', o.refunded_at is not null, 'returnable', public.game_order_returnable(o, coalesce(have, 0)))
      || case when o.id like 'ap%' then jsonb_build_object('store', 'apple') else '{}' end
      || case when o.id like 'aps\_%' then jsonb_build_object('sandbox', true) else '{}' end order by o.paid_at desc)
    from (select * from public.game_orders where user_id = me order by paid_at desc limit 100) o), '[]');
end
$$;

revoke execute on function public.game_apple_paid(text, uuid, int, int, text, boolean), public.game_apple_settle(text, boolean, numeric, timestamptz) from public, anon, authenticated;
grant execute on function public.game_apple_paid(text, uuid, int, int, text, boolean), public.game_apple_settle(text, boolean, numeric, timestamptz) to service_role;
