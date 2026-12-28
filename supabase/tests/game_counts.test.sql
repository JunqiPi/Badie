-- 小游戏每天的次数：没登录也能加一，只能加一，不对的不收，只有管理员看得到
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000003401', 'n1@test.local'), ('00000000-0000-0000-0000-000000003402', 'n2@test.local');
insert into public.admin_users (user_id) values ('00000000-0000-0000-0000-000000003402');
delete from public.game_counts;
create function pg_temp.login(n int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000340' || n, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.today(back int default 0) returns date language sql as $$ select (now() at time zone 'utc')::date - back $$;
create function pg_temp.n(e text, back int default 0) returns int language sql security definer as $$
  select coalesce(sum(n), 0)::int from public.game_counts where event = e and day = (now() at time zone 'utc')::date - back
$$;

set local role anon;
select public.game_count('start', true, pg_temp.today());
select public.game_count('start', true, pg_temp.today());
select public.game_count('start', false, pg_temp.today());
select is(pg_temp.n('start'), 3, '没登录也能加，手机电脑分开记');
select public.game_count('back1', true, pg_temp.today(1));
select is(pg_temp.n('back1', 1), 1, '第二天又来的，记在第一次来的那天');
select public.game_count('start', true, pg_temp.today(3));
select is(pg_temp.n('start', 3), 0, '不能往前几天补次数');
select public.game_count('back7', true, pg_temp.today(9));
select is(pg_temp.n('back7', 9), 0, '超过一周的不算');
select public.game_count('start', true, pg_temp.today(-2));
select is(pg_temp.n('start', -2), 0, '也不能记到以后');
select lives_ok($$ select public.game_count('hack', true, current_date), public.game_count(null, true, current_date), public.game_count('start', null, current_date), public.game_count('start', true, null) $$, '乱传不报错');
select throws_ok($$ select * from public.game_counts $$, '42501', null, '表读不到');
select throws_ok($$ insert into public.game_counts values (current_date, 'start', true, 999) $$, '42501', null, '也写不了');
select throws_ok($$ select public.admin_game_counts() $$, '42501', null, '没登录看不了');
reset role;
select is((select count(*)::int from public.game_counts), 3, '乱传的一行都没留下');

select pg_temp.login(1);
select throws_ok($$ select public.admin_game_counts() $$, '42501', 'admin_only', '普通用户看不了');
select pg_temp.login(2);
select is(public.admin_game_counts() -> 0 -> 'n' ->> 'start', '2', '管理员看得到，今天手机在最前');
select is(jsonb_array_length(public.admin_game_counts(1)), 2, '可以只看今天');

select * from finish();
rollback;
