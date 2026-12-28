-- 捏人多了刘海、后发、挑染和十八项体型：face 那一串从七个数变长（src/game/features.ts）。以前存的七个数照收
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
    from unnest(array['player', 'racket', 'shoes', 'shirt', 'win']) k
    where p_outfit ->> k ~ '^[a-z-]{1,20}$'
      and (k || ':' || (p_outfit ->> k) = any (s.owned)
        or not exists (select 1 from public.game_items i where i.id = k || ':' || (p_outfit ->> k)));
  if p_outfit ->> 'face' ~ '^[0-9]{1,2}([.][0-9]{1,2}){6,47}$' then clean := clean || jsonb_build_object('face', p_outfit ->> 'face'); end if;
  update public.game_saves g set outfit = clean where g.user_id = me returning * into s;
  return public.game_save_json(s);
end
$$;
