-- 小游戏卖点数：打球能挣，也可以花钱买。买到的和挣到的是同一种点数，买得到的东西也一样；联机和排位两边总评拉平，点数买不来胜负。
-- - 收钱的是 Stripe（functions/game-points）。到账、退款只能由那个函数用服务端密钥来记，网页自己调不了
-- - 退款、银行撤单：把点数收回来。已经花掉的记成欠账（owed），以后挣的、买的先还上；点数永远不是负数
-- - 14 天里没花掉的，自己就能退
-- - 原来那个付费外观包不卖了（从来没开过收款，没有人买过）：里面的六件改成用点数换，只剩点数这一种付法

-- ———— 价目：外观包的六件改成点数价
drop function public.game_pack_paid(text, uuid, int, text);
drop function public.game_pack_refunded(text);
-- 带着 pack 的那条检查跟着这一列一起没有
alter table public.game_items drop column pack;
update public.game_items i set price = p.price
  from (values ('racket:gold', 800), ('racket:candy', 800), ('shoes:berry', 600), ('shirt:tiger', 300), ('shirt:koi', 300), ('shirt:stars', 300)) p (id, price)
  where i.id = p.id;
alter table public.game_items alter column price set not null;

-- ———— 存档：欠账
alter table public.game_saves add column owed int not null default 0 check (owed >= 0);
comment on column public.game_saves.owed is '退了款、但点数已经花掉的那一部分；进来的点数先还它';

-- 不管点数从哪里来，先还欠账。写成触发器：以后再多一条挣点数的路也不会漏
create function public.game_pay_owed()
returns trigger language plpgsql set search_path = '' as $$
declare
  n int := least(new.owed, new.points);
begin
  new.points := new.points - n;
  new.owed := new.owed - n;
  return new;
end
$$;
create trigger game_pay_owed before insert or update on public.game_saves
  for each row when (new.owed > 0) execute function public.game_pay_owed();

create or replace function public.game_save_json(s public.game_saves)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('points', s.points, 'owed', s.owed, 'owned', to_jsonb(s.owned), 'trained', s.trained, 'outfit', s.outfit, 'open', s.open_level, 'beaten', to_jsonb(s.beaten))
$$;

create or replace function public.game_buy(p_item text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.game_saves;
  cost int := (select price from public.game_items where id = p_item);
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

create or replace function public.game_wear(p_outfit jsonb)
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
        or not exists (select 1 from public.game_items i where i.id = k || ':' || (p_outfit ->> k)));
  if p_outfit ->> 'face' ~ '^[0-9]{1,2}([.][0-9]{1,2}){6}$' then clean := clean || jsonb_build_object('face', p_outfit ->> 'face'); end if;
  update public.game_saves g set outfit = clean where g.user_id = me returning * into s;
  return public.game_save_json(s);
end
$$;

-- ———— 订单
-- 编号是 Stripe 的付款页 cs_live_…（沙盒 cs_test_…），payment 是那笔付款 pi_…：退款、撤单的通知只带后面这个
alter table public.game_orders drop constraint game_orders_id_check;
alter table public.game_orders
  add constraint game_orders_id_check check (id ~ '^cs_[a-zA-Z0-9_]{10,120}$'),
  add column points int not null check (points > 0),
  add column payment text unique,
  -- 已经收回来多少点（退款、撤单）；全收回来时 refunded_at 有值
  add column back int not null default 0,
  -- 自己点了退款，等 Stripe 退钱
  add column asked_at timestamptz,
  add check (back between 0 and points);

create function public.game_points_move(p_user uuid, p_points int)
returns void language sql security definer set search_path = '' as $$
  update public.game_saves set points = points + greatest(p_points, 0), owed = owed + greatest(-p_points, 0) where user_id = p_user and p_points <> 0
$$;

