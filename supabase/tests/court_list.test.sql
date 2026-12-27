-- 球馆名单：访客写名字（限次、名字规则、等级、最多 5 家）、没登录和登录看到的不一样、注册用户写和加球友、
-- 认领、举报、合并球馆、一年后划掉
begin;
create extension if not exists pgtap with schema extensions;
select plan(61);

insert into auth.users (id, email)
  select ('00000000-0000-0000-0000-0000000067' || lpad(n::text, 2, '0'))::uuid, 'cl' || n || '@test.local' from generate_series(1, 8) n;
insert into public.profiles (id, nickname, rating, show_as_regular, discoverable)
  select ('00000000-0000-0000-0000-0000000067' || lpad(n::text, 2, '0'))::uuid, 'Court Fan' || n, 4.33, false, false from generate_series(1, 7) n;
insert into public.admin_users (user_id) values ('00000000-0000-0000-0000-000000006707');
insert into public.venues (id, name, street, city, country_code, source, location)
  select 'v-cl-' || n, 'Court List ' || n, n || ' Net St', 'Irvine', 'US', 'curated', extensions.st_makepoint(-117.8, 33.6 + n * 0.01)::extensions.geography
  from generate_series(1, 12) n;

create table pg_temp.tokens (k text primary key, token text);
grant all on pg_temp.tokens to anon, authenticated;
create function pg_temp.u(n int) returns uuid language sql as $$
  select ('00000000-0000-0000-0000-0000000067' || lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.login(n int) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.visitor() returns void language sql as $$
  select set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role": "anon"}', true);
$$;
create function pg_temp.token(k text) returns text language sql as $$ select token from pg_temp.tokens t where t.k = token.k $$;
-- 像 guest-signup 函数那样写第一个名字（它用服务端密钥），记下凭证
create function pg_temp.guest(k text, venue text default 'v-cl-1', level int default 4, ip text default '203.0.113.7') returns void language sql security definer as $$
  insert into pg_temp.tokens select k, public.court_guest_join(venue, k, level, ip) ->> 'token'
$$;
-- 名单上的名字，按顺序
create function pg_temp.names(venue text default 'v-cl-1', token text default null) returns text[] language sql as $$
  select coalesce(array_agg(x ->> 'name' order by n), '{}') from jsonb_array_elements(public.court_list(venue, token) -> 'names') with ordinality t(x, n)
$$;
create function pg_temp.row_of(k text, venue text default 'v-cl-1', token text default null) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.court_list(venue, token) -> 'names') x where x ->> 'name' = k
$$;

-- ---------------------------------------------------------------------------
-- 没登录：空名单、写名字
-- ---------------------------------------------------------------------------

select pg_temp.visitor();
select is(public.court_list('v-nope'), null, '库里没有的球馆返回 null');
select is(public.court_list('v-cl-1'), '{"total": 0, "names": [], "me": null}'::jsonb, '还没有人写：空名单');
select throws_ok($$ select public.court_guest_join('v-cl-1', 'Tina', 4, '1.2.3.4') $$, '42501', null, '不能绕过人机验证直接写');
select throws_ok($$ select * from public.court_names $$, '42501', null, '表读不了');
select throws_ok($$ select * from public.court_guests $$, '42501', null, '访客的表也读不了');

select lives_ok($$ select pg_temp.guest('Tina') $$, '访客写上名字');
select lives_ok($$ select pg_temp.guest('Old Wang', level := 6) $$, '第二个访客');
select is(pg_temp.names(), array['Tina', 'Old Wang'], '按先后排');
select is(pg_temp.row_of('Tina'), '{"name": "Tina", "level": 4, "member": false, "mine": false}'::jsonb, '没登录只看得到名字和等级，没有 id');
select is(pg_temp.row_of('Tina', token := pg_temp.token('Tina')) -> 'mine', 'true'::jsonb, '带着凭证认得出自己');
select is(public.court_list('v-cl-1', pg_temp.token('Tina')) -> 'me',
          '{"name": "Tina", "level": 4, "member": false, "courts": 1, "limit": 5}'::jsonb, 'me：我是谁、写了几家');
select throws_ok($$ select pg_temp.guest('T') $$, '22023', 'invalid_guest_name', '名字 2–20 个字');
select throws_ok($$ select pg_temp.guest('Call 6265551234') $$, '22023', 'no_contact_info', '名字里不能留电话');
select throws_ok($$ select pg_temp.guest('fuck you') $$, '22023', 'objectionable_content', '不能写脏话');
select throws_ok($$ select pg_temp.guest('Leo', level := 7) $$, '22023', 'invalid_guest_level', '访客只能写 1–6 级');
select throws_ok($$ select pg_temp.guest('Leo', 'v-nope') $$, 'P0002', 'venue_not_found', '没有这家球馆');
reset role;
select is((select count(*)::int from public.court_guests where token_hash = pg_temp.token('Tina')), 0, '库里不存明文凭证');

