import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { supabase } from './supabase';

// 球馆名单的数据（supabase/migrations/20270101000000_court_list.sql）。
// 没注册的人在这台设备上只有一个凭证：在第一家球馆写名字时拿到，写到别的球馆、划掉都凭它，只存在 localStorage

const TOKEN = 'badie.courtGuest';

export type CourtFriend = 'friends' | 'sent' | 'received' | null;

export interface CourtName {
  name: string;
  /** 1–9；注册用户的带小数 */
  level: number;
  /** 是不是注册用户 */
  member: boolean;
  mine: boolean;
  /** 登录后，别的注册用户才有这三项 */
  id?: string;
  avatar?: string | null;
  friend?: CourtFriend;
  /** 登录后，访客那一行举报用 */
  entry?: number;
}

export interface CourtNames {
  total: number;
  names: CourtName[];
  /** 登录的账号，或者这台设备的凭证对应的访客 */
  me: { name: string; level: number; member: boolean; courts: number; limit: number } | null;
}

export interface MyCourt {
  id: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
  /** 名单上几个人 */
  names: number;
}

/** 球馆页“附近的球馆”里选中这一家 */
export const courtPath = (court: Pick<MyCourt, 'id' | 'lat' | 'lon'>) => `/courts/?venue=${encodeURIComponent(court.id)}&at=${court.lat},${court.lon}#near`;

// 浏览器不让存时只在这次打开里有效
let token: string | null | undefined;
let version = 0;
const listeners = new Set<() => void>();
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

/** 名单变了（写上、划掉、认领）：这一页上所有用到的地方重新读 */
export function courtNamesChanged() {
  version += 1;
  listeners.forEach((notify) => notify());
}
export const useCourtNamesVersion = () => useSyncExternalStore(subscribe, () => version, () => 0);

export function courtToken() {
  if (token === undefined) {
    try {
      token = localStorage.getItem(TOKEN);
    } catch {
      token = null;
    }
  }
  return token;
}

export function setCourtToken(next: string | null) {
  token = next;
  try {
    if (next) localStorage.setItem(TOKEN, next);
    else localStorage.removeItem(TOKEN);
  } catch {
    // 存不下：只在这次打开里有效
  }
}

/** 登录了（而且建好资料了）：把这台设备上写的名字变成自己的，球馆加进常去球馆。返回认领了几家 */
export async function claimCourts() {
  const mine = courtToken();
  if (!mine || !supabase) return 0;
  const { data, error } = await supabase.rpc('claim_court_guest', { p_token: mine });
  if (error) return 0;
  setCourtToken(null);
  courtNamesChanged();
  return data as number;
}

/** 从一家球馆划掉 */
export async function leaveCourt(venue: string, member: boolean) {
  const { error } = member
    ? await supabase!.rpc('leave_court_list', { p_venue: venue })
    : await supabase!.rpc('court_guest_leave', { p_token: courtToken(), p_venue: venue });
  if (!error) courtNamesChanged();
  return error;
}

/** 我写过名字的球馆（登录的账号，或者这台设备）。没读到时是 undefined */
export function useMyCourts() {
  const changed = useCourtNamesVersion();
  const [courts, setCourts] = useState<MyCourt[]>();
  const refresh = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.rpc('my_courts', { p_token: courtToken() });
    if (data) setCourts(data as MyCourt[]);
  }, []);
  useEffect(() => void refresh(), [refresh, changed]);
  return { courts, refresh };
}
