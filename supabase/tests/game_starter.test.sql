-- 小游戏送的第一把球拍：只送一次、只有三把能挑、等级分只在没有分的时候带过来、权限
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000003901', 's1@test.local'), ('00000000-0000-0000-0000-000000003902', 's2@test.local'), ('00000000-0000-0000-0000-000000003903', 's3@test.local');
create function pg_temp.login(n int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000390' || n, 'role', 'authenticated')::text, true);
$$;

set local role anon;
select throws_ok($$ select public.game_starter('hammer') $$, '42501', null, '没登录不能领');
reset role;

select pg_temp.login(1);
select throws_ok($$ select public.game_starter('gold') $$, '22023', 'unknown_item', '别的球拍不送');
select throws_ok($$ select public.game_starter(null) $$, '22023', 'unknown_item', '空的不收');
select is(public.game_open() -> 'owned', '[]'::jsonb, '没领成的什么都没多');
select is(public.game_starter('hammer', 125) -> 'owned', '["racket:hammer"]'::jsonb, '挑了铁锤');
select is(public.game_open() -> 'outfit' ->> 'racket', 'hammer', '直接拿在手上');
select is((public.game_standing() ->> 'rating')::int, 125, '没登录时打出来的等级带过来');
select is(public.game_starter('feather', 400) -> 'owned', '["racket:hammer"]'::jsonb, '第二次不送');
select is((public.game_standing() ->> 'rating')::int, 125, '第二次也不改等级');

select pg_temp.login(2);
select is(public.game_starter('even', 99999) -> 'owned', '[]'::jsonb, '均衡本来就有，不重复记');
select is((public.game_standing() ->> 'rating')::int, 400, '等级分最多带 400');

-- 已经打过排位的：等级听服务器的
reset role;
insert into public.game_ladder (user_id, rating, peak, wins, losses) values ('00000000-0000-0000-0000-000000003903', 0, 40, 1, 2);
select pg_temp.login(3);
select is(public.game_starter('feather', 300) -> 'owned', '["racket:feather"]'::jsonb, '球拍照送');
select is((public.game_standing() ->> 'rating')::int, 0, '等级不动');
select throws_ok($$ update public.game_saves set starter = null $$, '42501', null, '不能自己改回没领过');

select * from finish();
rollback;
