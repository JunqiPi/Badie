-- 小游戏的锦标赛：八个人淘汰，打三场。每一场照旧用 game_finish 报，这里只记名次、发奖金。
-- - 三站：city、national、masters。上一站进过决赛，下一站才算
-- - 奖金和打比赛挣的点数共用一天 4000 的上限；上次领完以后没再报过比赛的，不算
-- - 名次和奖金跟网页的 CUPS、purseOf()（src/game/cup.ts）一样，cup.test.ts 会比对

alter table public.game_saves
  -- 每一站拿过几次冠军、最好第几，比如 {"city": {"wins": 2, "best": 1}}
  add column cups jsonb not null default '{}',
  add column cupped_at timestamptz;

create or replace function public.game_save_json(s public.game_saves)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('points', s.points, 'owed', s.owed, 'owned', to_jsonb(s.owned), 'trained', s.trained, 'reps', s.reps, 'drills', s.drills,
    'cups', s.cups, 'outfit', s.outfit, 'open', s.open_level, 'beaten', to_jsonb(s.beaten))
$$;

create function public.game_cup(p_cup text, p_place int, p_target int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.game_saves;
  today date := (now() at time zone 'utc')::date;
  purse constant jsonb := '{"city": {"1": 200, "2": 80, "4": 30}, "national": {"1": 420, "2": 170, "4": 60}, "masters": {"1": 900, "2": 360, "4": 120}}'::jsonb;
  before constant jsonb := '{"national": "city", "masters": "national"}'::jsonb;
  old jsonb;
  got int;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if p_cup is null or not purse ? p_cup or p_place is null or p_place not in (1, 2, 4, 8) or p_target is null or p_target not in (5, 11, 21) then
    raise exception 'invalid_cup' using errcode = '22023';
  end if;
  perform public.game_open();
  select * into s from public.game_saves where user_id = me for update;
  if before ? p_cup and coalesce((s.cups -> (before ->> p_cup) ->> 'best')::int, 8) > 2 then
    raise exception 'invalid_cup' using errcode = '22023';
  end if;
  -- 打完最后一场才来报。上次领完以后没有新的比赛：重复报的
  if s.finished_at is null or s.finished_at < now() - interval '10 minutes' or s.cupped_at >= s.finished_at then return public.game_save_json(s); end if;
  got := round(coalesce((purse -> p_cup ->> p_place::text)::int, 0) * power(p_target / 11.0, 0.8))::int;
  got := least(got, 4000 - case when s.earned_on = today then s.earned_today else 0 end);
  old := coalesce(s.cups -> p_cup, '{"wins": 0, "best": 8}'::jsonb);
  update public.game_saves g
    set points = g.points + got,
        cups = g.cups || jsonb_build_object(p_cup, jsonb_build_object(
          'wins', (old ->> 'wins')::int + case when p_place = 1 then 1 else 0 end, 'best', least((old ->> 'best')::int, p_place))),
        earned_today = case when g.earned_on = today then g.earned_today else 0 end + got,
        earned_on = today,
        cupped_at = now()
    where g.user_id = me returning * into s;
  return public.game_save_json(s);
end
$$;

revoke execute on function public.game_cup(text, int, int) from public, anon, authenticated;
grant execute on function public.game_cup(text, int, int) to authenticated;
