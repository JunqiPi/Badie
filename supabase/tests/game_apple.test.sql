-- 苹果内购：到账、重复、沙盒分开记、退款和撤回、乱序的通知、次数、自己退不了、权限
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000003301', 'a1@test.local'), ('00000000-0000-0000-0000-000000003302', 'a2@test.local');
create function pg_temp.login(n int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000330' || n, 'role', 'authenticated')::text, true);
$$;
-- 假装是收款函数
create function pg_temp.pay(n int, points int default 1000, who int default 1, sandbox boolean default false) returns text language sql security definer as $$
  select public.game_apple_paid('20000000' || n, ('00000000-0000-0000-0000-00000000330' || who)::uuid, points, 199, 'usd', sandbox)
$$;
create function pg_temp.settle(n int, share numeric, minutes int default 0, sandbox boolean default false) returns boolean language sql security definer as $$
  select public.game_apple_settle('20000000' || n, sandbox, share, now() + make_interval(mins => minutes))
$$;
create function pg_temp.has() returns text language sql as $$ select (s ->> 'points') || '/' || (s ->> 'owed') from public.game_open() s $$;
create function pg_temp.first(k text) returns text language sql as $$ select public.game_orders_mine() -> 0 ->> k $$;
create function pg_temp.allowed(who int) returns boolean language sql security definer as $$ select public.game_points_allowed(('00000000-0000-0000-0000-00000000330' || who)::uuid) $$;
create function pg_temp.sandboxed() returns bigint language sql security definer as $$ select count(*) from public.game_orders where sandbox $$;
create function pg_temp.older() returns void language sql security definer as $$ update public.game_orders set paid_at = now() - interval '31 days' $$;
create function pg_temp.ask(p_id text) returns text language sql security definer as $$ select public.game_refund_start(p_id, '00000000-0000-0000-0000-000000003301') $$;

-- 权限
select pg_temp.login(1);
select throws_ok($$ select public.game_apple_paid('200000001', '00000000-0000-0000-0000-000000003301', 9999, 0, 'usd', false) $$, '42501', null, '用户自己不能说买过了');
select throws_ok($$ select public.game_apple_settle('200000001', false, 0, now()) $$, '42501', null, '也不能调退款');

-- 到账
select is(pg_temp.pay(1), 'new', '买好了，没有存档也能到账');
select is(pg_temp.has(), '1000/0', '点数到了');
select is(pg_temp.pay(1), 'again', '手机和苹果的通知各来一次');
select is(pg_temp.has(), '1000/0', '不重复加');
select is(pg_temp.pay(2, 500, 2), 'new', '别人买的');
select is(pg_temp.has(), '1000/0', '不会加到我头上');
select is((public.game_orders_mine() -> 0) - 'paid_at', '{"id": "ap_200000001", "points": 1000, "amount": 199, "currency": "USD", "back": 0, "refunded": false, "returnable": false, "store": "apple"}'::jsonb, '记录里写着是苹果买的，不能在这里自己退');
select throws_ok($$ select pg_temp.ask('ap_200000001') $$, '22023', 'not_refundable', '绕过界面也退不了：钱在苹果那里');
select is(pg_temp.has(), '1000/0', '点数没动');

-- 退款
select ok(pg_temp.settle(1, 1), '苹果退了钱');
select is(pg_temp.has(), '0/0', '点数收回');
select is(pg_temp.first('refunded'), 'true', '记录里写着退了');
select ok(pg_temp.settle(1, 1), '同一条通知再来一次');
select is(pg_temp.has(), '0/0', '不重复收');
select ok(pg_temp.settle(1, 0, 10), '退款撤回了');
select is(pg_temp.has(), '1000/0', '点数还回去');
select ok(not pg_temp.settle(1, 1, 5), '更早的那条退款通知，现在才送到');
select is(pg_temp.has(), '1000/0', '旧消息不算');
select is(pg_temp.pay(1), 'again', '手机又送来一次');
select is(pg_temp.has(), '1000/0', '还是不重复加');
select ok(pg_temp.settle(1, 0.25, 20), '按比例退了四分之一');
select is(pg_temp.has(), '750/0', '收回四分之一');
select ok(not pg_temp.settle(99, 1), '没有这一笔');

-- 花掉以后再退：记欠账
select is(public.game_buy('racket:hammer') ->> 'points', '250', '花了 500');
select ok(pg_temp.settle(1, 1, 30), '又全退了');
select is(pg_temp.has(), '0/500', '不够收的记欠账，点数不是负数');

-- 沙盒
select is(pg_temp.pay(1, 7500, 1, true), 'new', '沙盒的交易号和真的撞了也不要紧');
select is(pg_temp.has(), '7000/0', '点数能用，审核员看得到');
select ok(public.game_orders_mine() @> '[{"id": "aps_200000001", "store": "apple", "sandbox": true}]', '记录里分得开');
select is(pg_temp.sandboxed(), 1::bigint, '对账时也分得开');
select ok(pg_temp.settle(1, 1, 0, true), '沙盒里退款');
select is(pg_temp.has(), '0/500', '只收回沙盒那一笔');
select is(pg_temp.pay(3, 7500, 1, true) || pg_temp.pay(4, 7500, 1, true) || pg_temp.pay(5, 7500, 1, true), 'newnewnew', '接着买，一共 30000');
select is(pg_temp.pay(6, 1000, 1, true), 'full', '沙盒里不花钱，30 天最多给 30000');
select is(pg_temp.pay(3, 7500, 1, true), 'again', '买过的那几笔还认得');
select ok(pg_temp.allowed(1), '沙盒里买多少次，都不占一天五次的数');
select pg_temp.older();
select is(pg_temp.pay(6, 1000, 1, true), 'new', '过了 30 天又能给');

-- 真的一天五次
select is((select string_agg(pg_temp.pay(n, 1000, 2), '') from generate_series(11, 15) n), 'newnewnewnewnew', '付过钱的一定到账，不管第几次');
select ok(not pg_temp.allowed(2), '五次以后，App 里先不让再买');

select * from finish();
rollback;
