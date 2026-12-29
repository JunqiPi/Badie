-- 小游戏的训练：练哪项涨哪项。
-- - 十个球打进几个，就往那项能力上记几点（第二档一点五倍，第三档两倍），记够了涨 1，价钱和 game_train 的一样
-- - 和打比赛挣的点数共用一天 4000 的上限；两次之间至少隔 12 秒（最短的一项也要十几秒）
-- - 上一档进过七个才能记下一档的成绩。比赛、训练都在网页里跑，服务器看不到过程，只限制速度
-- - 式子和网页的 gainOf()、openTo()、trainCost()（src/game/drills.ts、ratings.ts）一样

alter table public.game_saves
  -- 每一项攒了多少、还没涨的，比如 {"power": 7}
  add column reps jsonb not null default '{}',
  -- 每个训练三档的最好成绩，比如 {"smash": [8, 5, 0]}
  add column drills jsonb not null default '{}',
  add column drilled_at timestamptz;

create or replace function public.game_save_json(s public.game_saves)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('points', s.points, 'owed', s.owed, 'owned', to_jsonb(s.owned), 'trained', s.trained, 'reps', s.reps, 'drills', s.drills,
    'outfit', s.outfit, 'open', s.open_level, 'beaten', to_jsonb(s.beaten))
$$;

create function public.game_drill(p_drill text, p_level int, p_hits int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.game_saves;
  today date := (now() at time zone 'utc')::date;
  start constant jsonb := '{"power": 50, "speed": 52, "stamina": 52, "touch": 50, "defence": 50, "craft": 44, "jump": 44}'::jsonb;
  k text := '{"smash": "power", "net": "touch", "drop": "touch", "block": "defence", "corners": "speed", "rally": "stamina", "hold": "craft", "leap": "jump"}'::jsonb ->> p_drill;
  best jsonb;
  got int;
  left_over int;
  now_at int;
  cost int;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if k is null or p_level is null or p_level not between 1 and 3 or p_hits is null or p_hits not between 0 and 10 then
    raise exception 'invalid_drill' using errcode = '22023';
  end if;
  perform public.game_open();
  select * into s from public.game_saves where user_id = me for update;
  if s.drilled_at > now() - interval '12 seconds' then return public.game_save_json(s); end if;
  best := coalesce(s.drills -> p_drill, '[0, 0, 0]'::jsonb);
  -- 前面几档都过了才算
  if exists (select 1 from generate_series(0, p_level - 2) i where (best ->> i)::int < 7) then
    raise exception 'invalid_drill' using errcode = '22023';
  end if;
  best := jsonb_set(best, array[(p_level - 1)::text], to_jsonb(greatest((best ->> (p_level - 1))::int, p_hits)));
  got := least(round(p_hits * (1 + 0.5 * (p_level - 1)))::int, 4000 - case when s.earned_on = today then s.earned_today else 0 end);
  left_over := coalesce((s.reps ->> k)::int, 0) + got;
  now_at := (start ->> k)::int + coalesce((s.trained ->> k)::int, 0);
  loop
    cost := case when now_at < 60 then 10 when now_at < 70 then 20 when now_at < 80 then 40 else 80 end;
    exit when now_at >= 90 or left_over < cost;
    left_over := left_over - cost;
    now_at := now_at + 1;
  end loop;
  update public.game_saves g
    set drills = g.drills || jsonb_build_object(p_drill, best),
        trained = case when now_at > (start ->> k)::int then g.trained || jsonb_build_object(k, now_at - (start ->> k)::int) else g.trained end,
        reps = g.reps || jsonb_build_object(k, case when now_at >= 90 then 0 else left_over end),
        earned_today = case when g.earned_on = today then g.earned_today else 0 end + got,
        earned_on = today,
        drilled_at = now()
    where g.user_id = me returning * into s;
  return public.game_save_json(s);
end
$$;

revoke execute on function public.game_drill(text, int, int) from public, anon, authenticated;
grant execute on function public.game_drill(text, int, int) to authenticated;
