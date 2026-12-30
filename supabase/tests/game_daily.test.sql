-- 小游戏的每日任务、七天奖励、奖励路、抽奖：任务怎么数、领取只领该得的、换日不丢、抽奖的概率表和保底、不能重放、权限
begin;
create extension if not exists pgtap with schema extensions;
select plan(60);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000004001', 'q1@test.local'), ('00000000-0000-0000-0000-000000004002', 'q2@test.local'), ('00000000-0000-0000-0000-000000004003', 'q3@test.local');
create function pg_temp.login(n int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000400' || n, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.id(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000000400' || n)::uuid $$;
-- 测试里时间不走：把上一场挪到一分钟前
create function pg_temp.later(n int) returns void language sql security definer as $$
  update public.game_saves set finished_at = finished_at - interval '1 minute' where user_id = pg_temp.id(n);
  update public.game_daily set tallied_at = tallied_at - interval '1 minute' where user_id = pg_temp.id(n);
$$;
-- 换成指定的三个任务，免得哪天跑测试任务都不一样
create function pg_temp.quests(n int, q text[]) returns void language sql security definer as $$
  update public.game_daily set quests = q, have = '{0,0,0}', taken = '{f,f,f}', cleared = false where user_id = pg_temp.id(n)
$$;
create function pg_temp.book(n int) returns public.game_daily language sql security definer as $$ select * from public.game_daily where user_id = pg_temp.id(n) $$;
create function pg_temp.twice() returns int language sql security definer as $$ select case when public.game_weekend(now()) then 2 else 1 end $$;

-- 日子
select is(public.game_day('2026-12-28'), 0, '第 0 天');
select is(public.game_season('2027-01-24'), 1, '第一季最后一天');
select is(public.game_season('2027-01-25'), 2, '第二季第一天');
select is(public.game_day_quests(1), array['play:2', 'rally:12', 'online:1'], '第 1 天的三个任务');
select ok(not public.game_weekend('2027-01-01 11:59+00') and public.game_weekend('2027-01-01 12:00+00') and public.game_weekend('2027-01-04 11:59+00') and not public.game_weekend('2027-01-04 12:00+00'), '周末从星期五中午到星期一中午');

-- 权限
set local role anon;
select throws_ok($$ select public.game_today() $$, '42501', null, '没登录不能看');
select throws_ok($$ select public.game_draw(1, 0) $$, '42501', null, '没登录不能抽');
reset role;
select pg_temp.login(1);
select throws_ok($$ select * from public.game_daily $$, '42501', null, '不能直接读账');
select throws_ok($$ update public.game_daily set tickets = 99 $$, '42501', null, '不能自己加券');
select throws_ok($$ insert into public.game_draws (user_id, n, grade) values (auth.uid(), 1, 3) $$, '42501', null, '不能自己写抽奖记录');
select throws_ok($$ select public.game_daily_roll(auth.uid()) $$, '42501', null, '里面用的函数叫不到');
select throws_ok($$ select public.game_reach(auth.uid()) $$, '42501', null, '里面用的函数叫不到');

-- 什么都没做
select is((public.game_today() -> 'daily' ->> 'tickets')::int, 0, '新人没有券');
select is(jsonb_array_length(public.game_today() -> 'daily' -> 'quests'), 3, '三个任务');
select is(public.game_claim() -> 'got', '{"items": [], "points": 0, "tickets": 0}'::jsonb, '什么都没做，领不到');
select throws_ok($$ select public.game_draw(1, 0) $$, '22023', 'not_enough_tickets', '没有券不能抽');
select throws_ok($$ select public.game_draw(3, 0) $$, '22023', 'invalid_draw', '只能抽一次或者十次');

