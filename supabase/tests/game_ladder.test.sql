-- 小游戏排位：跟电脑升级、匹配、报分、对不上作废、走人判负、防刷、排行榜、权限
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

insert into auth.users (id, email) select ('00000000-0000-0000-0000-00000000330' || n)::uuid, 'l' || n || '@test.local' from generate_series(1, 4) n;
insert into public.profiles (id, nickname) select ('00000000-0000-0000-0000-00000000330' || n)::uuid, 'Lad ' || n from generate_series(1, 4) n on conflict (id) do update set nickname = excluded.nickname;
create function pg_temp.login(n int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000330' || n, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.id(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000000330' || n)::uuid $$;
create function pg_temp.rate(n int, r int) returns void language sql security definer as $$
  insert into public.game_ladder (user_id, rating, updated_at) values (('00000000-0000-0000-0000-00000000330' || n)::uuid, r, now() - interval '1 hour')
    on conflict (user_id) do update set rating = excluded.rating, updated_at = excluded.updated_at
$$;
create function pg_temp.old(p interval) returns void language sql security definer as $$
  update public.game_duels set created_at = created_at - p, a_at = a_at - p, b_at = b_at - p, settled_at = settled_at - p;
  update public.game_queue set joined_at = joined_at - p;
$$;
-- 两个人配上，返回这场的 id
create function pg_temp.pair(x int, y int) returns uuid language plpgsql as $$
declare d uuid;
begin
  perform pg_temp.login(x); perform public.game_seek();
  perform pg_temp.login(y); d := (public.game_seek() ->> 'duel')::uuid;
  return d;
end $$;

-- 算法
select is(array[public.game_level(0), public.game_level(99), public.game_level(100), public.game_level(799), public.game_level(800), public.game_level(5000)], '{1,1,2,8,9,9}'::int[], '100 分一级，最高九级');
select is(public.game_gain(300, 300), 20, '一样强，赢了加 20');
select cmp_ok(public.game_gain(100, 400), '>', 30, '赢了比自己强的，加得多');
select is(public.game_gain(1500, 0), 5, '赢了弱得多的，只加 5');

-- 权限
set local role anon;
select throws_ok($$ select public.game_seek() $$, '42501', null, '没登录不能排位');
select is(public.game_top(), '[]'::jsonb, '没登录能看排行榜');
reset role;
select pg_temp.login(1);
select throws_ok($$ select * from public.game_ladder $$, '42501', null, '不能直接读分数表');
select throws_ok($$ select public.game_settle('00000000-0000-0000-0000-000000000000') $$, '42501', null, '不能自己叫它结算');

-- 跟电脑打
select is((public.game_standing()), '{"rating": 0, "level": 1, "peak": 0, "wins": 0, "losses": 0, "rank": null, "week": 0, "prize": null}'::jsonb, '刚开始是 1 级');
select is((public.game_climb(1, 11, 5, 11))->>'rating', '25', '赢了电脑加 25');
select is((public.game_climb(1, 11, 5, 11))->>'rating', '25', '40 秒内再报不算');
select throws_ok($$ select public.game_climb(1, 4, 2, 11) $$, '22023', 'invalid_result', '没打完的比分不收');
select pg_temp.rate(1, 390);
select is((public.game_climb(3, 11, 5, 11))->>'rating', '390', '打比自己低级的电脑不加分');
select is((public.game_climb(4, 11, 5, 11))->>'rating', '400', '跟电脑打最多到 400');
select pg_temp.rate(1, 400);
select is((public.game_climb(9, 21, 5, 21))->>'rating', '400', '到了 5 级，再往上要赢真人');

-- 匹配
select pg_temp.rate(1, 300);
select pg_temp.rate(2, 350);
select pg_temp.rate(3, 900);
select pg_temp.login(1);
select is(public.game_seek(), '{"waited": 0}'::jsonb, '没人就等着');
select pg_temp.login(3);
select is(public.game_seek(), '{"waited": 0}'::jsonb, '差得太多，先不配');
select pg_temp.login(2);
create temp table one on commit drop as select public.game_seek() j;
select is((select j ->> 'name' from one), 'Lad 1', '配给分数近的');
select pg_temp.login(1);
select is((public.game_seek())->>'duel', (select j ->> 'duel' from one), '对方再来问，拿到同一场');
select is((public.game_seek())->>'host', 'true', '先来的开房间');
select matches((select j ->> 'room' from one), '^[a-z2-9]{8}$', '房间号对得上网页的格式');