-- ---------------------------------------------------------------------------
-- 同一个访客写别的球馆
-- ---------------------------------------------------------------------------

select pg_temp.visitor();
select throws_ok($$ select public.court_guest_add('wrong', 'v-cl-2') $$, 'P0002', 'court_guest_not_found', '凭证不对');
select lives_ok($$ select public.court_guest_add(pg_temp.token('Tina'), 'v-cl-' || n) from generate_series(2, 5) n $$, '最多 5 家');
select throws_ok($$ select public.court_guest_add(pg_temp.token('Tina'), 'v-cl-6') $$, '54000', 'too_many_courts', '第 6 家不行');
select lives_ok($$ select public.court_guest_add(pg_temp.token('Tina'), 'v-cl-1', 'Tina L', 5) $$, '已经在名单上的：改名字和等级');
select is(pg_temp.row_of('Tina L', 'v-cl-3') -> 'level', '5'::jsonb, '几家球馆是同一个人，一起改');
select throws_ok($$ select public.court_guest_add(pg_temp.token('Tina'), 'v-cl-1', 'x@y.com', 5) $$, '22023', 'no_contact_info', '改名字也查');
select is((select array_agg(x ->> 'id' order by n) from jsonb_array_elements(public.my_courts(pg_temp.token('Tina'))) with ordinality t(x, n)),
          array['v-cl-1', 'v-cl-2', 'v-cl-3', 'v-cl-4', 'v-cl-5'], '我写过的球馆');
select is(public.my_courts(pg_temp.token('Tina')) -> 0, '{"id": "v-cl-1", "name": "Court List 1", "city": "Irvine", "country": "US", "lat": 33.61, "lon": -117.8, "names": 2}'::jsonb,
          '带城市、位置和人数');
select is(public.my_courts(), '[]'::jsonb, '没写过的是空的');
select lives_ok($$ select public.court_guest_leave(pg_temp.token('Tina'), 'v-cl-5') $$, '从一家划掉');
select is(pg_temp.names('v-cl-5'), '{}'::text[], '划掉了');
select is(public.court_list_counts(array['v-cl-1', 'v-cl-2', 'v-cl-5']), '{"v-cl-1": 2, "v-cl-2": 1}'::jsonb, '几家球馆的人数');

-- 限次：同一个 IP 一小时 20 个（和球群报名分开算）
reset role;
insert into public.guest_signup_ips (ip_hash) select public.guest_token_hash('court 198.51.100.8') from generate_series(1, 20);
select throws_ok($$ select pg_temp.guest('Amy', ip := '198.51.100.8') $$, '54000', 'too_many_signups', '同一个 IP 一小时最多 20 个');

-- ---------------------------------------------------------------------------
-- 注册用户
-- ---------------------------------------------------------------------------

select pg_temp.login(8);
select throws_ok($$ select public.join_court_list('v-cl-1') $$, '42501', 'not_allowed', '还没建资料的不能写');
select pg_temp.login(2);
select throws_ok($$ select public.send_friend_request(pg_temp.u(1)) $$, '42501', 'not_allowed', '写名字以前：陌生人，不能加球友');
select pg_temp.login(1);
select lives_ok($$ select public.join_court_list('v-cl-1') $$, '注册用户写上名字');
select lives_ok($$ select public.join_court_list('v-cl-1') $$, '写两次没关系');
select is(public.court_list('v-cl-1') -> 'me', '{"name": "Court Fan1", "level": 4.33, "member": true, "courts": 1, "limit": 10}'::jsonb, '用昵称和实力');
select is(pg_temp.row_of('Court Fan1'), '{"name": "Court Fan1", "level": 4.33, "member": true, "mine": true}'::jsonb, '自己那一行');
select throws_ok($$ select public.join_court_list('v-cl-' || n) from generate_series(1, 11) n $$, '54000', 'too_many_courts', '注册用户最多 10 家');

select pg_temp.login(2);
select is(pg_temp.row_of('Court Fan1'), jsonb_build_object('name', 'Court Fan1', 'level', 4.33, 'member', true, 'mine', false, 'id', pg_temp.u(1), 'avatar', null, 'friend', null),
          '登录后看别的注册用户：有 id 和好友状态');
