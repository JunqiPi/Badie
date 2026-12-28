// 首页的羽毛球小游戏。没开始时，两个电脑球员在后面自己打；点“开打”先选人、选装备、选对手，再开始。
// 三维部分（three.js、人物模型）用到才下载；浏览器画不了三维就只显示一张图，下面的球馆照常用

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Sound } from '../game/audio';
import { toWorld, type Spot } from '../game/body';
import { aimAt, type Device, type Dir, listen, standAt } from '../game/input';
import type { GameEvent, LoggedShot, Match } from '../game/match';
import { earned, type Outfit } from '../game/kit';
import { ease, finished, LAST, loadProgress, saveProgress, won, type Progress } from '../game/progress';
import { level, overall } from '../game/ratings';
import { RIVALS, type Rival } from '../game/rivals';
import { apart, humanSkill, lookOf, OPPONENTS, playerOf, ratingsOf, skillFor } from '../game/roster';
import type { Stage, View } from '../game/scene/stage';
import { type Intent, spotOf } from '../game/strokes';
import { because, strokeName, tips } from '../game/words';
import { type BarState, type Call, Callout, ControlBar, Energy, HudButton, levelText, PauseMenu, personName, PlayerCard, RallyMap, Score, Shirt, Teach } from './GameHud';
import { useGameSave } from './gameSave';
import { Locker, Points } from './Locker';
import { myName, newCode, Room, roomLink, roomOf, type Friend } from './online';
import { PlayForReal } from './PlayForReal';
import { t, useLocale } from './i18n';
import { Icon } from './icons';
import { Button, toast } from './ui';

type Kit = {
  Stage: typeof import('../game/scene/stage').Stage;
  Match: typeof import('../game/match').Match;
  Sound: typeof import('../game/audio').Sound;
};

let kit: Promise<Kit> | undefined;
const loadKit = () =>
  (kit ??= Promise.all([import('../game/scene/stage'), import('../game/match'), import('../game/audio')]).then(([stage, match, audio]) => {
    match.learn(OPPONENTS);
    return { Stage: stage.Stage, Match: match.Match, Sound: audio.Sound };
  }));

type Lesson = Intent;
/** 这一场的最好成绩；record = 哪几项破了自己的纪录 */
type Best = { smash: number; rally: number; record: ('smash' | 'rally')[]; points: number };
type Point = { mine: boolean; line: string; shots: LoggedShot[]; key: number };
const REST: BarState = { turn: 'wait', strokes: null, canHold: false };
/** 这个对手的名字怎么写：朋友自己起的名字不翻译 */
const nameOf = (r: Rival) => (r.city ? personName(r.name) : r.name);
const wide = () => innerWidth >= 1024;

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** 对手大概值多少总评，算点数用 */
const RIVAL_OVERALL = [42, 49, 56, 63, 70, 75, 81, 85, 89, 91, 91, 93, 94, 94, 96];
/** 能不能画三维；没有显卡的浏览器靠处理器硬算，画得出来但很慢 */
const drawing = (): 'no' | 'slow' | 'yes' => {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return 'no';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const card = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|software|basic render/i.test(card) ? 'slow' : 'yes';
  } catch {
    return 'no';
  }
};

/** 首页上标题卡占的地方：手机上在下半边，宽屏在左下角 */
const clear = () => (innerWidth < 768 ? { x: 0, y: 0.27 } : { x: 0.17, y: 0.05 });
/** 更衣室的选单：手机上在下半边，宽屏在球场两边、不挡人 */
const aside = () => (wide() ? { x: 0, y: 0 } : { x: 0, y: Math.min(0.76, 560 / innerHeight) * 0.41 });
/** 手机上按钮在右下角：球场往上挪一点，自己的脚不被挡住 */
const lifted = () => (wide() ? { x: 0, y: 0 } : { x: 0, y: innerHeight > innerWidth ? 0.07 : 0 });
/** 联机时两边的总评都拉到这么高：谁的球员贵不算数 */
const EVEN = 82;
const evened = (o: Outfit) => level(ratingsOf(o), EVEN);
/** 朋友也当成一个对手来画 */
const rivalOf = (f: Friend): Rival => {
  const p = playerOf(f.outfit.player);
  return { level: 6, name: f.name || t('Your friend'), city: '', at: [0, 0], country: '', path: '', hand: p.hand, line: p.line, skill: skillFor(f.outfit.player, evened(f.outfit)), taste: {}, look: lookOf(f.outfit), style: p.style };
};
type RoomState = { code: string; status: 'waiting' | 'joining' | 'full' | 'failed' | 'left' | 'playing'; again: 'no' | 'me' | 'them' };

