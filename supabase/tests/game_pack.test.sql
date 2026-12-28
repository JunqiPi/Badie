-- 小游戏外观包：付款解锁、重复通知、退款收回、权限
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000003201', 'p1@test.local');
create function pg_temp.login() returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000003201", "role": "authenticated"}', true);
$$;
create function pg_temp.pay(p text) returns boolean language sql security definer as $$ select public.game_pack_paid(p, '00000000-0000-0000-0000-000000003201', 499, 'USD') $$;
create function pg_temp.back(p text) returns boolean language sql security definer as $$ select public.game_pack_refunded(p) $$;

select pg_temp.login();
select throws_ok($$ select public.game_pack_paid('txn_0000000001', '00000000-0000-0000-0000-000000003201', 0, 'USD') $$, '42501', null, '用户自己不能说付过了');
select throws_ok($$ select public.game_pack_refunded('txn_0000000001') $$, '42501', null, '也不能调退款');
select throws_ok($$ select * from public.game_orders $$, '42501', null, '订单表读不到');
select ok(pg_temp.pay('txn_0000000001'), '付好了');
select ok(not pg_temp.pay('txn_0000000001'), '同一笔再通知一次，不重复记');
select is((public.game_open())->'owned', '["pack:style"]'::jsonb, '解锁了外观包');
select is((public.game_open())->>'points', '0', '不给点数');
select is((public.game_wear('{"player": "you", "shirt": "tiger", "racket": "gold", "shoes": "berry"}'))->'outfit', '{"player": "you", "shirt": "tiger", "racket": "gold", "shoes": "berry"}'::jsonb, '外观包里的都能穿');
select is((public.game_wear('{"player": "you", "shirt": "tiger", "racket": "hammer"}'))->'outfit', '{"player": "you", "shirt": "tiger"}'::jsonb, '用点数换的还是要用点数换');
select ok(pg_temp.pay('txn_0000000002'), '又买了一次');
select ok(not pg_temp.back('txn_0000000002'), '多买的那笔退了，还有一笔有效的，不收回');
select ok(pg_temp.back('txn_0000000001'), '都退了');
select is((public.game_open()) - 'points' - 'trained' - 'open' - 'beaten', '{"owned": [], "outfit": {"player": "you"}}'::jsonb, '收回外观包，穿着的脱下来');
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-000000003201';
select is((select count(*)::int from public.game_orders where user_id is null), 2, '注销账号，订单留着对账，不留是谁');

select * from finish();
rollback;