select ok(pg_temp.row_of('Tina L') ? 'entry', '访客那一行有举报用的编号');
select is(public.send_friend_request(pg_temp.u(1)), 'requested', '在名单上就能加球友');
select is(pg_temp.row_of('Court Fan1') ->> 'friend', 'sent', '申请了');
select pg_temp.login(1);
select is(public.court_list('v-cl-1') #>> '{names,2,friend}', null, '自己那一行没有好友状态');
select public.leave_court_list('v-cl-1');
select is(pg_temp.names(), array['Tina L', 'Old Wang'], '注册用户划掉');
select public.join_court_list('v-cl-1');

-- 首字母、拉黑、停用
reset role;
update public.profiles set public_initials = true where id = pg_temp.u(1);
select pg_temp.visitor();
select is(pg_temp.names(), array['Tina L', 'Old Wang', 'C. F.'], '选了只显示首字母的：没登录的人看到首字母');
select is(pg_temp.row_of('C. F.'), '{"name": "C. F.", "level": 4.33, "member": true, "mine": false}'::jsonb, '没登录看注册用户：没有 id');
reset role;
insert into public.blocks (blocker, blocked) values (pg_temp.u(1), pg_temp.u(3));
select pg_temp.login(3);
select is(pg_temp.names(), array['Tina L', 'Old Wang'], '被拉黑的看不到');
reset role;
update auth.users set banned_until = now() + interval '1 year' where id = pg_temp.u(1);
select pg_temp.visitor();
select is(pg_temp.names(), array['Tina L', 'Old Wang'], '停用的账号不列');
reset role;
update auth.users set banned_until = null where id = pg_temp.u(1);

-- ---------------------------------------------------------------------------
-- 认领
-- ---------------------------------------------------------------------------

select pg_temp.login(4);
select public.join_court_list('v-cl-2');
select is(public.claim_court_guest('wrong'), 0, '凭证不对：什么都不做');
select is(public.claim_court_guest(pg_temp.token('Tina')), 3, '认领：4 家里有 1 家自己已经写过');
select is(pg_temp.names(), array['Court Fan4', 'Old Wang', 'Court Fan1'], '还在原来的位置，换成昵称');
select is(jsonb_array_length(public.my_courts()), 4, '4 家都是我的');
select is((select count(*)::int from public.favorite_venues where user_id = pg_temp.u(4)), 4, '加进常去球馆');
select is(public.claim_court_guest(pg_temp.token('Tina')), 0, '凭证用过就没了');

-- ---------------------------------------------------------------------------
-- 举报
-- ---------------------------------------------------------------------------

create function pg_temp.report(who int, k text) returns void language plpgsql as $$
begin
  perform pg_temp.login(who);
  perform public.report_court_name((pg_temp.row_of(k) ->> 'entry')::bigint);
end
$$;
reset role;
select pg_temp.guest('Spam Guy');
select pg_temp.report(2, 'Spam Guy');
select is(pg_temp.row_of('Spam Guy'), null, '举报的人马上看不到');
select pg_temp.login(3);
select isnt(pg_temp.row_of('Spam Guy'), null, '别人还看得到');
select pg_temp.report(3, 'Spam Guy'), pg_temp.report(5, 'Spam Guy');
select pg_temp.visitor();
select is(pg_temp.row_of('Spam Guy'), null, '3 个人举报：都看不到了');
select isnt(pg_temp.row_of('Spam Guy', token := pg_temp.token('Spam Guy')), null, '本人还看得到');
select pg_temp.report(7, 'Old Wang');
select pg_temp.visitor();
select is(pg_temp.names(), array['Court Fan4', 'C. F.'], '管理员举报一次就下来');

-- ---------------------------------------------------------------------------
-- 合并球馆、一年后划掉
-- ---------------------------------------------------------------------------

select pg_temp.login(5);
select public.join_court_list('v-cl-9'), public.join_court_list('v-cl-1');
reset role;
update public.venues set merged_into = 'v-cl-1' where id = 'v-cl-9';
select pg_temp.visitor();
select is(pg_temp.names('v-cl-9'), array['Court Fan4', 'C. F.', 'Court Fan5'], '合并的球馆：名单转过去，同一个人只留一行');

reset role;
update public.court_names set joined_at = now() - interval '13 months' where user_id = pg_temp.u(5);
update public.court_guests set created_at = now() - interval '2 days';
delete from public.court_names where guest_id = (select id from public.court_guests where name = 'Old Wang');
do $$ begin execute (select command from cron.job where jobname = 'court-names'); end $$;
select is((select count(*)::int from public.court_names where user_id = pg_temp.u(5)), 0, '写了一年的划掉');
select is((select array_agg(name) from public.court_guests), array['Spam Guy'], '一家都没有的访客删掉');

select * from finish();
rollback;