-- 报分
select is((public.game_duel_end((select (j ->> 'duel')::uuid from one), 'done', 11, 8))->'change', 'null'::jsonb, '自己说赢了，先等对方');
select pg_temp.login(2);
select is((public.game_duel_end((select (j ->> 'duel')::uuid from one), 'done', 8, 11))->>'change', '-18', '对方也说输了，马上算');
select is((public.game_duel_end((select (j ->> 'duel')::uuid from one), 'done', 11, 8))->>'rating', '332', '结了以后改口没用');
select pg_temp.login(1);
select is((public.game_standing()) - 'rank' - 'week' - 'prize', '{"rating": 324, "level": 4, "peak": 400, "wins": 1, "losses": 0}'::jsonb, '赢的加 24');
select pg_temp.login(4);
select throws_ok($$ select public.game_duel_end((select (j ->> 'duel')::uuid from one), 'done', 11, 0) $$, '22023', 'not_found', '不是自己的比赛不能报');

-- 都说自己赢了：作废
select pg_temp.login(3);
select public.game_unseek();
create temp table two on commit drop as select pg_temp.pair(1, 2) d;
select public.game_duel_end(d, 'done', 11, 3) from two;
select pg_temp.login(1);
select is((select public.game_duel_end(d, 'done', 11, 3) from two)->>'change', '0', '两边都说自己赢，作废');

-- 对方走了：等一分钟
create temp table three on commit drop as select pg_temp.pair(1, 2) d;
select pg_temp.old('2 minutes');
select is((select public.game_duel_end(d, 'they_left', 5, 3) from three)->'change', 'null'::jsonb, '说对方走了，等一分钟');
select pg_temp.old('61 seconds');
select cmp_ok(((public.game_standing())->>'rating')::int, '>', 333, '没人反对，算赢');
-- 自己走了：马上判负
create temp table four on commit drop as select pg_temp.pair(1, 2) d;
select pg_temp.old('1 minute');
select cmp_ok(((select public.game_duel_end(d, 'i_left', 0, 0) from four)->>'change')::int, '<', 0, '自己走了，马上判负');
create temp table quick on commit drop as select pg_temp.pair(1, 2) d;
select is((select public.game_duel_end(d, 'i_left', 0, 0) from quick)->>'change', '0', '刚连上就退出，不算输');
-- 刚配上对方就没来
create temp table five on commit drop as select pg_temp.pair(1, 2) d;
select public.game_duel_end(d, 'they_left', 0, 0) from five;
select pg_temp.old('61 seconds');
select public.game_standing();
reset role;
select is((select g.winner from public.game_duels g join five on g.id = five.d), null, '没打起来，不算输赢');

-- 防互相送分：同两个人一天 5 场以后不加不减
insert into public.game_duels (room, a, b, winner, settled_at) select 'abcdefg' || n, pg_temp.id(1), pg_temp.id(2), pg_temp.id(1), now() from generate_series(2, 6) n;
select pg_temp.login(1);
create temp table six on commit drop as select pg_temp.pair(1, 2) d;
select pg_temp.old('1 minute');
select is((select public.game_duel_end(d, 'i_left', 0, 0) from six)->>'change', '0', '同两个人打多了不算分');

-- 拉黑的不配在一起，等久了才配差得多的
reset role;
insert into public.blocks (blocker, blocked) values (pg_temp.id(4), pg_temp.id(3));
delete from public.game_queue;
select pg_temp.rate(4, 900);
select pg_temp.login(3);
select public.game_seek();
select pg_temp.login(4);
select is(public.game_seek()->>'duel', null, '拉黑了的不配在一起');
select public.game_unseek();
select pg_temp.rate(4, 0);
reset role;
delete from public.blocks;
select pg_temp.login(4);
select is(public.game_seek()->>'duel', null, '差 900 分，刚来不配');
select pg_temp.old('40 seconds');
select isnt(public.game_seek()->>'duel', null, '等久了，谁都可以');

-- 排行榜
reset role;
select set_config('request.jwt.claims', '', true);
insert into public.game_saves (user_id, outfit) values (pg_temp.id(3), '{"face": "1.1.1.1.1.1.1"}') on conflict (user_id) do update set outfit = excluded.outfit;
set local role anon;
select is(public.game_top()->0, '{"rank": 1, "name": "Lad 3", "level": 9, "rating": 900, "wins": 0, "face": "1.1.1.1.1.1.1", "me": false}'::jsonb, '第一名：昵称、等级、分数和脸，没有别的');
select is((select array_agg((x ->> 'rank')::int order by i) from jsonb_array_elements(public.game_top()) with ordinality t(x, i)), '{1,2,3}'::int[], '按分数排，0 分的不上榜');
reset role;

select * from finish();
rollback;
