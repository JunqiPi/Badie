-- 小游戏的训练：练了涨能力、攒着的零头、一档一档开、间隔、一天上限、权限
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000003901', 'd1@test.local');
create function pg_temp.login() returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000003901", "role": "authenticated"}', true);
$$;
-- 假装上一次是一分钟前练的
create function pg_temp.later() returns void language sql security definer as $$
  update public.game_saves set drilled_at = now() - interval '1 minute'
$$;

set local role anon;
select throws_ok($$ select public.game_drill('smash', 1, 8) $$, '42501', null, '没登录不能记');
reset role;

select pg_temp.login();
select is((public.game_drill('smash', 1, 6))->'reps', '{"power": 6}'::jsonb, '进六个：攒六点');
select is((public.game_drill('smash', 1, 10))->'reps', '{"power": 6}'::jsonb, '12 秒内再报一次不算');
select pg_temp.later();
select throws_ok($$ select public.game_drill('smash', 2, 8) $$, '22023', 'invalid_drill', '第一档还没过，第二档不收');
select is((public.game_drill('smash', 1, 8))->'trained', '{"power": 1}'::jsonb, '攒够十点：杀球 50 涨到 51');
select is((public.game_open())->'reps', '{"power": 4}'::jsonb, '多出来的留着');
select is((public.game_open())->'drills', '{"smash": [8, 0, 0]}'::jsonb, '记下最好成绩');
select pg_temp.later();
select is((public.game_drill('smash', 2, 9))->'reps', '{"power": 8}'::jsonb, '第二档九个算十四点：再涨 1，剩八点');
select is((public.game_open())->'trained', '{"power": 2}'::jsonb, '杀球 52');
select pg_temp.later();
select is((public.game_drill('smash', 1, 3))->'drills', '{"smash": [8, 9, 0]}'::jsonb, '打差了不会把最好成绩改低');
select pg_temp.later();
select is((public.game_drill('leap', 1, 7))->'reps', '{"power": 1, "jump": 7}'::jsonb, '跳杀练的是弹跳，各攒各的');
select throws_ok($$ select public.game_drill('yoga', 1, 7) $$, '22023', 'invalid_drill', '没有这一项');
select throws_ok($$ select public.game_drill('net', 1, 11) $$, '22023', 'invalid_drill', '一次最多十个');
select throws_ok($$ select public.game_drill('net', 4, 5) $$, '22023', 'invalid_drill', '只有三档');

reset role;
update public.game_saves set trained = '{"power": 39}', reps = '{"power": 79}', drilled_at = null where user_id = '00000000-0000-0000-0000-000000003901';
select pg_temp.login();
select is((public.game_drill('smash', 1, 10))->'trained', '{"power": 40}'::jsonb, '到 90 为止');
select is((public.game_open())->'reps', '{"power": 0}'::jsonb, '到顶了就不攒了');
reset role;
update public.game_saves set drilled_at = null, reps = '{}', earned_on = (now() at time zone 'utc')::date, earned_today = 3996 where user_id = '00000000-0000-0000-0000-000000003901';
select pg_temp.login();
select is((public.game_drill('net', 1, 9))->'reps', '{"touch": 4}'::jsonb, '和比赛共用一天 4000 的上限');
reset role;
select ok(not has_function_privilege('anon', 'public.game_drill(text, int, int)', 'execute'), '没登录的人调不了');

select * from finish();
rollback;
