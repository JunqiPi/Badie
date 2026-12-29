-- 排位没有真人时：8 秒后给克隆体或电脑对手、怎么记分、打法怎么存、谁不会被克隆
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

delete from public.game_ladder; delete from public.game_queue;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-00000000440' || n)::uuid, 'c' || n || '@test.local' from generate_series(1, 4) n;
insert into public.profiles (id, nickname) select ('00000000-0000-0000-0000-00000000440' || n)::uuid, 'Clo ' || n from generate_series(1, 4) n on conflict (id) do update set nickname = excluded.nickname;
create function pg_temp.login(n int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000440' || n, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.id(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000000440' || n)::uuid $$;
create function pg_temp.rate(n int, r int) returns void language sql security definer as $$
  insert into public.game_ladder (user_id, rating, updated_at) values (('00000000-0000-0000-0000-00000000440' || n)::uuid, r, now() - interval '1 hour')
    on conflict (user_id) do update set rating = excluded.rating, updated_at = excluded.updated_at
$$;
create function pg_temp.old(p interval) returns void language sql security definer as $$
  update public.game_duels set created_at = created_at - p, settled_at = settled_at - p;
  update public.game_queue set joined_at = joined_at - p;
$$;
create function pg_temp.gain(w int, l int) returns int language sql security definer as $$ select public.game_gain(w, l) $$;
-- 等满 8 秒，返回配到的这一场
create function pg_temp.bot(n int) returns jsonb language plpgsql as $$
begin
  perform pg_temp.login(n); perform public.game_unseek(); perform public.game_seek(true); perform pg_temp.old('9 seconds');
  return public.game_seek(true);
end $$;
create function pg_temp.done(d jsonb, mine int, theirs int, how text default 'done') returns jsonb language sql as $$
  select pg_temp.old('3 minutes'); select public.game_duel_end((d ->> 'duel')::uuid, how, mine, theirs);
$$;

-- 权限
set local role anon;
select throws_ok($$ select public.game_seek(true) $$, '42501', null, '没登录不能排位');
select throws_ok($$ select public.game_habit('{}') $$, '42501', null, '没登录不能记打法');
reset role;
select pg_temp.login(1);
select throws_ok($$ select public.game_settle_bot('00000000-0000-0000-0000-000000000000', true) $$, '42501', null, '不能自己叫它算赢');
select throws_ok($$ select public.game_clone_for('00000000-0000-0000-0000-000000000000', 0) $$, '42501', null, '不能查谁和谁分数近');

-- 没有别的玩家：电脑对手
select is(public.game_seek(true), '{"waited": 0}'::jsonb, '先等真人');
select pg_temp.old('9 seconds');
select is(public.game_seek() -> 'duel', null, '没刷新的旧网页照旧等');
create temp table one on commit drop as select public.game_seek(true) j;
select ok((select (j ->> 'house')::int between 1 and 3 and j ->> 'duel' is not null and not j ? 'room' from one), '等了 8 秒，一定有得打');
select is((select pg_temp.done(j, 11, 4) from one) ->> 'change', (select round(pg_temp.gain(0, (j ->> 'house')::int * 100 - 50) * 0.75)::int::text from one), '赢了马上加分，是赢真人的四分之三');
select is((select public.game_duel_end((j ->> 'duel')::uuid, 'done', 11, 0) from one) ->> 'rating', (select public.game_standing() ->> 'rating'), '再报一次不会再加');
select is((public.game_standing()) ->> 'wins', '1', '记一胜');
select is(pg_temp.done(pg_temp.bot(1), 3, 11) ->> 'change', '0', '刚开始的人输了不扣分');

-- 快得不可能的、刚开场就走的、画面坏了的，都不算
create temp table quick on commit drop as select pg_temp.bot(1) j;
select is((select public.game_duel_end((j ->> 'duel')::uuid, 'done', 11, 0) from quick) ->> 'change', '0', '30 秒内赢的不算');
select is((public.game_standing()) ->> 'wins', '1', '也不记胜场');
select is(pg_temp.done(pg_temp.bot(1), 0, 0, 'they_left') ->> 'change', '0', '电脑不会走：作废');

-- 不封顶，输了扣得少
select pg_temp.rate(1, 1600);
select is(pg_temp.done(pg_temp.bot(1), 11, 9) ->> 'rating', '1608', '九级以上赢电脑照样往上走');
select pg_temp.rate(1, 600);
select ok((pg_temp.done(pg_temp.bot(1), 9, 11) ->> 'change')::int between -14 and -5, '600 分输了，扣赢真人的一半');
create temp table gone on commit drop as select pg_temp.bot(1) j;
select ok((select (pg_temp.done(j, 0, 0, 'i_left') ->> 'change')::int from gone) < 0, '打到一半走了算输');