-- 打比赛
select pg_temp.quests(1, array['win:1', 'smash:3', 'drill:1']);
select is((public.game_tally(11, 5, 11, 3, 2, 8, false) -> 'daily' ->> 'xp')::int, 0, '没报过比赛，直接报统计不算');
select public.game_finish(1, 11, 5, 11, 10);
select throws_ok($$ select public.game_tally(11, 11, 11, 0, 0, 0, false) $$, '22023', 'invalid_result', '平局不收');
select is(public.game_tally(11, 5, 11, 2, 2, 8, false) -> 'daily' -> 'have', '[1, 2, 0]'::jsonb, '赢了一场、杀球两分');
select is((pg_temp.book(1)).xp, 50 * pg_temp.twice(), '赢一场 20 分，做完一个任务 30 分');
select is(public.game_tally(11, 5, 11, 2, 2, 8, false) -> 'daily' -> 'have', '[1, 2, 0]'::jsonb, '同一场再报不算');
select public.game_finish(1, 11, 5, 11, 10);
select is(public.game_tally(11, 5, 11, 2, 2, 8, false) -> 'daily' -> 'have', '[1, 2, 0]'::jsonb, '20 秒内的第二场不算');
select pg_temp.later(1);
select public.game_finish(1, 5, 11, 11, 10);
select is(public.game_tally(5, 11, 11, 99, 99, 999, false) -> 'daily' -> 'have', '[1, 3, 0]'::jsonb, '杀球最多数到要的个数');

-- 训练：不用另外报
select public.game_drill('smash', 1, 6);
select is(public.game_today() -> 'daily' -> 'have', '[1, 3, 1]'::jsonb, '练过一次，任务自己就完成了');

-- 领取：三个任务 90、七天奖励第一格 30；全清一张券。赛季分到了 100 的话奖励路第一格还有一张
reset role;
create temp table before as select points from public.game_saves where user_id = pg_temp.id(1);
grant select on before to authenticated;
select pg_temp.login(1);
select is((public.game_claim() -> 'got' ->> 'points')::int, 120 + case when pg_temp.twice() = 2 then 30 else 0 end, '领到任务和七天奖励的点数');
select is((public.game_open() ->> 'points')::int - (select points from before), 120 + case when pg_temp.twice() = 2 then 30 else 0 end, '点数真的到账');
select is((pg_temp.book(1)).tickets, 2, '全清一张、奖励路第一格一张');
select is(public.game_claim() -> 'got', '{"items": [], "points": 0, "tickets": 0}'::jsonb, '领过了就没有了');
select is((pg_temp.book(1)).week, 1, '七天奖励走了一格');

-- 联机任务：没有那一场就不算
select pg_temp.quests(1, array['play:2', 'rally:12', 'online:1']);
select pg_temp.later(1);
select public.game_finish(1, 11, 5, 11, 10);
select is(public.game_tally(11, 5, 11, 2, 2, 8, true) -> 'daily' -> 'have', '[1, 8, 0]'::jsonb, '自己说是联机的，没有那一场不算；回合记最长的');
reset role;
insert into public.game_duels (room, a, b) values ('abcdefgh', pg_temp.id(1), pg_temp.id(2));
select pg_temp.login(1);
select pg_temp.later(1);
select public.game_finish(1, 11, 5, 11, 10);
select is(public.game_tally(11, 5, 11, 2, 2, 7, true) -> 'daily' -> 'have', '[2, 8, 1]'::jsonb, '真的打了联机的算');

-- 换日：没领的留着，断了几天接着走
reset role;
update public.game_daily set day = day - 3 where user_id = pg_temp.id(1);
select pg_temp.login(1);
select is(public.game_today() -> 'daily' -> 'have', '[0, 0, 0]'::jsonb, '换了新的三个');
select is((pg_temp.book(1)).points >= 60, true, '那天做完两个没领的，还在待领');
select is((public.game_claim() -> 'got' ->> 'points')::int >= 60, true, '今天还能领');

-- 奖励路：走完一条
reset role;
update public.game_daily set xp = 3000, road = 0, points = 0, coupons = 0, gifts = '{}', tickets = 0 where user_id = pg_temp.id(1);
select pg_temp.login(1);
select is((public.game_claim() -> 'got' ->> 'tickets')::int, 11, '整条路十一张券');
select is((select count(*)::int from jsonb_array_elements_text(public.game_open() -> 'owned') x where x like 'shirt:%'), 2, '两件球衣到手');
select is((pg_temp.book(1)).road, 30, '走到头');
reset role;
update public.game_daily set road = 0 where user_id = pg_temp.id(1);
select pg_temp.login(1);
select is(public.game_claim() -> 'got' -> 'items', '[]'::jsonb, '已经有的东西折成点数');

