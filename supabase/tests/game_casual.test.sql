-- 普通对战：和排位分开配、放宽得快、不动分、不进榜和战绩、中途走了算对方赢、没人时给电脑、再来一场还是普通对战
begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

delete from public.game_ladder; delete from public.game_queue;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-00000000550' || n)::uuid, 'k' || n || '@test.local' from generate_series(1, 4) n;
insert into public.profiles (id, nickname) select ('00000000-0000-0000-0000-00000000550' || n)::uuid, 'Cas ' || n from generate_series(1, 4) n on conflict (id) do update set nickname = excluded.nickname;
create function pg_temp.login(n int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000550' || n, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.id(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000000550' || n)::uuid $$;
create function pg_temp.rate(n int, r int) returns void language sql security definer as $$
  insert into public.game_ladder (user_id, rating, updated_at) values (('00000000-0000-0000-0000-00000000550' || n)::uuid, r, now() - interval '1 hour')
    on conflict (user_id) do update set rating = excluded.rating, updated_at = excluded.updated_at
$$;
create function pg_temp.old(p interval) returns void language sql security definer as $$
  update public.game_duels set created_at = created_at - p, a_at = a_at - p, b_at = b_at - p, settled_at = settled_at - p;
  update public.game_queue set joined_at = joined_at - p;
$$;
create function pg_temp.clean() returns void language sql security definer as $$ delete from public.game_queue; delete from public.game_duels $$;
create function pg_temp.duel(p uuid) returns public.game_duels language sql security definer as $$ select * from public.game_duels where id = p $$;
create function pg_temp.pair(x int, y int, easy boolean) returns uuid language plpgsql as $$
declare d uuid;
begin
  perform pg_temp.login(x); perform public.game_seek(true, easy);
  perform pg_temp.login(y); d := (public.game_seek(true, easy) ->> 'duel')::uuid;
  return d;
end $$;

-- 权限
set local role anon;
select throws_ok($$ select public.game_seek(true, true) $$, '42501', null, '没登录不能对战');
reset role;

-- 分开配对
select pg_temp.rate(1, 300); select pg_temp.rate(2, 320); select pg_temp.rate(3, 700);
select pg_temp.login(1);
select is(public.game_seek(true, true), '{"waited": 0}'::jsonb, '先等真人');
select pg_temp.login(2);
select is(public.game_seek(true) -> 'duel', null, '找排位的，不会配到找普通对战的');
select is(public.game_seek() -> 'duel', null, '什么都不传也是排位');
create temp table one on commit drop as select public.game_seek(true, true) j;
select is((select j ->> 'name' from one), 'Cas 1', '换成普通对战，马上配上');
select ok((select j -> 'casual' = 'true'::jsonb and j ? 'room' and (j ->> 'host')::boolean is false from one), '写明是普通对战，形状和排位一样');
select pg_temp.login(1);
select is(public.game_seek(true, true) - 'name' - 'host' - 'theirs', (select j - 'name' - 'host' - 'theirs' from one), '另一边问到的是同一场');
select ok(not (public.game_seek(true) ? 'duel'), '这时去找排位，不会拿到普通对战的房间');

-- 打完：不动分，点数以外什么都不变
select pg_temp.clean();
create temp table two on commit drop as select pg_temp.pair(1, 2, true) id;
select pg_temp.old('5 minutes');
select is((select public.game_duel_end(id, 'done', 11, 6) from two) - 'rank', '{"rating": 320, "level": 4, "peak": 0, "wins": 0, "losses": 0, "change": 0}'::jsonb, '赢了不加分，马上就说是 0');
select pg_temp.login(1);
select is((select public.game_duel_end(id, 'done', 6, 11) from two) - 'rank', '{"rating": 300, "level": 4, "peak": 0, "wins": 0, "losses": 0, "change": 0}'::jsonb, '输了不扣分，也不记负场');
select is((select winner from pg_temp.duel((select id from two))), pg_temp.id(2), '记下谁赢');
select is(public.game_standing() ->> 'week', '0', '不算进这周');
select is(public.game_board('week') -> 'rows', '[]'::jsonb, '周榜上没有');
select is(public.game_history(), '[]'::jsonb, '最近的比赛只列排位');
reset role;
select is(public.game_card((select card from public.game_ladder where user_id = pg_temp.id(2))) -> 'form', '[]'::jsonb, '名片上的最近几场也不算');