-- 24 小时里最多买 5 次：防盗刷，也防一时上头
create function public.game_points_allowed(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select count(*) < 5 from public.game_orders where user_id = p_user and paid_at > now() - interval '1 day'
$$;

-- 付好了：加点数。通知和网页会各来一次，还会重发：只有第一次算。返回 new / again / no_user（付完就注销了，留着订单对账）
create function public.game_points_paid(p_order text, p_user uuid, p_points int, p_amount int, p_currency text, p_payment text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  who uuid := (select id from auth.users where id = p_user);
begin
  -- 几条通知同时到：撞在订单号还是付款号上都算“记过了”，所以不写是哪一个
  insert into public.game_orders (id, user_id, points, amount, currency, payment)
    values (p_order, who, p_points, p_amount, upper(p_currency), p_payment) on conflict do nothing;
  if not found then return 'again'; end if;
  if who is null then return 'no_user'; end if;
  insert into public.game_saves (user_id) values (who) on conflict (user_id) do nothing;
  perform public.game_points_move(who, p_points);
  return 'new';
end
$$;

-- 这笔付款现在退了多少（0 到 1）、有没有被银行撤单：照现在的样子把点数收回或还回。通知乱序、重发都没关系，结果只看现在
create function public.game_points_settle(p_payment text, p_share numeric, p_disputed boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  o public.game_orders;
  target int;
begin
  select * into o from public.game_orders where payment = p_payment for update;
  if o.id is null then return false; end if;
  -- 自己刚点了退款，点数已经收回，钱还没退出去：这时候来的别的通知不能把点数又还回去
  if o.asked_at is not null and o.refunded_at is null and p_share <= 0 and not p_disputed then return true; end if;
  target := case when p_disputed then o.points else round(o.points * least(greatest(p_share, 0), 1)) end;
  update public.game_orders set
    back = target,
    refunded_at = case when target = o.points then coalesce(o.refunded_at, now()) end,
    asked_at = case when target = o.points then o.asked_at end
    where id = o.id;
  perform public.game_points_move(o.user_id, o.back - target);
  return true;
end
$$;

-- 能不能自己退：14 天内、没退过、点数还在
create function public.game_order_returnable(o public.game_orders, p_have int)
returns boolean language sql stable set search_path = '' as $$
  select o.refunded_at is null and (o.asked_at is not null or (o.back = 0 and o.paid_at > now() - interval '14 days' and p_have >= o.points))
$$;

-- 自己点退款：先收回点数再去退钱，不会退了钱点数还能花。返回那笔付款；上次没退成的再点一次，不会多收
create function public.game_refund_start(p_order text, p_user uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  o public.game_orders;
  have int;
begin
  select * into o from public.game_orders where id = p_order and user_id = p_user for update;
  if o.id is null then raise exception 'order_not_found' using errcode = '22023'; end if;
  if o.refunded_at is not null then raise exception 'already_refunded' using errcode = '22023'; end if;
  if o.asked_at is not null then return o.payment; end if;
  select points into have from public.game_saves where user_id = p_user for update;
  if o.payment is null or not public.game_order_returnable(o, coalesce(have, 0)) then raise exception 'not_refundable' using errcode = '22023'; end if;
  update public.game_orders set back = points, asked_at = now() where id = o.id;
  perform public.game_points_move(p_user, -o.points);
  return o.payment;
end
$$;

-- Stripe 说这笔不能退：点数还回去
create function public.game_refund_undo(p_order text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.game_orders;
begin
  select * into o from public.game_orders where id = p_order and asked_at is not null and refunded_at is null for update;
  if o.id is null then return; end if;
  update public.game_orders set back = 0, asked_at = null where id = o.id;
  perform public.game_points_move(o.user_id, o.back);
end
$$;

-- 我的购买记录
create function public.game_orders_mine()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  have int;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select points into have from public.game_saves where user_id = me;
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'points', o.points, 'amount', o.amount, 'currency', o.currency, 'paid_at', o.paid_at, 'back', o.back,
      'refunded', o.refunded_at is not null, 'returnable', public.game_order_returnable(o, coalesce(have, 0))) order by o.paid_at desc)
    from (select * from public.game_orders where user_id = me order by paid_at desc limit 100) o), '[]');
end
$$;

revoke execute on function public.game_pay_owed(), public.game_points_move(uuid, int), public.game_points_allowed(uuid), public.game_points_paid(text, uuid, int, int, text, text),
  public.game_points_settle(text, numeric, boolean), public.game_order_returnable(public.game_orders, int), public.game_refund_start(text, uuid), public.game_refund_undo(text),
  public.game_orders_mine() from public, anon, authenticated;
grant execute on function public.game_points_allowed(uuid), public.game_points_paid(text, uuid, int, int, text, text), public.game_points_settle(text, numeric, boolean),
  public.game_refund_start(text, uuid), public.game_refund_undo(text) to service_role;
grant execute on function public.game_orders_mine() to authenticated;
