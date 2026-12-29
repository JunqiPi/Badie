-- 小游戏的球线：选拍以后选线和磅数（18–32 磅）；再加三支好一点的球拍。
-- - 线和球拍一样用点数换，换过的随时能重新穿，磅数不收点数
-- - 价钱在 src/game/strings.ts、kit.ts 里也有一份，arena.test.ts 会比对

alter table public.game_items drop constraint game_items_id_check;
alter table public.game_items add constraint game_items_id_check check (id ~ '^(player|racket|string|shoes|shirt|win):[a-z-]+$');

insert into public.game_items (id, price) values
  ('string:snap', 200),
  ('string:boom', 200),
  ('string:sandy', 200),
  ('string:rope', 200),
  ('racket:anvil', 2500),
  ('racket:dart', 2500),
  ('racket:quill', 2500);

create or replace function public.game_wear(p_outfit jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.game_saves;
  clean jsonb;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  perform public.game_open();
  select * into s from public.game_saves where user_id = me for update;
  select coalesce(jsonb_object_agg(k, p_outfit ->> k), '{}') into clean
    from unnest(array['player', 'racket', 'string', 'shoes', 'shirt', 'win']) k
    where p_outfit ->> k ~ '^[a-z-]{1,20}$'
      and (k || ':' || (p_outfit ->> k) = any (s.owned)
        or not exists (select 1 from public.game_items i where i.id = k || ':' || (p_outfit ->> k)));
  if p_outfit ->> 'face' ~ '^[0-9]{1,2}([.][0-9]{1,2}){6,47}$' then clean := clean || jsonb_build_object('face', p_outfit ->> 'face'); end if;
  if p_outfit ->> 'tension' ~ '^(1[89]|2[0-9]|3[0-2])$' then clean := clean || jsonb_build_object('tension', (p_outfit ->> 'tension')::int); end if;
  update public.game_saves g set outfit = clean where g.user_id = me returning * into s;
  return public.game_save_json(s);
end
$$;
