-- 小游戏的看板娘：点数够了能买、扣的数对、买了能上场；不够买不了；没登录不能买
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000004101', 'm1@test.local'), ('00000000-0000-0000-0000-000000004102', 'm2@test.local');
create function pg_temp.login(n int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000410' || n, 'role', 'authenticated')::text, true);
$$;

select is((select price from public.game_items where id = 'player:vivi'), 1500, '价目表里有她');

set local role anon;
select throws_ok($$ select public.game_buy('player:vivi') $$, '42501', null, '没登录不能买');
reset role;

select pg_temp.login(1);
select public.game_open();
reset role;
update public.game_saves set points = 1600 where user_id = '00000000-0000-0000-0000-000000004101';
select pg_temp.login(1);
select is(public.game_buy('player:vivi') -> 'owned', '["player:vivi"]'::jsonb, '买到了');
select is((public.game_open() ->> 'points')::int, 100, '扣了 1500');

select pg_temp.login(2);
select public.game_open();
select throws_ok($$ select public.game_buy('player:vivi') $$, null, 'not_enough_points', '点数不够买不了');
select is(public.game_open() -> 'owned', '[]'::jsonb, '没买成的什么都没多');

select * from finish();
rollback;
