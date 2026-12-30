-- 自建球员的服装。game_buy 已按账号锁行、查价、去重。图案仍走 shirt，抽奖池不变。
alter table public.game_items drop constraint game_items_id_check;
alter table public.game_items add constraint game_items_id_check check (id ~ '^(player|racket|string|shoes|shirt|win|top|bottom|dye):[a-z-]+$');
insert into public.game_items (id, price) values
  ('top:tank', 350), ('top:hood', 650), ('top:jersey', 500), ('top:vest', 850), ('top:jacket', 1100),
  ('bottom:bubble', 400), ('bottom:wide', 300), ('bottom:puff', 500), ('bottom:puffpad', 750),
  ('bottom:pufftall', 950), ('bottom:widepad', 650), ('bottom:slacks', 600),
  ('dye:plum', 100), ('dye:red', 100), ('dye:orange', 100), ('dye:gold', 150), ('dye:jade', 150),
  ('dye:mint', 200), ('dye:ice', 200), ('dye:blue', 250), ('dye:violet', 300), ('dye:pink', 350), ('dye:rose', 400);

-- FeaturesRules.Pack 先写 7 项脸、3 项头发、18 项体型。第 31 项是睫毛。
create function public.game_garment(slot int, choice int)
returns text language sql immutable strict set search_path = '' as $$
  select case
    when slot = 29 then 'top:' || (array['tee','zip','tank','hood','jersey','vest','jacket'])[choice+1]
    when slot = 30 then 'bottom:' || (array['bubble','pants','wide','skirt','puff','puffpad','pufftall','widepad','slacks'])[choice+1]
    when slot in (32,33) then 'dye:' || (array['base','white','plum','red','orange','gold','jade','mint','ice','blue','violet','pink','rose'])[choice+1]
  end
$$;
revoke execute on function public.game_garment(int,int) from public, anon, authenticated;

-- 只保留升级前已穿在云存档上的单品，过去的免费试穿不追扣点数。
with legacy as (
  select s.user_id, array_agg(distinct i.id order by i.id) as items
  from public.game_saves s
  cross join lateral unnest(string_to_array(s.outfit->>'face','.')) with ordinality f(val, slot)
  join public.game_items i on i.id = public.game_garment(f.slot::int, case when f.val ~ '^[0-9]{1,2}$' then f.val::int end)
  where f.slot in (29,30,32,33) and not (i.id = any(s.owned))
  group by s.user_id
)
update public.game_saves s set owned = s.owned || l.items from legacy l where s.user_id = l.user_id;

-- 保留旧客户端的脸和体型，未买的衣物单独回退。
create function public.game_check_wardrobe()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(new.outfit->>'face', '.');
  slot int;
  item text;
begin
  if coalesce(cardinality(parts),0) < 29 then return new; end if;
  foreach slot in array array[29,30,32,33] loop
    if parts[slot] is null then continue; end if;
    item := public.game_garment(slot, case when parts[slot] ~ '^[0-9]{1,2}$' then parts[slot]::int end);
    if item is null or (item not in ('top:tee','top:zip','bottom:pants','bottom:skirt','dye:base','dye:white')
        and not (item = any(new.owned))) then
      parts[slot] := case when slot in (29,30) then '1' else '0' end;
    end if;
  end loop;
  new.outfit := jsonb_set(new.outfit, '{face}', to_jsonb(array_to_string(parts,'.')));
  return new;
end
$$;
revoke execute on function public.game_check_wardrobe() from public, anon, authenticated;
create trigger game_check_wardrobe before insert or update of outfit on public.game_saves
  for each row execute function public.game_check_wardrobe();
