-- 小游戏：新上衣、新下装，和单独一栏的腿部（袜子、压力裤、护膝）。价钱和游戏里的 FeaturesRules 一样，DailyCheck 会比对
alter table public.game_items drop constraint game_items_id_check;
alter table public.game_items add constraint game_items_id_check check (id ~ '^(player|racket|string|shoes|shirt|win|top|bottom|legs|dye|court):[a-z-]+$');
insert into public.game_items (id, price) values
  ('top:bomber', 1500), ('top:shell', 1300), ('top:slouch', 800), ('top:puffer', 950), ('top:armlet', 900),
  ('bottom:belted', 650), ('bottom:swing', 550),
  ('legs:long', 150), ('legs:calf', 200), ('legs:capri', 250), ('legs:tights', 300), ('legs:single', 400),
  ('legs:pads', 350), ('legs:longpads', 450), ('legs:warmers', 500);

-- 第 34 项是腿部（0 = 照下装配，1 起是第几款），第 35 项是它的颜色
create or replace function public.game_garment(slot int, choice int)
returns text language sql immutable strict set search_path = '' as $$
  select case
    when slot = 29 then 'top:' || (array['tee','zip','tank','hood','jersey','vest','jacket','bomber','shell','slouch','puffer','armlet'])[choice+1]
    when slot = 30 then 'bottom:' || (array['bubble','pants','wide','skirt','puff','puffpad','pufftall','widepad','slacks','belted','swing'])[choice+1]
    when slot = 34 then 'legs:' || (array['bare','slouch','long','calf','capri','tights','single','pads','longpads','warmers'])[choice]
    when slot in (32,33,35) then 'dye:' || (array['base','white','plum','red','orange','gold','jade','mint','ice','blue','violet','pink','rose'])[choice+1]
  end
$$;

create or replace function public.game_check_wardrobe()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(new.outfit->>'face', '.');
  slot int;
  item text;
begin
  if coalesce(cardinality(parts),0) < 29 then return new; end if;
  foreach slot in array array[29,30,32,33,34,35] loop
    if parts[slot] is null or (slot = 34 and parts[slot] = '0') then continue; end if;
    item := public.game_garment(slot, case when parts[slot] ~ '^[0-9]{1,2}$' then parts[slot]::int end);
    if item is null or (item not in ('top:tee','top:zip','bottom:pants','bottom:skirt','legs:bare','legs:slouch','dye:base','dye:white')
        and not (item = any(new.owned))) then
      parts[slot] := case when slot in (29,30) then '1' else '0' end;
    end if;
  end loop;
  new.outfit := jsonb_set(new.outfit, '{face}', to_jsonb(array_to_string(parts,'.')));
  return new;
end
$$;
