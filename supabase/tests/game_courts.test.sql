-- 小游戏的场地：点数够了能买、扣的数对、买了能换上；没买的换不上、留着原来那块；旧客户端不发场地，换别的不会把它弄丢
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000004201', 'c1@test.local'), ('00000000-0000-0000-0000-000000004202', 'c2@test.local');
create function pg_temp.login(n int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000420' || n, 'role', 'authenticated')::text, true);
$$;

select is((select count(*)::int from public.game_items where id like 'court:%'), 4, '价目表里有四块');

select pg_temp.login(1);
select public.game_open();
reset role;
update public.game_saves set points = 700 where user_id = '00000000-0000-0000-0000-000000004201';
select pg_temp.login(1);
select is(public.game_buy('court:school') -> 'owned', '["court:school"]'::jsonb, '买到了');
select is((public.game_open() ->> 'points')::int, 200, '扣了 500');
select is(public.game_wear('{"court":"school"}') -> 'outfit' ->> 'court', 'school', '换上了');
select is(public.game_wear('{"shoes":"court"}') -> 'outfit' ->> 'court', 'school', '旧客户端不发场地，还是原来那块');
select is(public.game_wear('{"court":"club"}') -> 'outfit' ->> 'court', 'school', '没买的换不上，还是原来那块');
select is(public.game_wear('{"court":"neon"}') -> 'outfit' ->> 'court', 'neon', '霓虹馆免费，随时能换回来');

select pg_temp.login(2);
select public.game_open();
select throws_ok($$ select public.game_buy('court:club') $$, null, 'not_enough_points', '点数不够买不了');

select * from finish();
rollback;