-- 关了网页不报：下次再找人时算输
select pg_temp.rate(1, 600);
create temp table shut on commit drop as select pg_temp.bot(1) j;
select pg_temp.old('5 minutes');
select is((public.game_standing()) ->> 'rating', '600', '可能只是暂停了，先不算');
create temp table shut2 on commit drop as select pg_temp.bot(1) j;
select cmp_ok(((public.game_standing()) ->> 'rating')::int, '<', 600, '又去找人了，上一场算输');
select public.game_duel_end((j ->> 'duel')::uuid, 'i_left', 0, 0) from shut2;

-- 打法
select lives_ok($$ select public.game_habit('{"smash": 0.8}') $$, '还没有存档：不报错');
select public.game_open();
select public.game_habit('{"smash": 0.8, "clear": 0.1, "cross": 7, "evil": 1, "drop": "x"}');
reset role;
select is((select habit from public.game_saves where user_id = pg_temp.id(1)), '{"cross": 1.000, "clear": 0.100, "games": 1, "smash": 0.800}'::jsonb, '只收认识的几项，超出的压回 0 到 1');
select pg_temp.login(1);
select public.game_habit('{"smash": 0.3, "hold": 0.2}');
reset role;
select is((select habit from public.game_saves where user_id = pg_temp.id(1)), '{"hold": 0.200, "cross": 1.000, "clear": 0.100, "games": 2, "smash": 0.650}'::jsonb, '旧的占七成，新的占三成');
select pg_temp.login(1);
select throws_ok($$ select public.game_habit('[]') $$, '22023', 'invalid_result', '格式不对不收');

-- 克隆体：分数近的玩家，用他的人物、加点、打法
select pg_temp.login(2);
select public.game_open();
select pg_temp.rate(1, 600);
select pg_temp.rate(2, 650);
reset role;
update public.game_saves set outfit = '{"racket": "wind"}', trained = '{"power": 3}', habit = '{"smash": 0.9, "games": 4}' where user_id = pg_temp.id(2);
create temp table twin on commit drop as select pg_temp.bot(1) j;
reset role;
grant select on twin to authenticated;
select pg_temp.login(1);
select is((select j ->> 'name' from twin), 'Clo 2', '和分数近的玩家的克隆体打');
select is((select j -> 'clone' from twin), '{"habit": {"games": 4, "smash": 0.9}, "outfit": {"racket": "wind"}, "trained": {"power": 3}}'::jsonb, '用他的人物、加点和打法');
select ok((select not j ? 'room' and not j ? 'house' from twin), '不是真人房间');
select is((select pg_temp.done(j, 11, 7) from twin) ->> 'change', round(pg_temp.gain(600, 650) * 0.75)::int::text, '按他的分数算');
select pg_temp.login(2);
select is((public.game_standing()) - 'rank' - 'week' - 'prize', '{"rating": 650, "level": 7, "peak": 0, "wins": 0, "losses": 0}'::jsonb, '主人的分数不动');
select throws_ok($$ select public.game_duel_end((select (j ->> 'duel')::uuid from twin), 'done', 11, 0) $$, '22023', 'not_found', '主人不能去报这一场');

-- 谁不会被克隆
reset role;
update public.profiles set show_on_boards = false where id = pg_temp.id(2);
select is(pg_temp.bot(1) ->> 'name', null, '关了“在排行榜显示”的不克隆');
reset role;
set local role anon;
select set_config('request.jwt.claims', '', true);
select ok(not public.game_top() @> '[{"name": "Clo 2"}]', '也不上小游戏排行榜');
reset role;
update public.profiles set show_on_boards = true where id = pg_temp.id(2);
insert into public.blocks (blocker, blocked) values (pg_temp.id(2), pg_temp.id(1));
select is(public.game_clone_for(pg_temp.id(1), 600), null, '拉黑了的不克隆');
delete from public.blocks where blocker = pg_temp.id(2);
update auth.users set banned_until = now() + interval '1 day' where id = pg_temp.id(2);
select is(public.game_clone_for(pg_temp.id(1), 600), null, '被封的不克隆');
update auth.users set banned_until = null where id = pg_temp.id(2);
insert into public.game_duels (room, a, bot, clone, theirs, settled_at) select 'abcdefg' || n, pg_temp.id(1), true, pg_temp.id(2), 650, now() from generate_series(2, 3) n;
select is(public.game_clone_for(pg_temp.id(1), 600), null, '一天和同一个人的克隆体最多打三场');
select ok((select j ? 'house' from (select pg_temp.bot(1) j) x), '那就和电脑对手打，不会没得打');

-- 真人来了先配真人
reset role;
delete from public.game_queue;
select pg_temp.login(2);
select public.game_seek(true);
select pg_temp.login(1);
select ok((select j ? 'room' and j ->> 'name' = 'Clo 2' from (select public.game_seek(true) j) x), '有真人就配真人');

-- 删号
reset role;
delete from auth.users where id = pg_temp.id(2);
select is((select count(*)::int from public.game_duels where a = pg_temp.id(1) and bot and clone is null and house is null), 3, '主人删号以后，打过的那几场只留比分');

select * from finish();
rollback;
