-- 小游戏的付费外观包：一次买断，解锁标着 pack 的球衣、球拍、球鞋。只有样子，不加能力，不给点数，不抽奖。
-- 钱由 Paddle 收（它是卖方，各国的税也由它交）。付款、退款都由 Paddle 通知 functions/game-pack，核对签名后调下面两个函数。
-- 网页自己调不了，所以改不了“买没买”

create table public.game_orders (
  -- Paddle 的交易号 txn_…
  id text primary key check (id ~ '^txn_[a-z0-9]{10,60}$'),
  user_id uuid references auth.users (id) on delete set null,
  amount int not null check (amount >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  paid_at timestamptz not null default now(),
  refunded_at timestamptz
);
create index game_orders_user_idx on public.game_orders (user_id);
alter table public.game_orders enable row level security;
revoke all on public.game_orders from anon, authenticated;
grant all on public.game_orders to service_role;

-- 付好了。Paddle 同一条会发好几次：第二次什么都不做
create function public.game_pack_paid(p_order text, p_user uuid, p_amount int, p_currency text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users where id = p_user) then return false; end if;
  insert into public.game_orders (id, user_id, amount, currency) values (p_order, p_user, p_amount, p_currency) on conflict (id) do nothing;
  if not found then return false; end if;
  insert into public.game_saves (user_id) values (p_user) on conflict (user_id) do nothing;
  update public.game_saves set owned = owned || 'pack:style'::text where user_id = p_user and not 'pack:style' = any (owned);
  return true;
end
$$;

-- 全额退款、银行撤单：收回外观包（还有别的有效订单就留着），穿在身上的脱下来
create function public.game_pack_refunded(p_order text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  who uuid;
begin
  update public.game_orders set refunded_at = now() where id = p_order and refunded_at is null returning user_id into who;
  if who is null or exists (select 1 from public.game_orders where user_id = who and refunded_at is null) then return false; end if;
  update public.game_saves g set
    owned = array_remove(g.owned, 'pack:style'),
    outfit = (select coalesce(jsonb_object_agg(e.key, e.value), '{}') from jsonb_each(g.outfit) e
      where not exists (select 1 from public.game_items i where i.pack and i.id = e.key || ':' || (e.value #>> '{}')))
    where g.user_id = who;
  return true;
end
$$;

revoke execute on function public.game_pack_paid(text, uuid, int, text), public.game_pack_refunded(text) from public, anon, authenticated;
grant execute on function public.game_pack_paid(text, uuid, int, text), public.game_pack_refunded(text) to service_role;
