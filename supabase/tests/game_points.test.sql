-- 小游戏卖点数：到账、重复通知、退款、花掉再退、撤单又赢回来、自己退款、购买次数、权限
begin;
create extension if not exists pgtap with schema extensions;
select plan(58);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000003201', 'p1@test.local'), ('00000000-0000-0000-0000-000000003202', 'p2@test.local');
create function pg_temp.login(n int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000320' || n, 'role', 'authenticated')::text, true);
$$;
-- 假装是收款函数
create function pg_temp.pay(n int, points int default 1000, who int default 1) returns text language sql security definer as $$
  select public.game_points_paid('cs_test_00000000' || n, ('00000000-0000-0000-0000-00000000320' || who)::uuid, points, 199, 'usd', 'pi_' || n)
$$;
create function pg_temp.settle(n int, share numeric, disputed boolean default false) returns boolean language sql security definer as $$ select public.game_points_settle('pi_' || n, share, disputed) $$;
create function pg_temp.ask(n int, who int default 1) returns text language sql security definer as $$ select public.game_refund_start('cs_test_00000000' || n, ('00000000-0000-0000-0000-00000000320' || who)::uuid) $$;
create function pg_temp.undo(n int) returns void language sql security definer as $$ select public.game_refund_undo('cs_test_00000000' || n) $$;
create function pg_temp.older(n int, days int) returns void language sql security definer as $$ update public.game_orders set paid_at = now() - make_interval(days => days) where id = 'cs_test_00000000' || n $$;
create function pg_temp.later() returns void language sql security definer as $$ update public.game_saves set finished_at = now() - interval '1 minute' $$;
create function pg_temp.has() returns text language sql as $$ select (s ->> 'points') || '/' || (s ->> 'owed') from public.game_open() s $$;
create function pg_temp.first(k text) returns text language sql as $$ select public.game_orders_mine() -> 0 ->> k $$;

-- 权限
set local role anon;
select throws_ok($$ select public.game_orders_mine() $$, '42501', null, '没登录看不了购买记录');
reset role;
select pg_temp.login(1);
select throws_ok($$ select public.game_points_paid('cs_test_0000000001', '00000000-0000-0000-0000-000000003201', 9999, 0, 'usd', 'pi_1') $$, '42501', null, '用户自己不能说付过了');
select throws_ok($$ select public.game_points_settle('pi_1', 0, false) $$, '42501', null, '也不能调退款');
select throws_ok($$ select public.game_points_move('00000000-0000-0000-0000-000000003201', 9999) $$, '42501', null, '不能给自己加点数');
select throws_ok($$ select public.game_refund_start('cs_test_0000000001', '00000000-0000-0000-0000-000000003201') $$, '42501', null, '退款只能走收款函数，它才会真的去退钱');
select throws_ok($$ select public.game_refund_undo('cs_test_0000000001') $$, '42501', null, '不能自己撤销退款');
select throws_ok($$ select public.game_points_allowed('00000000-0000-0000-0000-000000003201') $$, '42501', null, '不能查别人买过几次');
select throws_ok($$ select * from public.game_orders $$, '42501', null, '订单表读不到');
select throws_ok($$ update public.game_saves set points = 9999 $$, '42501', null, '存档改不了');
select is(public.game_orders_mine(), '[]'::jsonb, '还没买过');

-- 到账
select is(pg_temp.pay(1), 'new', '付好了，没有存档也能到账');
select is(pg_temp.has(), '1000/0', '点数到了');
select is(pg_temp.pay(1), 'again', '同一笔再通知一次');
select is(pg_temp.has(), '1000/0', '不重复加');
select is(pg_temp.pay(2, 6550), 'new', '再买一笔，差多少买多少');
select is(pg_temp.has(), '7550/0', '加在一起');
select is(jsonb_array_length(public.game_orders_mine()), 2, '购买记录有两笔');
select is((public.game_orders_mine() -> 0) - 'paid_at' - 'id', '{"points": 1000, "amount": 199, "currency": "USD", "back": 0, "refunded": false, "returnable": true}'::jsonb, '记录里写着多少点、多少钱、能不能退');

-- 退款：点数还在
select ok(pg_temp.settle(1, 0.5), '退一半的钱');
select is(pg_temp.has(), '7050/0', '收回一半的点数');
select ok(pg_temp.settle(1, 0.5), '同一条通知再来一次');
select is(pg_temp.has(), '7050/0', '不重复收');
select ok(pg_temp.settle(1, 1), '剩下的也退了');
select is(pg_temp.has(), '6550/0', '全收回');
select ok(pg_temp.settle(1, 0), '退款没成功（卡已注销），钱又回来了');
select is(pg_temp.has(), '7550/0', '点数还回去');
select ok(not pg_temp.settle(99, 1), '不是卖点数的付款：不管');

-- 花掉以后再退：记欠账
select is((public.game_buy('player:li')) ->> 'points', '350', '拿下 7200 点的球员');
select ok(pg_temp.settle(2, 0, true), '银行撤单');
select is(pg_temp.has(), '0/6200', '剩的收回，不够的记欠账，点数不是负数');
select throws_ok($$ select public.game_buy('shirt:ink') $$, '22023', 'not_enough_points', '欠着的时候买不了东西');
select is((public.game_finish(3, 11, 5, 11, 60)) ->> 'points', '0', '再打赢一场');
select is(pg_temp.has(), '0/6140', '挣的先还欠账');
select ok(pg_temp.settle(2, 0, false), '撤单被驳回，钱回来了');
select is(pg_temp.has(), '410/0', '点数也回来，先还清欠账');
select is(pg_temp.pay(3, 500, 2), 'new', '别人买的');
select is(pg_temp.has(), '410/0', '不会加到我头上');

-- 自己退款
select throws_ok($$ select pg_temp.ask(2) $$, '22023', 'not_refundable', '花掉了的不能自己退');
select throws_ok($$ select pg_temp.ask(3) $$, '22023', 'order_not_found', '别人的订单退不了');
select is(pg_temp.pay(4, 1000), 'new', '再买 1000');
select is(pg_temp.ask(4), 'pi_4', '点退款，拿到要退的那笔付款');
select is(pg_temp.has(), '410/0', '先收回点数');
select is(pg_temp.ask(4), 'pi_4', '网断了再点一次，还是那一笔');
select is(pg_temp.has(), '410/0', '不会多收');
select ok(pg_temp.settle(4, 0), '钱还没退出去，来了一条别的通知');
select is(pg_temp.has(), '410/0', '点数不会又回来');
select pg_temp.undo(4);
select is(pg_temp.has(), '1410/0', 'Stripe 说退不了，点数还回去');
select is(pg_temp.ask(4), 'pi_4', '再退');
select ok(pg_temp.settle(4, 1), '退成了');
select pg_temp.undo(4);
select is(pg_temp.has(), '410/0', '退成了就不能再撤销');
select throws_ok($$ select pg_temp.ask(4) $$, '22023', 'already_refunded', '退过的不能再退');
select is(pg_temp.pay(5, 100), 'new', '又买 100');
select pg_temp.older(5, 15);
select throws_ok($$ select pg_temp.ask(5) $$, '22023', 'not_refundable', '过了 14 天不能自己退');

-- 一天买几次
reset role;
select ok(public.game_points_allowed('00000000-0000-0000-0000-000000003201'), '今天买了 3 次，还能买');
select pg_temp.pay(n) from generate_series(6, 7) n;
select ok(public.game_points_allowed('00000000-0000-0000-0000-000000003201'), '今天 5 次了，还能买：没有次数上限');

-- 注销
delete from auth.users where id = '00000000-0000-0000-0000-000000003201';
select is((select count(*)::int from public.game_orders where user_id is null), 6, '注销账号，订单留着对账，不留是谁');
select is(pg_temp.pay(8), 'no_user', '付完款之前就注销了：留下订单，不报错');
select ok(pg_temp.settle(8, 1), '这笔照样能退');

select * from finish();
rollback;
