-- 小游戏：买点数不设 30 天上限。以前苹果测试环境（TestFlight、审核员）里每个账号 30 天最多 30000 点，去掉。
-- 正式环境本来就没有这条。其余和 20270114000000 一样；“full” 这个回答留给老版本的接口认，不会再出现
create or replace function public.game_apple_paid(p_transaction text, p_user uuid, p_points int, p_amount int, p_currency text, p_sandbox boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  ref text := case when p_sandbox then 'aps_' else 'ap_' end || p_transaction;
begin
  if exists (select 1 from public.game_orders where id = ref) then return 'again'; end if;
  return public.game_points_paid(ref, p_user, p_points, p_amount, p_currency, ref);
end
$$;