-- 再来一场还是普通对战
select pg_temp.login(1);
select is((select public.game_again(id) from two), '{"waiting": true}'::jsonb, '先点的人等着');
select pg_temp.login(2);
create temp table more on commit drop as select public.game_again((select id from two)) j;
select ok((select (j ->> 'casual')::boolean and (j ->> 'host')::boolean from more), '新的一场还是普通对战，换人先发球');
select ok((select (pg_temp.duel((j ->> 'duel')::uuid)).casual from more), '库里也这么记');

-- 中途走了
select pg_temp.old('5 minutes');
select is((select public.game_duel_end((j ->> 'duel')::uuid, 'i_left', 3, 5) ->> 'change' from more), '0', '走了不扣分');
select is((select winner from pg_temp.duel((select (j ->> 'duel')::uuid from more))), pg_temp.id(1), '算对方赢');
select is(public.game_standing() ->> 'rating', '320', '分没动');

-- 差得远：排位要等久一点，普通对战几秒就配
select pg_temp.clean();
select is(pg_temp.pair(1, 3, true), null, '差 400 分，一上来先不配');
select pg_temp.old('3 seconds');
select isnt(public.game_seek(true, true) ->> 'duel', null, '等了 3 秒就配上');
select pg_temp.clean();
select is(pg_temp.pair(1, 3, false), null, '排位也先不配');
select pg_temp.old('3 seconds');
select is(public.game_seek(true) -> 'duel', null, '排位 3 秒还不配');

-- 换来换去：从头等起，不会一换就给电脑
select pg_temp.clean();
select pg_temp.login(3);
select public.game_seek(true);
select pg_temp.old('9 seconds');
select is(public.game_seek(true, true), '{"waited": 0}'::jsonb, '从排位换过来，重新等');

-- 没有真人
select pg_temp.old('9 seconds');
create temp table bot on commit drop as select public.game_seek(true, true) j;
select ok((select (j ->> 'casual')::boolean and j ? 'house' and not j ? 'room' from bot), '等了 8 秒给电脑对手');
select pg_temp.old('3 minutes');
select is((select public.game_duel_end((j ->> 'duel')::uuid, 'done', 11, 5) from bot) - 'rank', '{"rating": 700, "level": 8, "peak": 0, "wins": 0, "losses": 0, "change": 0}'::jsonb, '赢了电脑也不加分');
select public.game_seek(true, true);
select pg_temp.old('9 seconds');
create temp table shut on commit drop as select public.game_seek(true, true) j;
select pg_temp.old('5 minutes');
select public.game_seek(true);
select pg_temp.old('9 seconds');
select public.game_seek(true);
select is(public.game_standing() ->> 'rating', '700', '没打完就关了网页，也不扣排位分');
select isnt((select settled_at from pg_temp.duel((select (j ->> 'duel')::uuid from shut))), null, '那一场结掉了');

-- 排位照旧加分；一天五场只数排位
select pg_temp.clean();
do $$
declare d uuid;
begin
  for i in 1..5 loop
    d := pg_temp.pair(1, 2, true);
    perform pg_temp.old('2 minutes');
    perform public.game_duel_end(d, 'done', 11, 3);
    perform pg_temp.login(1);
    perform public.game_duel_end(d, 'done', 3, 11);
  end loop;
end $$;
create temp table counted on commit drop as select pg_temp.pair(1, 2, false) id;
select pg_temp.old('2 minutes');
select is((select public.game_duel_end(id, 'i_left', 0, 5) ->> 'change' from counted)::int < 0, true, '排位走了照扣');
select pg_temp.login(1);
select cmp_ok((public.game_standing() ->> 'rating')::int, '>', 300, '打过五场普通对战，排位赢了照样加分');
select is(public.game_standing() ->> 'wins', '1', '只有排位那一场记胜');

-- 拉黑的不配
reset role;
select pg_temp.clean();
insert into public.blocks (blocker, blocked) values (pg_temp.id(2), pg_temp.id(1));
select is(pg_temp.pair(1, 2, true), null, '拉黑了的，普通对战也不配');

select * from finish();
rollback;
