-- 小游戏的锦标赛：名次、奖金、一站一站开、重复报不算、一天上限、权限
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000004001', 'c1@test.local');
create function pg_temp.login() returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000004001", "role": "authenticated"}', true);
$$;
-- 假装刚打完一场，上次领奖是更早的事
create function pg_temp.fought() returns void language sql security definer as $$
  update public.game_saves set finished_at = now() - interval '1 minute', cupped_at = now() - interval '5 minutes'
$$;

set local role anon;
select throws_ok($$ select public.game_cup('city', 1, 11) $$, '42501', null, '没登录不能记');
reset role;

select pg_temp.login();
select is((public.game_cup('city', 1, 11))->'cups', '{}'::jsonb, '一场都没打过：不算');
select throws_ok($$ select public.game_cup('national', 1, 11) $$, '22023', 'invalid_cup', '第一站还没进过决赛，第二站不收');
select pg_temp.fought();
select is((public.game_cup('city', 4, 11))->'cups', '{"city": {"best": 4, "wins": 0}}'::jsonb, '进四强');
select is((public.game_open())->>'points', '30', '四强的奖金');
select is((public.game_cup('city', 1, 11))->>'points', '30', '没有新的比赛，再报一次不算');
select pg_temp.fought();
select throws_ok($$ select public.game_cup('national', 1, 11) $$, '22023', 'invalid_cup', '四强还不够');
select is((public.game_cup('city', 1, 21))->>'points', '365', '打 21 分的冠军：200 的 1.68 倍');
select is((public.game_open())->'cups', '{"city": {"best": 1, "wins": 1}}'::jsonb, '记一次冠军');
select pg_temp.fought();
select is((public.game_cup('city', 8, 11))->'cups', '{"city": {"best": 1, "wins": 1}}'::jsonb, '第一轮就输：最好名次不变');
select pg_temp.fought();
select is((public.game_cup('national', 2, 11))->>'points', '535', '第二站开了，亚军 170');
select throws_ok($$ select public.game_cup('moon', 1, 11) $$, '22023', 'invalid_cup', '没有这一站');
select throws_ok($$ select public.game_cup('city', 3, 11) $$, '22023', 'invalid_cup', '没有第三名');
select throws_ok($$ select public.game_cup('city', 1, 7) $$, '22023', 'invalid_cup', '只有 5、11、21');

reset role;
update public.game_saves set points = 0, earned_on = (now() at time zone 'utc')::date, earned_today = 3900 where user_id = '00000000-0000-0000-0000-000000004001';
select pg_temp.login();
select pg_temp.fought();
select is((public.game_cup('masters', 1, 11))->>'points', '100', '和比赛共用一天 4000 的上限');
reset role;
select ok(not has_function_privilege('anon', 'public.game_cup(text, int, int)', 'execute'), '没登录的人调不了');

select * from finish();
rollback;
