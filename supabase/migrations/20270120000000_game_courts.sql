-- 场地：四块普通的用点数换，霓虹馆免费（不在表里）。只换样子，不影响球。
-- 价钱在 Kit.cs（KitRules.Courts）里也有一份。
alter table public.game_items drop constraint game_items_id_check;
alter table public.game_items add constraint game_items_id_check check (id ~ '^(player|racket|string|shoes|shirt|win|top|bottom|dye|court):[a-z-]+$');

insert into public.game_items (id, price) values
  ('court:school', 500),
  ('court:club', 500),
  ('court:community', 600),
  ('court:training', 600);

-- 和 20270111 的一样，只多认一个 court。
-- 旧客户端不会发 court：留着存档里原来那块，换件衣服不能把场地弄丢。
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
    from unnest(array['player', 'racket', 'string', 'shoes', 'shirt', 'win', 'court']) k
    where p_outfit ->> k ~ '^[a-z-]{1,20}$'
      and (k || ':' || (p_outfit ->> k) = any (s.owned)
        or not exists (select 1 from public.game_items i where i.id = k || ':' || (p_outfit ->> k)));
  if not (clean ? 'court') and s.outfit ? 'court' then clean := clean || jsonb_build_object('court', s.outfit ->> 'court'); end if;
  if p_outfit ->> 'face' ~ '^[0-9]{1,2}([.][0-9]{1,2}){6,47}$' then clean := clean || jsonb_build_object('face', p_outfit ->> 'face'); end if;
  if p_outfit ->> 'tension' ~ '^(1[89]|2[0-9]|3[0-2])$' then clean := clean || jsonb_build_object('tension', (p_outfit ->> 'tension')::int); end if;
  update public.game_saves g set outfit = clean where g.user_id = me returning * into s;
  return public.game_save_json(s);
end
$$;
