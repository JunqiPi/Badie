-- 小游戏的周榜、总榜、好友榜、名片、最近的比赛、再来一场：谁看得到谁、每周只结一次、权限
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000044' || lpad(n::text, 2, '0'))::uuid, 'b' || n || '@test.local' from generate_series(1, 60) n;
insert into public.profiles (id, nickname) select ('00000000-0000-0000-0000-0000000044' || lpad(n::text, 2, '0'))::uuid, 'Bo ' || n from generate_series(1, 60) n
  on conflict (id) do update set nickname = excluded.nickname;
create function pg_temp.id(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000044' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.login(n int) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000044' || lpad(n::text, 2, '0'), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.names(p jsonb) returns text language sql as $$ select string_agg(x ->> 'name', ',' order by n) from jsonb_array_elements(p) with ordinality as t (x, n) $$;
delete from public.game_ladder;
delete from public.game_weeks;

-- 涨了才记，输了不减
insert into public.game_ladder (user_id, rating) values (pg_temp.id(1), 100), (pg_temp.id(2), 500), (pg_temp.id(3), 300);
insert into public.game_saves (user_id, points) values (pg_temp.id(1), 10), (pg_temp.id(2), 0), (pg_temp.id(3), 0);
update public.game_ladder set rating = 130 where user_id = pg_temp.id(1);
update public.game_ladder set rating = 110 where user_id = pg_temp.id(1);
update public.game_ladder set rating = 135 where user_id = pg_temp.id(1);
select results_eq($$ select gained, wins from public.game_weeks where user_id = pg_temp.id(1) $$, $$ values (55, 2) $$, '这周赢了两次，一共 55 分；中间输的不减');
select is(public.game_week('2027-01-04 00:00+00'), '2027-01-04'::date, '周一零点算新的一周');
select is(public.game_week('2027-01-03 23:59+00'), '2026-12-28'::date, '周日还是上一周');

-- 三张榜
select pg_temp.login(1);
select is(pg_temp.names(public.game_board('week') -> 'rows'), 'Bo 1', '周榜只有这周赢过的');
select is(pg_temp.names(public.game_board('all') -> 'rows'), 'Bo 2,Bo 3,Bo 1', '总榜按分数');
select is(pg_temp.names(public.game_board('friends') -> 'rows'), 'Bo 1', '还没有球友，好友榜只有自己');
select ok((public.game_board('week') ->> 'ends')::timestamptz between now() and now() + interval '7 days', '说得出什么时候换周');
select throws_ok($$ select public.game_board('nope') $$, '22023', 'invalid_result', '没有的榜');
select is((public.game_standing() ->> 'week')::int, 55, '自己这周赢了多少');
reset role;
insert into public.friendships (user_a, user_b) values (pg_temp.id(1), pg_temp.id(3));
select pg_temp.login(1);
select is(pg_temp.names(public.game_board('friends') -> 'rows'), 'Bo 3,Bo 1', '好友榜有球友和自己');
select is((public.game_board('friends') -> 'rows' -> 1 ->> 'me')::boolean, true, '认得出自己');
reset role;
update public.profiles set show_on_boards = false where id = pg_temp.id(3);
insert into public.blocks (blocker, blocked) values (pg_temp.id(2), pg_temp.id(1));
select pg_temp.login(1);
select is(pg_temp.names(public.game_board('friends') -> 'rows'), 'Bo 1', '关了“在排行榜显示”的，球友也看不到');
select is(pg_temp.names(public.game_board('all') -> 'rows'), 'Bo 1', '拉黑了我的人看不到');
reset role;
update public.profiles set show_on_boards = true where id = pg_temp.id(3);
delete from public.blocks where blocker = pg_temp.id(2);

-- 50 名以外：给我和前后各一位
insert into public.game_ladder (user_id, rating) select pg_temp.id(n), 1000 + n from generate_series(4, 60) n;
select pg_temp.login(5);
select is(jsonb_array_length(public.game_board('all') -> 'rows'), 50, '榜上 50 名');
select is(pg_temp.names(public.game_board('all') -> 'near'), 'Bo 6,Bo 5,Bo 4', '我在 50 名以外，带上前后');
select is((public.game_board('all') -> 'near' -> 1 ->> 'rank')::int, 56, '名次对');

-- 没登录
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select is(jsonb_array_length(public.game_board('all') -> 'rows'), 50, '没登录能看总榜');
select is(public.game_board('friends') -> 'rows', '[]'::jsonb, '没登录没有好友榜');
select throws_ok($$ select public.game_history() $$, '42501', null, '没登录没有战绩');
select throws_ok($$ select public.game_again('00000000-0000-0000-0000-000000000000') $$, '42501', null, '没登录不能再来一场');
reset role;

-- 名片
select pg_temp.login(1);
select is(public.game_card((select x ->> 'card' from jsonb_array_elements(public.game_board('friends') -> 'rows') x where x ->> 'name' = 'Bo 3')) ->> 'name', 'Bo 3', '榜上点进去看得到名片');
select is(public.game_card('0123456789abcdef'), null, '没有的名片是空的');
select throws_ok($$ select * from public.game_weeks $$, '42501', null, '不能直接读周榜的表');
select throws_ok($$ select public.game_week_close() $$, '42501', null, '不能自己叫它结');
reset role;

-- 结上一周：前三名得点，只结一次
update public.game_weeks set week = week - 7;
insert into public.game_weeks (week, user_id, gained, reached_at) values
  (public.game_week(now()) - 7, pg_temp.id(2), 80, now()), (public.game_week(now()) - 7, pg_temp.id(3), 80, now() - interval '1 hour'), (public.game_week(now()) - 7, pg_temp.id(4), 49, now());
select pg_temp.login(1);
select is(public.game_standing() -> 'prize' ->> 'place', '3', '上周第三');
select is(public.game_standing() -> 'prize' ->> 'points', '200', '第三名 200 点');
reset role;
select results_eq($$ select user_id, points from public.game_saves where user_id in (pg_temp.id(1), pg_temp.id(2), pg_temp.id(3)) order by points $$,
  $$ values (pg_temp.id(1), 210), (pg_temp.id(2), 400), (pg_temp.id(3), 600) $$, '一样多的先到的在前；问了两次也只给一次');
select is((select place from public.game_weeks where user_id = pg_temp.id(4)), null, '不到 50 分的不算');
select pg_temp.login(2);
select is((select x ->> 'medal' from jsonb_array_elements(public.game_board('friends') -> 'rows') x where (x ->> 'me')::boolean), '2', '名字旁边有上周的奖牌');
reset role;

-- 战绩和再来一场
insert into public.game_duels (id, room, a, b, a_how, a_mine, a_theirs, a_at, created_at) values
  ('00000000-0000-0000-0000-000000004499', 'abcdefgh', pg_temp.id(1), pg_temp.id(2), 'done', 11, 7, now(), now() - interval '5 minutes');
select pg_temp.login(2);
select throws_ok($$ select public.game_again('00000000-0000-0000-0000-000000004499') $$, '22023', 'not_found', '自己还没报比分，不能再来');
select lives_ok($$ select public.game_duel_end('00000000-0000-0000-0000-000000004499', 'done', 7, 11) $$, '报了比分');
select results_eq($$ select x ->> 'name', x ->> 'mine', x ->> 'won' from jsonb_array_elements(public.game_history()) x $$, $$ values ('Bo 1', '7', 'false') $$, '战绩里有这一场');
select is(public.game_again('00000000-0000-0000-0000-000000004499'), '{"waiting": true}'::jsonb, '先点的等着');
select pg_temp.login(1);
select is(public.game_again('00000000-0000-0000-0000-000000004499') ->> 'host', 'false', '两边都点了，开新的一场，换对方先发');
select pg_temp.login(2);
select is(public.game_again('00000000-0000-0000-0000-000000004499') ->> 'host', 'true', '另一边问到的是同一场');
select pg_temp.login(3);
select throws_ok($$ select public.game_again('00000000-0000-0000-0000-000000004499') $$, '22023', 'not_found', '别人的比赛不能掺和');
reset role;
select is((select count(*)::int from public.game_duels where id = (select next from public.game_duels where id = '00000000-0000-0000-0000-000000004499')), 1, '只开了一场');

select * from finish();
rollback;
