-- 小游戏：赢下第一球送一把球拍，没登录时打出来的等级登录后带过来。
-- 每个账号一次。球拍只能从起步的三把里挑；等级分只在这个账号还没打过排位、还没有分的时候收，最多 400（打电脑本来也只能升到这儿）

alter table public.game_saves add column starter text;

create function public.game_starter(p_racket text, p_rating int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.game_saves;
  seed int := least(greatest(coalesce(p_rating, 0), 0), 400);
begin
  if me is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  if p_racket is null or p_racket not in ('even', 'hammer', 'feather') then raise exception 'unknown_item' using errcode = '22023'; end if;
  perform public.game_open();
  select * into s from public.game_saves where user_id = me for update;
  if s.starter is not null then return public.game_save_json(s); end if;
  update public.game_saves g
    set starter = p_racket,
        owned = case when p_racket = 'even' or 'racket:' || p_racket = any (g.owned) then g.owned else g.owned || ('racket:' || p_racket) end,
        outfit = g.outfit || jsonb_build_object('racket', p_racket)
    where g.user_id = me returning * into s;
  if seed > 0 then
    insert into public.game_ladder (user_id, rating, peak, updated_at) values (me, seed, seed, now() - interval '1 hour')
      on conflict (user_id) do update set rating = excluded.rating, peak = excluded.peak
      where public.game_ladder.rating = 0 and public.game_ladder.peak = 0 and public.game_ladder.wins = 0 and public.game_ladder.losses = 0;
  end if;
  return public.game_save_json(s);
end
$$;

revoke execute on function public.game_starter(text, int) from public, anon;
grant execute on function public.game_starter(text, int) to authenticated;
