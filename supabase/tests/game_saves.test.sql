-- 小游戏的存档：点数上限、两场间隔、一天上限、买东西、换装、权限
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000003101', 'g1@test.local'), ('00000000-0000-0000-0000-000000003102', 'g2@test.local');
create function pg_temp.login(n int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000310' || n, 'role', 'authenticated')::text, true);
$$;
-- 假装上一场是一分钟前打完的
create function pg_temp.later() returns void language sql security definer as $$
  update public.game_saves set finished_at = now() - interval '1 minute'
$$;

set local role anon;
select throws_ok($$ select public.game_open() $$, '42501', null, '没登录不能建存档');
reset role;

select pg_temp.login(1);
select throws_ok($$ select * from public.game_saves $$, '42501', null, '不能直接读表');
select throws_ok($$ select * from public.game_items $$, '42501', null, '价目表也不能直接读');
select is((public.game_open(9999, 4, '{1,2,3,3,99}'))->>'points', '600', '没登录时攒的点数最多带 600');
select is((public.game_open(500, 2, '{5}')) - 'outfit', '{"points": 600, "owed": 0, "owned": [], "trained": {}, "reps": {}, "drills": {}, "cups": {}, "open": 4, "beaten": [1, 2, 3, 5]}'::jsonb, '再打开不会重复加点数，等级取高的');
select is((public.game_finish(3, 11, 5, 11, 60))->>'points', '660', '打赢一场加点数');
select is((public.game_finish(3, 11, 5, 11, 60))->>'points', '660', '20 秒内再报一场不算');
select pg_temp.later();
select is((public.game_finish(1, 5, 0, 5, 99999))->>'points', (660 + ceil((15 + 32 * power(5 / 11.0, 0.8)) * 1.6))::text, '报多了按上限给');
select throws_ok($$ select public.game_finish(3, 4, 2, 11, 10) $$, '22023', 'invalid_result', '没打完的比分不收');
select throws_ok($$ select public.game_buy('player:li') $$, '22023', 'not_enough_points', '点数不够买不了');
select throws_ok($$ select public.game_buy('player:nobody') $$, '22023', 'unknown_item', '没有这件东西');
select is((public.game_buy('racket:hammer'))->'owned', '["racket:hammer"]'::jsonb, '买到了');
select is(((public.game_buy('racket:hammer'))->>'points')::int, 160 + ceil((15 + 32 * power(5 / 11.0, 0.8)) * 1.6)::int, '买过的不再扣点数');
select is((public.game_wear('{"player": "you", "shirt": "tiger", "face": "2.1.0.6.4.3.7"}'))->'outfit', '{"player": "you", "face": "2.1.0.6.4.3.7"}'::jsonb, '捏的脸存得下，没买的球衣穿不上');
select is((public.game_wear('{"face": "2.1.0.6"}'))->'outfit', '{}'::jsonb, '乱写的脸不收');
select is((public.game_wear(jsonb_build_object('face', '2.1.0.6.4.3.7.1.2.0' || repeat('.10', 18))))->'outfit'->>'face', '2.1.0.6.4.3.7.1.2.0' || repeat('.10', 18), '带体型的长串也收');
select is((public.game_wear('{"player": "li", "racket": "hammer", "shoes": "court", "shirt": "<b>"}'))->'outfit', '{"racket": "hammer", "shoes": "court"}'::jsonb, '没买的穿不上');
select is((public.game_wear('{"string": "house", "tension": 27}'))->'outfit', '{"string": "house", "tension": 27}'::jsonb, '送的线能穿，磅数存得下');
select is((public.game_wear('{"string": "boom", "tension": 45}'))->'outfit', '{}'::jsonb, '没买的线、穿不了的磅数不收');
select is((public.game_wear('{"racket": "anvil", "tension": "26"}'))->'outfit', '{"tension": 26}'::jsonb, '没买的好球拍拿不了，磅数存成数字');
select is((public.game_wear('{"win": "trophy"}'))->'outfit', '{"win": "trophy"}'::jsonb, '送的胜利动作能用');
select is((public.game_wear('{"win": "dino"}'))->'outfit', '{}'::jsonb, '没买的胜利动作用不了');

-- 加点
reset role;
update public.game_saves set points = 1000 where user_id = '00000000-0000-0000-0000-000000003101';
select pg_temp.login(1);
select is((public.game_train('{"jump": 21}'))->'trained', '{"jump": 21}'::jsonb, '加点：弹跳从 44 练到 65');
select is((public.game_open())->>'points', '740', '44 到 59 每点 10，60 到 64 每点 20，一共 260');
select is((public.game_train('{"jump": 1, "power": 2}'))->'trained', '{"jump": 22, "power": 2}'::jsonb, '再加是接着往上加');
select throws_ok($$ select public.game_train('{"power": 39}') $$, '22023', 'invalid_training', '一项最多 90');
select throws_ok($$ select public.game_train('{"power": 38}') $$, '22023', 'not_enough_points', '点数不够加不了');
select throws_ok($$ select public.game_train('{"luck": 1}') $$, '22023', 'invalid_training', '没有这一项');
select throws_ok($$ select public.game_train('{"power": -5}') $$, '22023', 'invalid_training', '不能倒着加，换回点数');

select pg_temp.login(2);
select is((public.game_open())->>'points', '0', '别人的存档是自己的');
reset role;
update public.game_saves set earned_on = (now() at time zone 'utc')::date, earned_today = 3990 where user_id = '00000000-0000-0000-0000-000000003102';
select pg_temp.login(2);
select is((public.game_finish(9, 21, 10, 21, 300))->>'points', '10', '一天最多 4000 点');
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-000000003102';
select is((select count(*)::int from public.game_saves), 1, '注销账号，存档跟着删');

select is((select count(*)::int from public.game_items where price is null), 0, '样样都有点数价');

select * from finish();
rollback;
