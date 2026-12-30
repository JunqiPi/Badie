begin;
create extension if not exists pgtap with schema extensions;
select plan(6);
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000008721','wardrobe@test.local');
insert into public.game_saves(user_id,points) values ('00000000-0000-0000-0000-000000008721', 2100);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000008721","role":"authenticated"}',true);
create function pg_temp.wear(code text) returns text language sql as $$
  select right(public.game_wear(jsonb_build_object('face', '2.1.0.6.4.3.7.1.2.0' || repeat('.10',18) || '.' || code))->'outfit'->>'face',length(code))
$$;
select is(pg_temp.wear('0.3.1.1.0'), '0.3.1.1.0', '初始裙装、睫毛和白色');
select is(pg_temp.wear('6.6.1.9.9'), '1.1.1.0.0', '旧客户端不能直接换付费款');
select is((public.game_buy('top:jacket')->>'points')::int, 1000, '上衣按服务器价扣点');
select is((public.game_buy('dye:blue')->>'points')::int, 750, '买一次蓝色');
select is((public.game_buy('dye:blue')->>'points')::int, 750, '重试不重复扣点');
select is(pg_temp.wear('6.6.1.9.9'), '6.1.1.9.9', '上下装共用配色，未买下装仍锁定');
select * from finish();
rollback;
