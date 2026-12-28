// 小游戏的统计：只往每天的总数上加一，不带账号、不带编号。该加哪一格在 src/game/tally.ts

import { day, loadProgress } from '../game/progress';
import { began, blank, ended, saw, type Hit, type Memory } from '../game/tally';
import { supabase } from './supabase';

const key = 'badie-game-days';
const phone = () => matchMedia('(pointer: coarse)').matches;

function send(hits: Hit[]) {
  for (const [event, on] of hits) void supabase?.rpc('game_count', { p_event: event, p_phone: phone(), p_day: on }).then(() => {});
}

function step(next: (m: Memory, today: string) => [Memory, Hit[]]) {
  // 试玩包不算；会跑网页脚本的搜索引擎也不算
  if (import.meta.env.PUBLIC_TRIAL || /bot|crawl|spider|lighthouse/i.test(navigator.userAgent)) return;
  try {
    const [memory, hits] = next({ ...blank, ...JSON.parse(localStorage.getItem(key) ?? '{}') }, day(new Date()));
    localStorage.setItem(key, JSON.stringify(memory));
    send(hits);
  } catch {
    // 浏览器不让存：分不出是不是同一个人，就不算
  }
}

export const counts = {
  saw: () => step(saw),
  began: () => step((m, today) => {
    const p = loadProgress();
    return began(m, today, p.taught || p.last !== '' || p.points > 0);
  }),
  ended: () => step(ended),
  half: () => step((m, today) => [m, [['half', today]]]),
};
