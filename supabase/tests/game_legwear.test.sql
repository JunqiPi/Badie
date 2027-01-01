begin;
create extension if not exists pgtap with schema extensions;
select plan(8);
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000008722','legwear@test.local');
insert into public.game_saves(user_id,points) values ('00000000-0000-0000-0000-000000008722', 2200);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000008722","role":"authenticated"}',true);
create function pg_temp.wear(code text) returns text language sql as $$
  select right(public.game_wear(jsonb_build_object('face', '2.1.0.6.4.3.7.1.2.0' || repeat('.10',18) || '.' || code))->'outfit'->>'face',length(code))
$$;
select is(pg_temp.wear('0.3.1.1.0'), '0.3.1.1.0', '没有腿部两项的旧存档照收');
select is(pg_temp.wear('1.1.0.0.0.2.1'), '1.1.0.0.0.2.1', '堆堆袜和白色不要钱');
select is(pg_temp.wear('1.1.0.0.0.6.0'), '1.1.0.0.0.0.0', '没买的压力裤换回下装配的那款');
select is((public.game_buy('top:bomber')->>'points')::int, 700, '新上衣按服务器价扣点');
select is((public.game_buy('legs:tights')->>'points')::int, 400, '压力裤按服务器价扣点');
select is(pg_temp.wear('7.1.0.0.0.6.0'), '7.1.0.0.0.6.0', '买了就穿得上');
select throws_ok($$ select public.game_buy('bottom:belted') $$, null, 'not_enough_points', '点数不够买不了');
select is(right(pg_temp.wear('1.1.0.0.0.99.99'), 13), '1.1.0.0.0.0.0', '认不出来的编号当没穿');
select * from finish();
rollback;