export function CourtGame({ children, open = false }: { children: ReactNode; open?: boolean }) {
  useLocale();
  const frame = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const match = useRef<Match | null>(null);
  const sound = useRef<Sound | null>(null);
  const tools = useRef<Kit | null>(null);
  const handler = useRef<(e: GameEvent) => void>(() => {});
  const onFrame = useRef<(stage: Stage) => void>(() => {});
  const visible = useRef(true);
  /** 背景里的对打画得太慢，停在一张画面上，把机器让给网页；真的开打再动起来 */
  const resting = useRef(false);
  const pace = useRef({ from: 0, last: 0, frames: 0 });

  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [wanted, setWanted] = useState(false);
  const [mode, setMode] = useState<'idle' | 'locker' | 'room' | 'play' | 'over'>('idle');
  const room = useRef<Room | null>(null);
  const [online, setOnline] = useState<RoomState | null>(null);
  const round = useRef({ n: 0, me: false, them: false });
  const [progress, setProgress] = useState<Progress>(loadProgress);
  const [rival, setRival] = useState<Rival>(() => OPPONENTS[loadProgress().open - 1]);
  const account = useGameSave();
  /** 更衣室里正在看的那一身 */
  const [trying, setTrying] = useState<Outfit>(() => loadProgress().outfit);
  const [tip, setTip] = useState('');
  const [score, setScore] = useState<[number, number]>([0, 0]);
  const [server, setServer] = useState(1);
  const [point, setPoint] = useState<Point | null>(null);
  const [call, setCall] = useState<Call | null>(null);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [intro, setIntro] = useState(false);
  const [serving, setServing] = useState(false);
  const [rerun, setRerun] = useState(false);
  /** 分与分之间切镜头的那一下转场 */
  const [wipe, setWipe] = useState(0);
  const wiped = useRef(0);
  const [best, setBest] = useState<Best>({ smash: 0, rally: 0, record: [], points: 0 });
  const learned = useRef<Set<Lesson>>(new Set());
  const lessonNow = useRef<Lesson | null>(null);
  const tries = useRef<Record<Lesson, number>>({ deep: 0, attack: 0, soft: 0 });

  // ———— 操作
  const [device, setDevice] = useState<Device>(() => (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys'));
  const control = useRef<{ device: Device; dir: Dir; pointer: { side: 1 | -1; at: Spot } | null }>({ device, dir: { x: 0, y: 0 }, pointer: null });
  const [dir, setDir] = useState<Dir>({ x: 0, y: 0 });
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const [bar, setBar] = useState<BarState>(REST);
  const barKey = useRef('');
  const [run, setRun] = useState(0);
  const [rush, setRush] = useState(0);
  const [menu, setMenu] = useState(false);
  const paused = useRef(false);
  /** 从暂停回来：先慢后快，来得及把手放回键上 */
  const ramp = useRef(1);
  const [last, setLast] = useState<LoggedShot[]>([]);
  const myLegs = useRef<HTMLElement>(null);
  const myLegs2 = useRef<HTMLElement>(null);
  const theirLegs = useRef<HTMLElement>(null);
  const tags = useRef<Partial<Record<Intent | 'aim' | 'ring' | 'stand', HTMLElement | null>>>({});

  const keep = useCallback((next: Progress) => {
    setProgress(next);
    saveProgress(next);
  }, []);

  /** 没人玩的时候：两个对手自己打 */
  const demo = useCallback(() => {
    const { current: s } = stage;
    const { current: k } = tools;
    if (!s || !k) return;
    const at = 4 + Math.floor(Math.random() * 5);
    const other = RIVALS[(at - 4 + 1 + Math.floor(Math.random() * 4)) % 5 + 4];
    const m = new k.Match(RIVALS[at], { demo: other, target: 5 });
    match.current = m;
    s.speed = 1;
    s.ring.strength = 0;
    s.shift = clear();
    s.resize(canvas.current!.clientWidth, canvas.current!.clientHeight);
    s.play(m, RIVALS[at], 'watch', t('You'));
  }, []);

  // 载入：页面先显示图片，空下来再下载三维部分。整个过程只走一次，中途点了“开打”也不重来
  const loading = useRef(false);
  const gone = useRef(false);
  const load = useCallback(async () => {
    if (loading.current || gone.current) return;
    loading.current = true;
    try {
      const k = await loadKit();
      if (gone.current || !canvas.current) return;
      tools.current = k;
      const small = Math.min(innerWidth, innerHeight) < 600;
      sound.current = new k.Sound(loadProgress().muted);
      const s = new k.Stage(canvas.current, {
        sound: sound.current, name: (city) => t(city), calm: calm(), quality: small ? 0.45 : 1,
        onEvent: (e) => handler.current(e),
        onFrame: (x) => onFrame.current(x),
      });
      await s.load('/game/', '#ffe36e');
      if (gone.current) return s.dispose();
      stage.current = s;
      demo();
      s.start();
      setReady(true);
    } catch (error) {
      console.error(error);
      kit = undefined;
      if (!gone.current) setFailed(true);
    }
  }, [demo]);
  useEffect(() => {
    gone.current = false;
    const can = drawing();
    if (can === 'no') {
      setFailed(true);
      return;
    }
    // 要求少动画、省流量、没有显卡的：先只放一张图，点了才下载
    const light = calm() || can === 'slow' || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 200));
    if (!light) idle(() => void load(), { timeout: 1500 });
    return () => {
      gone.current = true;
      loading.current = false;
      stage.current?.dispose();
      stage.current = null;
      sound.current?.close();
      sound.current = null;
    };
  }, [load]);

  // 画布跟着外框变大小；看不见、切到后台就停下来
  useEffect(() => {
    const box = canvas.current;
    if (!box) return;
    const size = new ResizeObserver(() => stage.current?.resize(box.clientWidth, box.clientHeight));
    size.observe(box);
    const run = () => {
      if (visible.current && !document.hidden) {
        if (!resting.current) stage.current?.start();
        sound.current?.resume();
      } else {
        stage.current?.pause();
        sound.current?.suspend();
      }
    };
    const seen = new IntersectionObserver(([entry]) => {
      visible.current = entry.isIntersecting;
      run();
    });
    seen.observe(box);
    document.addEventListener('visibilitychange', run);
    return () => {
      size.disconnect();
      seen.disconnect();
      document.removeEventListener('visibilitychange', run);
    };
  }, []);

  const start = useCallback((next: Rival, saved: Progress, friend?: { first: boolean; target: number }) => {
    const { current: s } = stage;
    const { current: k } = tools;
    if (!s || !k) return;
    sound.current?.unlock();
    const { hand } = playerOf(saved.outfit.player);
    if (!friend) {
      room.current?.quit();
      room.current = null;
      setOnline(null);
    }
    const m = friend
      ? new k.Match(next, { target: friend.target, human: humanSkill(evened(saved.outfit), saved.outfit.player), hand, online: { first: friend.first } })
      : new k.Match(next.level === rival.level ? ease(next, saved.losses) : next, { target: saved.target, human: humanSkill(ratingsOf(saved.outfit), saved.outfit.player), hand });
    match.current = m;
    if (import.meta.env.DEV || import.meta.env.PUBLIC_TRIAL) Object.assign(window, { badieMatch: m, badieStage: s });
    setRival(next);
    setScore([0, 0]);
    setServer(m.server);
    setPoint(null);
    setCall(null);
    setBest({ smash: 0, rally: 0, record: [], points: 0 });
    setTip('');
    setIntro(true);
    setServing(false);
    setMode('play');
    wiped.current = 0;
    setWipe(0);
    setRerun(false);
    learned.current = new Set(saved.taught || friend ? ['deep', 'attack', 'soft'] : []);
    lessonNow.current = null;
    tries.current = { deep: 0, attack: 0, soft: 0 };
    setLesson(null);
    setLast([]);
    setRun(0);
    setRush(0);
    setMenu(false);
    paused.current = false;
    ramp.current = 1;
    control.current.dir = { x: 0, y: 0 };
    control.current.pointer = null;
    barKey.current = '';
    setBar(REST);
    s.speed = 1;
    s.shift = lifted();
    s.resize(canvas.current!.clientWidth, canvas.current!.clientHeight);
    s.ring.strength = 1;
    s.play(m, { ...next, look: apart(next.look, lookOf(saved.outfit)) }, saved.view as View, t('You'), saved.outfit);
    resting.current = false;
    s.start();
    window.setTimeout(() => setIntro(false), 4200);
  }, [rival.level]);

  /** “开打”：先进赛前页，挑好人、装备和对手再开始 */
  const play = () => {
    if (failed) return;
    sound.current?.unlock();
    if (ready) return lock();
    setWanted(true);
    void load();
  };
  // 点了“开打”但还没下载完：下载完马上进去
  useEffect(() => {
    if (ready && wanted) {
      setWanted(false);
      lock();
    }
  }, [ready, wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  /** 更衣室：三维画面里只留自己 */
  const lock = useCallback(() => {
    const { current: s } = stage;
    const { current: k } = tools;
    if (!s || !k) return;
    const saved = loadProgress();
    const m = new k.Match(OPPONENTS[saved.open - 1], { target: 11, hand: playerOf(saved.outfit.player).hand });
    match.current = m;
    room.current?.quit();
    room.current = null;
    setOnline(null);
    setMenu(false);
    paused.current = false;
    setRival((r) => (r.city ? r : OPPONENTS[saved.open - 1]));
    setPoint(null);
    setCall(null);
    setTrying(saved.outfit);
    setMode('locker');
    s.speed = 1;
    s.shift = aside();
    s.resize(canvas.current!.clientWidth, canvas.current!.clientHeight);
    s.play(m, m.rival, 'locker', t('You'), saved.outfit);
    resting.current = false;
    s.start();
  }, []);
  /** 开房间，或者进朋友的房间 */
  const meet = useCallback(async (code: string | null) => {
    lock();
    setMode('room');
    room.current?.quit();
    const saved = loadProgress();
    const at = code ?? newCode();
    setOnline({ code: at, status: code ? 'joining' : 'waiting', again: 'no' });
    const name = await myName();
    if (gone.current) return;
    const change = (status: RoomState['status']) => setOnline((o) => o && { ...o, status });
    round.current = { n: 0, me: false, them: false };
    const now = round.current;
    let friend: { rival: Rival; target: number } | null = null;
    const go = () => {
      if (!friend) return;
      now.me = now.them = false;
      setOnline({ code: at, status: 'playing', again: 'no' });
      // 一场换一个人先发球
      start(friend.rival, loadProgress(), { first: (now.n++ % 2 === 0) === !code, target: friend.target });
    };
    rematch.current = go;
    const r: Room = new Room(at, !code, { name, outfit: saved.outfit, target: saved.target }, {
      joined(f, target) {
        friend = { rival: rivalOf(f), target };
        go();
      },
      left: () => change('left'),
      full: () => change('full'),
      failed: () => change('failed'),
      again() {
        now.them = true;
        if (now.me) go();
        else setOnline((o) => o && { ...o, again: 'them' });
      },
      wire: (w) => match.current?.online && match.current.receive(w),
      lag(s) {
        if (match.current) match.current.lag += (s - match.current.lag) * 0.4;
      },
    });
    room.current = r;
  }, [lock, start]);
  const rematch = useRef<() => void>(() => {});
  const again = () => {
    round.current.me = true;
    room.current?.send({ k: 'again' });
    if (round.current.them) rematch.current();
    else setOnline((o) => o && { ...o, again: 'me' });
  };
  // 从登录页回来（/arena/?locker）直接进更衣室；点了朋友的链接（?room=…）直接进房间
  const invited = useRef(open ? roomOf(location.search) : null);
  useEffect(() => {
    if (!open || !ready) return;
    if (invited.current) void meet(invited.current);
    else lock();
    invited.current = null;
  }, [open, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => room.current?.quit(), []);
  const wear = useCallback((outfit: Outfit) => {
    keep({ ...loadProgress(), outfit });
    account.wear(outfit);
  }, [keep, account.wear]);

  const quit = useCallback(() => {
    room.current?.quit();
    room.current = null;
    setOnline(null);
    setMode('idle');
    setMenu(false);
    paused.current = false;
    setPoint(null);
    setLesson(null);
    lessonNow.current = null;
    demo();
  }, [demo]);

  handler.current = (e) => {
    const m = match.current;
    if (!m || m.demo || mode === 'locker' || mode === 'room') {
      if (m?.demo && e.type === 'over') window.setTimeout(() => match.current === m && demo(), 2600);
      return;
    }
    if (e.type === 'serve') {
      setPoint(null);
      setServing(false);
      // 三种打法都会了：每隔两分多教一样
      const played = m.score[1] + m.score[-1];
      const more = progress.taught && progress.tips < tips.length && played % 2 === 1;
      setTip(more ? tips[progress.tips][control.current.device === 'touch' ? 1 : 0] : '');
      if (more) keep({ ...progress, tips: progress.tips + 1 });
    }
    if (e.type === 'hit' && e.side === -1) {
      setTip('');
      // 对方打出完美杀球：四周的速度线
      if (/smash|kill/.test(e.shot.stroke) && e.quality > 0.9) setRush(m.clock);
    }
    if (e.type === 'bet' && !m.me.dive) setCall({ text: e.right ? t('Read it') : t('Wrong side'), tone: e.right ? 'lime' : 'peach', key: m.clock });
    if (e.type === 'swing' && e.side === 1 && e.why) setCall({ text: e.why === 'early' ? t('Too early') : t('Too late'), tone: 'peach', big: e.why === 'late', key: m.clock });
    if (e.type === 'hit' && e.side === 1) {
      const { stroke } = e.shot;
      const heavy = stroke === 'smash' || stroke === 'jump-smash' || stroke === 'kill';
      const name = t(strokeName[stroke]);
      const kmh = Math.round(e.kmh);
      const speed = t('{n} km/h', { n: kmh });
      const perfect = e.quality > 0.9;
      const off = e.off !== null && Math.abs(e.off) > 0.1 ? (e.off < 0 ? t('Too early') : t('Too late')) : '';
      if (stroke === 'smash' || stroke === 'jump-smash') setBest((b) => ({ ...b, smash: Math.max(b.smash, kmh) }));
      setRun(m.streak);
      const times = m.streak > 1 ? `×${m.streak}` : '';
      const key = m.clock;
      // 停顿、换方向，对方真的跑错了：大字下面带一句，没有大字就晚一点单独说
      const fooled = e.held && m.foe.fooled ? t('They went the wrong way.') : '';
      const big = e.cut || (heavy && perfect && !e.dive);
      if (e.cut) setCall({ text: t('Intercepted'), more: speed, tone: 'hot', big: true, key });
      else if (heavy && perfect && !e.dive) setCall({ text: stroke === 'jump-smash' ? t('Perfect jump smash') : stroke === 'kill' ? t('Perfect net kill') : t('Perfect smash'), more: [speed, fooled || times].filter(Boolean).join('  '), tone: 'hot', big: true, key });
      else if (e.hard > 0.7 && e.clean !== 'rough') setCall({ text: t('Saved it'), more: e.dive ? t('Dive') : times, tone: 'lime', big: true, key });
      else if (e.dive) setCall({ text: t('Dive'), more: off || name, tone: off ? 'peach' : 'lime', key });
      else if (off) setCall({ text: `${name} · ${off}`, tone: 'peach', key });
      else if (perfect) setCall({ text: `${name} · ${t('Perfect')}`, more: times, tone: 'lime', key });
      else setCall({ text: heavy ? `${name} · ${speed}` : name, tone: 'surface', key });
      if (heavy && perfect) setRush(key);
      if (navigator.vibrate && heavy && perfect) navigator.vibrate(18);
      if (fooled && !big) window.setTimeout(() => match.current === m && m.phase === 'rally' && setCall({ text: fooled, tone: 'lime', key: key + 0.1 }), 420);
    }
    if (e.type === 'point') {
      setScore([m.score[1], m.score[-1]]);
      setServer(m.server);
      setCall(null);
      setLesson(null);
      lessonNow.current = null;
      setBest((b) => ({ ...b, rally: Math.max(b.rally, e.shots.length) }));
      setLast(e.shots);
      setRun(m.streak);
      setPoint({ mine: e.to === 1, line: because[e.reason][e.to === 1 ? 0 : 1], shots: e.shots, key: m.clock });
      sound.current?.tick(e.to === 1);
    }
    if (e.type === 'over') {
      const mine = m.score[1];
      const theirs = m.score[-1];
      // 用比对手强很多的球员打，点数少
      const edge = m.online ? 0 : overall(ratingsOf(progress.outfit)) - RIVAL_OVERALL[m.rival.level - 1];
      const points = earned(mine, e.winner === 1, m.rival.level, m.target, edge);
      setPoint(null);
      setBest((b) => {
        // 第一场什么都是纪录，不算
        const record = (['smash', 'rally'] as const).filter((k) => progress[k] > 0 && b[k] > progress[k]);
        const base = { ...progress, taught: true, smash: Math.max(progress.smash, b.smash), rally: Math.max(progress.rally, b.rally) };
        const next = m.online ? base : finished(e.winner === 1 ? won(base, m.rival.level, mine, theirs) : base, m.rival.level, e.winner === 1);
        queueMicrotask(() => keep(next));
        return { ...b, record, points };
      });
      queueMicrotask(() => void account.finish({ level: m.rival.level, mine, theirs, target: m.target, points }));
      setMode('over');
    }
  };

  // 联机：这一帧里要告诉对方的话，画完就发
  const speak = (m: Match) => {
    for (const w of m.wires.splice(0)) room.current?.send(w);
  };

  /** 这一拍会打到哪：鼠标指着哪就是哪；键盘和按钮看方向，没按方向就往对方空着的那边偏一点 */
  const shotAt = (m: Match, intent: Intent, given: Dir | null = null) => {
    const strokes = m.choices;
    const h = control.current;
    if (h.device === 'mouse' && h.pointer?.side === -1 && !given) {
      const a = aimAt(h.pointer.at);
      // 指得越靠后、指着底线正中间都算高远；高慢还是平快看指得多深
      return { aim: a.aim, target: a.target, flat: a.target.d > 6 ? 0.15 : 0.7 };
    }
    const d = given ?? h.dir;
    const empty = m.foe.body.r > 0.25 ? 0.6 : m.foe.body.r < -0.25 ? -0.6 : 0;
    const side = Math.abs(d.x) > 0.15 ? d.x : empty;
    return { aim: side, target: strokes ? spotOf(strokes[intent], side, d.y) : undefined, flat: d.y > 0.3 ? 1 : d.y < -0.3 ? 0 : 0.4 };
  };
  const put = (name: keyof typeof tags.current, p: { x: number; y: number } | null) => {
    const el = tags.current[name];
    if (!el) return;
    el.hidden = !p;
    if (p) el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%)`;
  };

  /** 每帧：场上的落点圈和标签、两边的体力条、操作条上的字 */
  const guide = (m: Match, s: Stage) => {
    const strokes = m.choices;
    const h = control.current;
    const live = !paused.current && !s.replaying;
    const mouse = h.device === 'mouse' && h.pointer?.side === -1;
    const show = live && strokes && m.phase === 'rally';
    if (show && !mouse) {
      const at = { attack: shotAt(m, 'attack').target!, soft: shotAt(m, 'soft').target!, deep: shotAt(m, 'deep').target! };
      s.offer(at);
      // 推和挑的落点差不多深：标签上下错开，不叠在一起
      for (const k of ['attack', 'soft', 'deep'] as const) {
        const p = s.project(toWorld(-1, at[k], 0));
        put(k, { x: p.x, y: p.y + (k === 'deep' ? -1 : 1) * s.renderer.domElement.clientHeight * 0.022 });
      }
    } else {
      s.offer(null);
      for (const k of ['attack', 'soft', 'deep'] as const) put(k, null);
    }
    if (live && strokes && mouse) {
      const a = aimAt(h.pointer!.at);
      s.aimAt(a);
      put('aim', s.project(toWorld(-1, a.target, 0)));
      const el = tags.current.aim;
      const name = t(strokeName[strokes[a.intent]]);
      if (el && el.textContent !== name) el.textContent = name;
      if (m.phase === 'rally') m.show(a.intent, a.aim);
    } else {
      s.aimAt(null);
      put('aim', null);
    }
    // 时机圈旁边：这一拍难在哪
    const c = m.me.contact;
    const word = !live || !s.ring.on || !c ? '' : c.cut ? t('Intercept') : m.me.dive ? t('Dive') : m.me.fooled ? t('Wrong side') : m.me.hard > 0.66 ? t('Hard to reach') : '';
    const ring = tags.current.ring;
    if (ring && word && ring.textContent !== word) ring.textContent = word;
    const ball = word ? s.project(m.shuttle.p) : null;
    put('ring', ball && { x: ball.x, y: ball.y - s.renderer.domElement.clientHeight * 0.085 });
    const { wish } = m.me;
    const stand = tags.current.stand;
    const waiting = live && wish && m.phase === 'rally' && m.hitter === 1;
    if (stand && waiting) {
      const name = wish.d < 2.75 ? t('Take the net') : wish.d > 4.4 ? t('Drop back') : wish.r > 0.3 ? t('Guess right') : wish.r < -0.3 ? t('Guess left') : t('Middle');
      if (stand.textContent !== name) stand.textContent = name;
    }
    const foot = waiting ? s.project(toWorld(1, wish, 0)) : null;
    put('stand', foot && { x: foot.x, y: foot.y + 26 });
    for (const el of [myLegs.current, myLegs2.current]) if (el) el.style.transform = `scaleX(${m.me.body.legs.toFixed(3)})`;
    if (theirLegs.current) theirLegs.current.style.transform = `scaleX(${m.foe.body.legs.toFixed(3)})`;
    const turn = m.phase === 'ready' ? (strokes ? 'serve' : 'wait') : m.phase !== 'rally' ? 'wait' : m.hitter === 1 ? 'place' : 'swing';
    const key = `${turn} ${strokes ? Object.values(strokes).join() : ''} ${m.canPause}`;
    if (key !== barKey.current) {
      barKey.current = key;
      setBar({ turn, strokes, canHold: m.canPause });
    }
  };

  const hit = (intent: Intent, given: Dir | null = null, ago = 0) => {
    const m = match.current;
    if (!m || m.demo || paused.current) return;
    setIntro(false);
    if (stage.current?.replaying) return stage.current.skip();
    if (m.phase === 'dead') return m.skip();
    const a = shotAt(m, intent, given);
    const used = m.press(intent, a.aim, false, stage.current?.speed === 1 ? ago : 0, a.target, a.flat);
    if (used && m.phase === 'rally' && learned.current.size < 3) {
      // 按的不是提示的那种也算数，那一种下次再提示，最多两次
      if (lessonNow.current) {
        const asked = lessonNow.current;
        tries.current[asked] += 1;
        if (tries.current[asked] >= 2) learned.current.add(asked);
      }
      learned.current.add(intent);
      lessonNow.current = null;
      setLesson(null);
    }
  };
  const holdOn = () => {
    const m = match.current;
    if (!m || paused.current || !m.canPause) return;
    const intent = control.current.device === 'mouse' && control.current.pointer ? aimAt(control.current.pointer.at).intent : 'deep';
    if (m.pause(shotAt(m, intent).aim)) setCall({ text: t('Hold'), tone: 'surface', key: m.clock });
  };
  const openMenu = (on: boolean) => {
    setMenu(on);
    // 联机的时候球不等人，菜单只是盖在上面
    if (match.current?.online) return;
    paused.current = on;
    if (!on) ramp.current = 0.15;
  };

  // 第一场的教学：球到面前时放慢，告诉你这一球按哪个键。三种都打过就不再出现
  onFrame.current = (s) => {
    const m = match.current;
    if (!m) return;
    if (m.demo) {
      const now = performance.now();
      const { current: p } = pace;
      if (now - p.last > 1000) Object.assign(p, { from: now, frames: 0 });
      p.last = now;
      p.frames++;
      if (now - p.from < 4000) return;
      if (p.frames < 80) {
        resting.current = true;
        s.pause();
      }
      Object.assign(p, { from: now, frames: 0 });
      return;
    }
    if (mode !== 'play') {
      if (s.speed !== 1) s.speed = 1;
      return;
    }
    if (m.online) speak(m);
    guide(m, s);
    if (paused.current) {
      s.speed = 0;
      return;
    }
    const should = m.phase === 'ready' && m.server === 1 && m.wait <= 0 && !m.serving;
    if (should !== serving) setServing(should);
    if (s.replaying !== rerun) {
      setRerun(s.replaying);
      // 看过回放，得分卡不再出来第二次
      if (!s.replaying) setPoint(null);
    }
    if (m.phase === 'dead' && !m.done && m.wait < 0.3 && wiped.current !== m.score[1] + m.score[-1]) {
      wiped.current = m.score[1] + m.score[-1];
      setWipe(m.clock);
    }
    const missing = learned.current.size < 3;
    const c = m.me.contact;
    const { due } = m;
    if (missing && m.phase === 'rally' && c && due !== null && !m.me.swing && due < 0.5) {
      if (!lessonNow.current) {
        const left = (['deep', 'attack', 'soft'] as Lesson[]).filter((l) => !learned.current.has(l));
        const fits: Lesson[] = c.p.y > 2 ? ['attack', 'soft', 'deep'] : ['deep', 'soft', 'attack'];
        lessonNow.current = fits.find((l) => left.includes(l)) ?? left[0];
        setLesson(lessonNow.current);
      }
      // 越靠近击球点越慢，到了就停住等你
      s.speed = due < 0.06 ? 0 : Math.max(0.14, (due - 0.06) / 0.44);
    } else {
      ramp.current = Math.min(1, ramp.current + 0.02);
      if (s.speed !== ramp.current) s.speed = ramp.current;
    }
  };

  // 操作
  const latest = useRef({ hit, holdOn, openMenu, menu });
  latest.current = { hit, holdOn, openMenu, menu };
  useEffect(() => {
    if (mode !== 'play' || !canvas.current || !tools.current) return;
    const h = control.current;
    const turn = () => (match.current?.phase === 'rally' && match.current.hitter === 1 ? 'place' : 'swing');
    const off = listen(canvas.current, {
      swing: (intent, given, ago) => latest.current.hit(intent, given, ago),
      steer(d, fresh) {
        h.dir = d;
        setDir(d);
        // 自己的球还在飞：方向是选下一拍在哪等。选了就算数，松手也不收回
        if (fresh && turn() === 'place' && (d.x || d.y)) match.current!.place(standAt(d));
      },
      point: (x, y) => {
        h.pointer = stage.current?.pick(x, y) ?? null;
      },
      click() {
        const m = match.current;
        if (!m) return;
        if (turn() === 'place') {
          if (h.pointer?.side === 1) m.place(h.pointer.at);
          return;
        }
        latest.current.hit(h.pointer?.side === -1 ? aimAt(h.pointer.at).intent : 'soft');
      },
      pause: () => latest.current.holdOn(),
      menu: () => latest.current.openMenu(!latest.current.menu),
      stick: setStick,
      device(kind) {
        if (h.device === kind) return;
        h.device = kind;
        setDevice(kind);
      },
    });
    // 切到别的窗口、别的标签：自动暂停
    const away = () => document.hidden && match.current?.phase !== 'over' && !match.current?.online && latest.current.openMenu(true);
    document.addEventListener('visibilitychange', away);
    canvas.current.focus({ preventScroll: true });
    return () => {
      off();
      document.removeEventListener('visibilitychange', away);
    };
  }, [mode]);

  // 全屏时后面的页面不滚
  useEffect(() => {
    if (mode === 'idle') return;
    document.documentElement.dataset.playing = '';
    return () => {
      delete document.documentElement.dataset.playing;
    };
  }, [mode]);
  useEffect(() => {
    if (!call) return;
    const id = window.setTimeout(() => setCall(null), call.big ? 1150 : 760);
    return () => window.clearTimeout(id);
  }, [call]);

  const playing = mode !== 'idle';
  const coaching = lesson !== null;
  const next = OPPONENTS[Math.min(LAST, rival.level + 1) - 1];
  const me = playerOf(progress.outfit.player);
  const victory = score[0] > score[1];
  const inMatch = mode === 'play' || mode === 'over';
  const myRating = overall(online ? evened(progress.outfit) : ratingsOf(progress.outfit));
  const full = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void frame.current?.requestFullscreen?.().catch(() => {});
  };

  return (
    <section
      ref={frame}
      aria-label={t('Badminton game')}
      data-game={mode}
      className={playing ? 'game-shell fixed inset-0 z-50 text-ink' : 'sticker relative isolate h-[clamp(27rem,calc(100svh-7rem-var(--tabbar)),52rem)] overflow-hidden rounded-[28px]! bg-[#17122a]!'}
    >
      <div className={playing ? 'game-court' : 'absolute inset-0'}>
      <picture className={`absolute inset-0 transition-opacity duration-500 ${ready ? 'opacity-0' : ''}`}>
        <source media="(max-aspect-ratio: 1/1)" srcSet="/game/poster-tall.webp" />
        <img src="/game/poster.webp" alt="" className="size-full object-cover" fetchPriority="high" />
      </picture>
      <canvas
        ref={canvas}
        tabIndex={mode === 'play' ? 0 : -1}
        aria-label={t('Badminton game')}
        onClick={mode === 'idle' ? play : undefined}
        className={`absolute inset-0 size-full outline-none select-none ${mode === 'play' ? `touch-none ${device === 'mouse' ? 'cursor-crosshair' : ''}` : mode === 'idle' ? 'cursor-pointer' : ''} ${ready ? '' : 'opacity-0'} transition-opacity duration-500`}
      />

      {mode === 'play' && (
        <div className="pointer-events-none absolute inset-0">
          {(['attack', 'soft', 'deep'] as const).map((k) => (
            <span key={k} hidden ref={(el) => { tags.current[k] = el; }} className={`game-tag ${k === 'attack' ? 'bg-[#ff7d6b]!' : k === 'soft' ? 'bg-lime!' : ''}`}>
              {device !== 'touch' && <b>{{ attack: 'J', soft: 'K', deep: 'L' }[k]}</b>}
              <span className={device === 'touch' ? '' : 'max-xl:hidden'}>{t(strokeName[bar.strokes?.[k] ?? 'net'])}</span>
            </span>
          ))}
          <span hidden ref={(el) => { tags.current.aim = el; }} className="game-tag" />
          <span hidden ref={(el) => { tags.current.stand = el; }} className="game-tag bg-butter!" />
          <span hidden ref={(el) => { tags.current.ring = el; }} className="game-tag bg-[#ff7d6b]!" />
          {rush > 0 && <span key={rush} aria-hidden="true" className="game-rush" onAnimationEnd={() => setRush(0)} />}
          {wipe > 0 && <span key={wipe} aria-hidden="true" className="wipe" onAnimationEnd={(e) => e.target === e.currentTarget && setWipe(0)}><i /></span>}
          {rerun && <p className="chip absolute top-4 left-4 bg-lime px-3! py-1! text-subhead! max-lg:top-20">{t('Replay')}</p>}
          {call && !coaching && !rerun && <Callout call={call} />}
          {stick && <span aria-hidden="true" className="game-stick" style={{ left: stick.x, top: stick.y }}><i style={{ transform: `translate(${Math.max(-34, Math.min(34, stick.dx))}px, ${Math.max(-34, Math.min(34, stick.dy))}px)` }} /></span>}
          <p className="sr-only" role="status">{point ? `${score[0]}–${score[1]}. ${t(point.line)}` : ''}</p>
        </div>
      )}
      </div>

      {mode === 'idle' && ready && (
        <button type="button" onClick={lock} className="press absolute top-3 right-3 flex items-center gap-2.5 rounded-full border-2 border-stroke bg-surface py-1.5 pr-1.5 pl-4 shadow-card sm:top-5 sm:right-5">
          <span className="text-subhead font-bold">{t('Locker')}</span>
          <span className="text-footnote font-bold text-ink-secondary">{personName(me.name)}</span>
          <Points n={account.points} />
        </button>
      )}

      {mode === 'idle' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 grid p-3 sm:p-5 lg:p-7">
          <div className="sticker pointer-events-auto grid max-w-[34rem] justify-items-start gap-4 p-5 sm:p-6 lg:gap-5">
            {children}
            <div className="flex w-full flex-wrap gap-3">
              {!failed && (
                <button type="button" onClick={play} aria-busy={wanted || undefined} className="button button-lg whitespace-nowrap max-sm:flex-auto max-sm:px-4">
                  {wanted ? <span aria-hidden="true" className="size-5 animate-spin rounded-full border-[3px] border-current border-t-transparent" /> : <Icon name="play" className="size-5" />}
                  {t('Play the game')}
                </button>
              )}
              <a href="#courts" className="button button-lg button-quiet whitespace-nowrap max-sm:flex-auto max-sm:px-4">{t('Find a court')}</a>
            </div>
          </div>
        </div>
      )}

      {mode === 'locker' && (
        <Locker
          outfit={progress.outfit} trying={trying} target={progress.target} save={account.save} points={account.points} signedIn={account.signedIn}
          rival={rival} beaten={progress.beaten} onRival={setRival}
          onLook={(kind) => { if (stage.current) stage.current.detail = kind; }}
          onTry={(o) => { setTrying(o); stage.current?.wear(o); }} onWear={wear} onTarget={(target) => keep({ ...progress, target })}
          onBuy={account.buy} onFriend={() => void meet(null)} onPlay={() => start(rival, progress)} onClose={quit}
        />
      )}
      {mode === 'room' && online && <Lobby state={online} onClose={quit} onBack={lock} />}

      {inMatch && (
        <>
          <header className="game-top pointer-events-none grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <div className="flex gap-2">
              {mode === 'play' ? (
                <button type="button" onClick={() => openMenu(true)} className="button button-quiet pointer-events-auto rounded-full! max-lg:size-11 max-lg:min-h-0! max-lg:p-0!">
                  <Icon name="list" className="size-5" /><span className="max-lg:sr-only">{t('Menu')}</span><kbd className="text-footnote font-bold text-ink-secondary max-lg:hidden">Esc</kbd>
                </button>
              ) : <HudButton icon="x" label={t('Leave the game')} onClick={quit} />}
            </div>
            <Score you={score[0]} them={score[1]} name={nameOf(rival)} serving={server === 1} />
            <div className="flex justify-end gap-2">
              <span className="max-lg:hidden"><HudButton icon="expand" label={t('Full screen')} onClick={full} /></span>
              <HudButton
                icon={progress.view === 'first' ? 'user' : 'eye'}
                label={progress.view === 'first' ? t('See the whole court') : t('See through your own eyes')}
                onClick={() => {
                  const view = progress.view === 'first' ? 'behind' : 'first';
                  keep({ ...progress, view });
                  stage.current?.setView(view);
                }}
              />
              <HudButton
                icon={progress.muted ? 'soundOff' : 'sound'}
                label={progress.muted ? t('Turn sound on') : t('Turn sound off')}
                onClick={() => {
                  keep({ ...progress, muted: !progress.muted });
                  sound.current?.mute(!progress.muted);
                }}
              />
            </div>
          </header>

          <PlayerCard side="me" name={personName(me.name)} line={t(me.line)} rating={myRating} look={lookOf(progress.outfit)} legs={myLegs} run={run} action={!online && <button type="button" onClick={() => (mode === 'play' ? openMenu(true) : lock())} className="button button-sm button-quiet">{t('Change player')}</button>}>
            {point && mode === 'play' ? <Recap key={point.key} point={point} /> : tip && mode === 'play' ? <p className="sticker animate-pop bg-butter! p-3.5 text-subhead font-bold text-on-accent">{tip && t(tip)}</p> : null}
          </PlayerCard>
          <PlayerCard side="foe" name={nameOf(rival)} line={t(rival.line)} rating={rival.level} look={rival.look} legs={theirLegs} action={!online && <button type="button" onClick={() => (mode === 'play' ? openMenu(true) : lock())} className="button button-sm button-quiet">{t('Change opponent')}</button>}>
            {last.length > 0 && (
              <div className="sticker grid justify-items-center gap-2 p-3.5">
                <p className="justify-self-start text-footnote font-bold text-ink-secondary">{t('Last rally')}</p>
                <RallyMap shots={last} className="h-52" />
              </div>
            )}
          </PlayerCard>
        </>
      )}

      {mode === 'play' && (
        <>
          {/* 手机上没有两边的卡片：一分结束的小结和提示放在比分下面 */}
          <div className="pointer-events-none absolute inset-x-3 top-[max(4.75rem,calc(env(safe-area-inset-top)+4rem))] grid justify-items-center gap-2 lg:hidden">
            <div className={`flex w-full max-w-xs gap-3 rounded-full border-2${rerun ? ' invisible' : ''} border-stroke bg-surface px-3 py-1`}><div className="flex-1"><Energy legs={myLegs2} /></div>{run > 1 && <b className="text-footnote font-black tabular-nums">×{run}</b>}</div>
            {!coaching && !rerun && (point ? <Recap key={point.key} point={point} /> : intro ? <Intro rival={rival} /> : tip ? <Hint>{t(tip)}</Hint> : null)}
          </div>
          {coaching && lesson && <div className="pointer-events-none absolute inset-x-3 bottom-[max(13.5rem,calc(env(safe-area-inset-bottom)+13rem))] z-10 grid justify-items-center lg:static lg:[grid-area:court] lg:mb-6 lg:self-end"><Teach lesson={lesson} stroke={bar.strokes?.[lesson] ?? null} device={device} /></div>}
          {!coaching && intro && !point && <div className="pointer-events-none z-10 mb-6 hidden self-end justify-self-center [grid-area:court] lg:grid"><Intro rival={rival} /></div>}
          {online?.status === 'left' && <div className="pointer-events-none z-10 self-center justify-self-center [grid-area:court]"><Hint>{t('Your friend has left.')}</Hint></div>}
          <ControlBar bar={bar} device={device} dir={dir} lesson={lesson} onHit={(i) => hit(i)} onHold={holdOn} />
          {menu && <PauseMenu online={Boolean(online)} touch={device === 'touch'} onResume={() => openMenu(false)} onChange={lock} onLeave={quit} />}
        </>
      )}
      {mode === 'over' && (
        <div className="pointer-events-auto z-10 m-auto grid max-h-full w-full max-w-md overflow-y-auto overscroll-contain p-1.5 [grid-area:court] max-lg:-mx-1">
          <Result
            rival={rival} next={next} victory={victory} score={score} best={best} progress={progress}
            onPlay={(r) => start(r, progress)} onLocker={lock} total={account.points}
            online={online} onAgain={again}
          />
        </div>
      )}
    </section>
  );
}

/** 等朋友进来 */
function Lobby({ state, onClose, onBack }: { state: RoomState; onClose: () => void; onBack: () => void }) {
  const url = roomLink(state.code);
  const waiting = state.status === 'waiting';
  async function send() {
    try {
      if (navigator.share) await navigator.share({ text: t('Play badminton with me'), url });
      else {
        await navigator.clipboard.writeText(url);
        toast(t('Copied'));
      }
    } catch {
      // 自己取消了
    }
  }
  return (
    <section aria-labelledby="lobby" className="game-panel game-foe game-ui animate-sheet lg:my-auto">
      <div className="flex items-center gap-2">
        <h2 id="lobby" className="flex-1 text-title3">{t('Play a friend')}</h2>
        <button type="button" onClick={onClose} aria-label={t('Close')} className="button button-quiet size-9 min-h-0! rounded-full! p-0! shadow-none!"><Icon name="x" className="size-4" /></button>
      </div>
      {waiting ? (
        <>
          <p className="text-subhead text-ink-secondary">{t('Send this link. The match starts when your friend opens it.')}</p>
          <input readOnly value={url} aria-label={t('Copy link')} onFocus={(e) => e.target.select()} className="field text-subhead!" />
          <button type="button" autoFocus onClick={send} className="button button-lg w-full"><Icon name="share" className="size-5" />{t('Send the link')}</button>
          <p role="status" className="flex items-center justify-center gap-2 text-footnote font-bold text-ink-secondary"><Spinner />{t('Waiting for your friend')}</p>
        </>
      ) : state.status === 'joining' ? (
        <p role="status" className="flex items-center gap-2 py-3 font-bold"><Spinner />{t('Looking for your friend’s match')}</p>
      ) : (
        <>
          <p role="status" className="py-1 font-bold">{state.status === 'full' ? t('Two people are already playing here.') : state.status === 'left' ? t('Your friend has left.') : t('Couldn’t connect. Check your network and try again.')}</p>
          <button type="button" onClick={onBack} className="button w-full">{t('Locker')}</button>
        </>
      )}
      <p className="text-footnote text-ink-secondary">{t('Both players are evened out to the same overall.')}</p>
    </section>
  );
}

const Spinner = () => <span aria-hidden="true" className="size-4 animate-spin rounded-full border-[3px] border-current border-t-transparent" />;

const Hint = ({ children }: { children: ReactNode }) => (
  <p className="sticker animate-pop max-w-sm px-4 py-2.5 text-center text-subhead font-bold">{children}</p>
);

/** 开场：对手是谁、打法是什么（知道了就有办法打） */
function Intro({ rival }: { rival: Rival }) {
  return (
    <div className="sticker animate-sheet flex w-full max-w-md items-center gap-3 p-3.5">
      <Shirt look={rival.look} n={rival.level} />
      <div className="min-w-0">
        <p className="text-headline">{nameOf(rival)} <span className="text-footnote font-bold text-ink-secondary">{rival.city ? t(rival.city) : t('Online')}</span></p>
        <p className="text-subhead text-ink-secondary">{t(rival.line)}</p>
      </div>
    </div>
  );
}

/** 一分结束：最后几拍的球路图 + 一句话 */
function Recap({ point }: { point: Point }) {
  return (
    <div className="sticker animate-sheet flex w-full max-w-md items-center gap-3.5 p-3">
      <RallyMap shots={point.shots} className="h-28 lg:hidden" />
      <div className="grid min-w-0 gap-1">
        <p className={`chip justify-self-start ${point.mine ? 'bg-lime' : 'bg-peach'}`}>{point.mine ? t('Your point') : t('Their point')}</p>
        <p className="font-bold text-balance">{t(point.line)}</p>
        <p className="text-footnote text-ink-secondary">{t('{n}-shot rally', { n: point.shots.length })}</p>
      </div>
    </div>
  );
}

function Result({ rival, next, victory, score, best, progress, onPlay, onLocker, total, online, onAgain }: {
  rival: Rival;
  next: Rival;
  victory: boolean;
  score: [number, number];
  best: Best;
  progress: Progress;
  onPlay: (rival: Rival) => void;
  onLocker: () => void;
  total: number;
  online: RoomState | null;
  onAgain: () => void;
}) {
  const last = rival.level === LAST;
  const forward = victory && !last ? OPPONENTS[Math.max(next.level, Math.min(progress.open, rival.level + 2)) - 1] : rival;
  async function share() {
    const text = victory ? t('I beat {name} {score} in the Badie badminton game.', { name: nameOf(rival), score: `${score[0]}–${score[1]}` }) : t('Can you beat {name} in the Badie badminton game?', { name: nameOf(rival) });
    const url = 'https://badie.rsvp/';
    try {
      if (navigator.share) await navigator.share({ text, url });
      else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        toast(t('Copied'));
      }
    } catch {
      // 自己取消了
    }
  }
  return (
    <div className="grid gap-4 pb-2">
      <div className="sticker animate-sheet grid gap-4 p-5">
        <div className="flex items-center gap-3">
          <Shirt look={rival.look} n={rival.level} />
          <div className="min-w-0 flex-1">
            <h2 className="text-title2 text-balance">{victory ? t('You beat {name}', { name: nameOf(rival) }) : t('{name} won this one', { name: nameOf(rival) })}</h2>
            <p className="text-footnote font-bold text-ink-secondary">{levelText(rival)}</p>
          </div>
          <p className="text-title font-black tabular-nums">{score[0]}–{score[1]}</p>
        </div>
        {(progress.wins > 1 || progress.days > 1) && (
          <p className="flex flex-wrap gap-1.5">
            {progress.wins > 1 && <span className="chip bg-lime">{t('{n} wins in a row', { n: progress.wins })}</span>}
            {progress.days > 1 && <span className="chip bg-peach">{t('{n} days in a row', { n: progress.days })}</span>}
          </p>
        )}
        <dl className="grid grid-cols-2 gap-2">
          <Stat label={t('Fastest smash')} value={best.smash ? t('{n} km/h', { n: best.smash }) : '–'} tint="bg-butter" record={best.record.includes('smash')} />
          <Stat label={t('Longest rally')} value={t('{n} shot|{n} shots', { n: best.rally })} tint="bg-lavender" record={best.record.includes('rally')} />
        </dl>
        <button type="button" onClick={onLocker} className="press flex items-center gap-2.5 rounded-2xl border-2 border-stroke bg-surface px-3.5 py-2.5 text-left">
          <span className="chip animate-pop gap-1 bg-butter text-on-accent tabular-nums"><Icon name="coins" className="size-4" />+{best.points}</span>
          <span className="min-w-0 flex-1 text-subhead font-bold">{t('Players, rackets, shoes')}</span>
          <span className="text-footnote font-bold text-ink-secondary tabular-nums">{t('{n} points', { n: total })}</span>
          <Icon name="chevronRight" className="size-4 shrink-0" />
        </button>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          {online ? (
            <Button type="button" autoFocus busy={online.again === 'me' && online.status === 'playing'} disabled={online.status !== 'playing'} onClick={onAgain} className="button-lg">
              {online.status !== 'playing' ? t('Your friend has left.') : online.again === 'them' ? t('{name} wants to play again', { name: nameOf(rival) }) : t('Play again')}
            </Button>
          ) : (
          <button type="button" autoFocus onClick={() => onPlay(forward)} className="button button-lg">
            {victory && !last ? (forward.level > 9 ? t('Next: {name}', { name: nameOf(forward) }) : t('Next: {name}, {city}', { name: nameOf(forward), city: t(forward.city) })) : t('Play again')}
          </button>
          )}
          <button type="button" onClick={share} aria-label={t('Share')} className="button button-lg button-quiet aspect-square p-0!"><Icon name="share" className="size-5" /></button>
        </div>
        {!online && <ul className="grid grid-cols-9 gap-1" aria-label={t('Opponents')}>
          {OPPONENTS.map((r) => {
            return (
              <li key={r.level}>
                <button
                  type="button" onClick={() => onPlay(r)}
                  aria-label={`${t('Level {n}', { n: r.level })} · ${nameOf(r)}`} title={`${nameOf(r)}, ${t(r.city)}`}
                  className={`press mx-auto grid aspect-square w-full max-w-9 place-items-center rounded-full border-2 text-footnote font-black ${progress.beaten.includes(r.level) ? 'border-stroke bg-lime text-on-accent' : 'border-stroke bg-surface'}`}
                >
                  {r.level}
                </button>
              </li>
            );
          })}
        </ul>}
      </div>
      <PlayForReal />
    </div>
  );
}

const Stat = ({ label, value, tint, record }: { label: string; value: string; tint: string; record: boolean }) => (
  <div className={`tile relative grid gap-0.5 rounded-2xl! px-3.5 py-2.5 text-on-accent ${tint}`}>
    <dt className="text-footnote font-bold">{label}</dt>
    <dd className="text-title3 font-black tabular-nums">{value}</dd>
    {record && <dd className="chip animate-pop absolute -top-4 right-2 bg-lime">{t('New best')}</dd>}
  </div>
);