-- 升级：一级一张，掉下去再升不重复给
reset role;
insert into public.game_ladder (user_id, rating, peak) values (pg_temp.id(1), 250, 250) on conflict (user_id) do update set rating = 250, peak = 250;
select pg_temp.login(1);
select is((public.game_claim() -> 'got' ->> 'tickets')::int, 2, '到三级：两张');
select is((public.game_claim() -> 'got' ->> 'tickets')::int, 0, '不重复给');

-- 抽奖
reset role;
update public.game_daily set tickets = 200, draws = 0, epic = 0, legend = 0 where user_id = pg_temp.id(1);
create temp table luck (n int, r jsonb);
grant all on luck to authenticated;
select pg_temp.login(1);
insert into luck select 1, public.game_draw(1, 0);
select is((select (r -> 'daily' ->> 'tickets')::int from luck where n = 1), 199, '抽一次花一张');
select is((select jsonb_array_length(r -> 'drops') from luck where n = 1), 1, '给一样');
select is(public.game_draw(1, 0) -> 'drops', (select r -> 'drops' from luck where n = 1), '没收到回答再来一次：还是那一样');
select is((pg_temp.book(1)).tickets, 199, '不再花券');
insert into luck select 1 + g, public.game_draw(10, 1 + (g - 1) * 10) from generate_series(1, 19) g;
select is((pg_temp.book(1)).draws, 191, '一共抽了 191 次');
select is((pg_temp.book(1)).tickets, 9, '花了 191 张');
reset role;
select is((select count(*)::int from public.game_draws where user_id = pg_temp.id(1)), 191, '每一次都记着');
select is((select max(gap)::int <= 10 from (select n - lag(n, 1, 0) over (order by n) as gap from public.game_draws where user_id = pg_temp.id(1) and grade >= 2) x), true, '10 次以内必出史诗以上');
select is((select max(gap)::int <= 60 from (select n - lag(n, 1, 0) over (order by n) as gap from public.game_draws where user_id = pg_temp.id(1) and grade = 3) x), true, '60 次以内必出传说');
select is((select count(*)::int from (select item from public.game_draws where user_id = pg_temp.id(1) and item is not null group by item having count(*) > 1) x), 0, '同一样不会抽到两次');
select is((select count(*)::int from public.game_draws where user_id = pg_temp.id(1) and (item is null) <> (points > 0)), 0, '不是东西就是点数');
select is((select bool_and(item = any (s.owned)) from public.game_draws r, public.game_saves s where r.user_id = pg_temp.id(1) and s.user_id = r.user_id and r.item is not null), true, '抽到的都在账号里');
select is((select count(*)::int from public.game_draw_pool p left join public.game_items i on i.id = p.id where i.price is null), 0, '奖池里的都能用点数买到');

-- 没登录时攒的：收一次，有上限
select pg_temp.login(2);
select is((public.game_today('{"tickets": 99, "week": 3, "level": 2, "season": 0, "day": 0}') -> 'daily' ->> 'tickets')::int, 5, '最多带 5 张');
select is((public.game_today('{"tickets": 5}') -> 'daily' ->> 'tickets')::int, 5, '第二次不收');
select is((pg_temp.book(2)).week, 3, '七天奖励接着走');
select pg_temp.login(3);
select throws_ok($$ select public.game_today('{"tickets": "x"}') $$, '22023', 'invalid_daily', '乱写的不收');
select throws_ok($$ select public.game_today('[1]') $$, '22023', 'invalid_daily', '不是一份账的不收');
reset role;
select is((select season from jsonb_to_record((select public.game_daily_json(pg_temp.book(2)))) as x(season int)), public.game_season((now() at time zone 'utc')::date), '现在这一季');

select * from finish();
rollback;
