// 首页的羽毛球小游戏。没开始时，两个电脑球员在后面自己打；点“开打”就全屏玩。
// 三维部分（three.js、人物模型）用到才下载；浏览器画不了三维就只显示一张图，下面的球馆照常用

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Sound } from '../game/audio';
import type { GameEvent, LoggedShot, Match } from '../game/match';
import { earned, type Outfit } from '../game/kit';
import { ease, finished, LAST, loadProgress, saveProgress, won, type Progress } from '../game/progress';
import { level, overall } from '../game/ratings';
import { RIVALS, type Rival } from '../game/rivals';
import { apart, humanSkill, lookOf, OPPONENTS, playerOf, ratingsOf, skillFor } from '../game/roster';
import type { Stage, View } from '../game/scene/stage';
import type { Intent } from '../game/strokes';
import { because, lessons, strokeName, tips } from '../game/words';
import { useGameSave } from './gameSave';
import { Locker, Points } from './Locker';
import { myName, newCode, Room, roomLink, roomOf, type Friend } from './online';
import { PlayForReal } from './PlayForReal';
import { t, useLocale } from './i18n';
import { Icon, type IconName } from './icons';
import { Button, toast } from './ui';

type Kit = {
  Stage: typeof import('../game/scene/stage').Stage;
  Match: typeof import('../game/match').Match;
  Sound: typeof import('../game/audio').Sound;
  listen: typeof import('../game/input').listen;
};

let kit: Promise<Kit> | undefined;
const loadKit = () =>
  (kit ??= Promise.all([import('../game/scene/stage'), import('../game/match'), import('../game/audio'), import('../game/input')]).then(([stage, match, audio, input]) => {
    match.learn(OPPONENTS);
    return { Stage: stage.Stage, Match: match.Match, Sound: audio.Sound, listen: input.listen };
  }));

type Lesson = Intent;
/** 这一场的最好成绩；record = 哪几项破了自己的纪录 */
type Best = { smash: number; rally: number; record: ('smash' | 'rally')[]; points: number };
type Point = { mine: boolean; line: string; shots: LoggedShot[]; key: number };
type Call = { text: string; tone: 'lime' | 'surface' | 'peach'; key: number };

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
/** 更衣室的选单：手机上在下面，宽屏在右边 */
const aside = () => (innerWidth < 768 ? { x: 0, y: Math.min(0.76, 528 / innerHeight) * 0.41 } : { x: -0.16, y: 0 });
/** 联机时两边的总评都拉到这么高：谁的球员贵不算数 */
const EVEN = 82;
const evened = (o: Outfit) => level(ratingsOf(o), EVEN);
/** 朋友也当成一个对手来画 */
const rivalOf = (f: Friend): Rival => {
  const p = playerOf(f.outfit.player);
  return { level: 6, name: f.name || t('Your friend'), city: '', at: [0, 0], country: '', path: '', hand: p.hand, line: p.line, skill: skillFor(f.outfit.player, evened(f.outfit)), taste: {}, look: lookOf(f.outfit), style: p.style };
};
type RoomState = { code: string; status: 'waiting' | 'joining' | 'full' | 'failed' | 'left' | 'playing'; again: 'no' | 'me' | 'them' };
/** 1–9 级是球馆里的人，后面是世界巡回赛 */
const levelText = (r: Rival) => !r.city ? t('Online') : (r.level > 9 ? t('World Tour') : `${t('Level {n}', { n: r.level })} · ${t(r.city)}`);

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
    if (import.meta.env.DEV) Object.assign(window, { badieMatch: m });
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
    s.speed = 1;
    s.shift = { x: 0, y: 0 };
    s.resize(canvas.current!.clientWidth, canvas.current!.clientHeight);
    // 时机圈：刚开始画得明显，等级高了就淡，靠自己看球
    s.ring.strength = next.level <= 2 ? 1 : next.level <= 4 ? 0.75 : 0.45;
    s.play(m, { ...next, look: apart(next.look, lookOf(saved.outfit)) }, saved.view as View, t('You'), saved.outfit);
    resting.current = false;
    s.start();
    window.setTimeout(() => setIntro(false), 4200);
  }, [rival.level]);

  const play = () => {
    if (failed) return;
    sound.current?.unlock();
    if (!ready) {
      setWanted(true);
      void load();
      return;
    }
    start(rival, progress);
  };
  // 点了“开打”但还没下载完：下载完马上开始
  useEffect(() => {
    if (ready && wanted) {
      setWanted(false);
      start(rival, progress);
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
      setTip(more ? tips[progress.tips] : '');
      if (more) keep({ ...progress, tips: progress.tips + 1 });
    }
    if (e.type === 'hit' && e.side === -1) setTip('');
    if (e.type === 'hit' && e.side === 1) {
      const hard = e.shot.stroke === 'smash' || e.shot.stroke === 'jump-smash';
      const name = t(strokeName[e.shot.stroke]);
      const kmh = Math.round(e.kmh);
      const early = e.off !== null && Math.abs(e.off) > 0.12 ? (e.off < 0 ? t('Too early') : t('Too late')) : '';
      if (hard) setBest((b) => ({ ...b, smash: Math.max(b.smash, kmh) }));
      const run = stage.current?.streak ?? 0;
      const times = run > 2 ? ` ×${run}` : '';
      setCall({
        text: early ? `${name} · ${early}` : (hard ? `${name} · ${t('{n} km/h', { n: kmh })}` : name) + times,
        tone: early ? 'peach' : e.clean === 'clean' ? 'lime' : 'surface',
        key: m.clock,
      });
      if (navigator.vibrate && hard && e.clean === 'clean') navigator.vibrate(14);
    }
    if (e.type === 'point') {
      setScore([m.score[1], m.score[-1]]);
      setServer(m.server);
      setCall(null);
      setLesson(null);
      lessonNow.current = null;
      setBest((b) => ({ ...b, rally: Math.max(b.rally, e.shots.length) }));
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

  // 第一场的教学：球到面前时放慢，告诉你这一球划哪边。三种都打过就不再出现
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
    if (m.online) speak(m);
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
    } else if (s.speed !== 1) s.speed = 1;
  };

  // 操作
  useEffect(() => {
    if (mode !== 'play' || !canvas.current || !tools.current) return;
    const off = tools.current.listen(canvas.current, {
      swing(intent, aim, held, ago, target) {
        const m = match.current;
        if (!m) return;
        setIntro(false);
        if (stage.current?.replaying) {
          stage.current.skip();
          return;
        }
        if (m.phase === 'dead') {
          m.skip();
          return;
        }
        const used = m.press(intent, aim, held, stage.current?.speed === 1 ? ago : 0, target);
        if (used && m.phase === 'rally' && learned.current.size < 3) {
          // 划的不是提示的那种也算数，那一种下次再提示，最多两次
          if (lessonNow.current) {
            const asked = lessonNow.current;
            tries.current[asked] += 1;
            if (tries.current[asked] >= 2) learned.current.add(asked);
          }
          learned.current.add(intent);
          lessonNow.current = null;
          setLesson(null);
        }
      },
      hold: (on) => match.current?.hold(on),
      aim(at) {
        stage.current?.aimAt(match.current?.phase === 'dead' ? null : at);
        if (at) match.current?.show(at.intent, at.aim);
      },
      place(at) {
        match.current?.place(at && { r: at.right * 1.7, d: 3.45 + at.back * 1.9 });
      },
      turn: () => (match.current?.phase === 'rally' && match.current.hitter === 1 ? 'place' : 'swing'),
      quit,
    });
    canvas.current.focus({ preventScroll: true });
    return off;
  }, [mode, quit]);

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
    const id = window.setTimeout(() => setCall(null), 850);
    return () => window.clearTimeout(id);
  }, [call]);

  const playing = mode !== 'idle';
  const coaching = lesson !== null;
  const next = OPPONENTS[Math.min(LAST, rival.level + 1) - 1];
  const me = playerOf(progress.outfit.player);
  const victory = score[0] > score[1];

  return (
    <section
      ref={frame}
      aria-label={t('Badminton game')}
      data-game={mode}
      className={playing ? 'fixed inset-0 z-50 bg-[#17122a]' : 'sticker relative isolate h-[clamp(27rem,calc(100svh-7rem-var(--tabbar)),52rem)] overflow-hidden rounded-[28px]! bg-[#17122a]!'}
    >
      <picture className={`absolute inset-0 transition-opacity duration-500 ${ready ? 'opacity-0' : ''}`}>
        <source media="(max-aspect-ratio: 1/1)" srcSet="/game/poster-tall.webp" />
        <img src="/game/poster.webp" alt="" className="size-full object-cover" fetchPriority="high" />
      </picture>
      <canvas
        ref={canvas}
        tabIndex={mode === 'play' ? 0 : -1}
        aria-label={t('Badminton game')}
        onClick={mode === 'idle' ? play : undefined}
        className={`absolute inset-0 size-full outline-none select-none ${mode === 'play' ? 'touch-none' : 'cursor-pointer'} ${ready ? '' : 'opacity-0'} transition-opacity duration-500`}
      />

      {mode === 'idle' && ready && (
        <button type="button" onClick={lock} className="press absolute top-3 right-3 flex items-center gap-2.5 rounded-full border-2 border-stroke bg-surface py-1.5 pr-1.5 pl-4 shadow-card sm:top-5 sm:right-5">
          <span className="text-subhead font-bold">{t('Locker')}</span>
          <span className="text-footnote font-bold text-ink-secondary">{me.id === 'you' ? t(me.name) : me.name}</span>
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
                  {progress.beaten.length ? t('Play {name}', { name: rival.name }) : t('Play the game')}
                </button>
              )}
              <a href="#courts" className="button button-lg button-quiet whitespace-nowrap max-sm:flex-auto max-sm:px-4">{t('Find a court')}</a>
            </div>
          </div>
        </div>
      )}

      {playing && (
        <div className="pointer-events-none absolute inset-0 flex flex-col p-[max(0.75rem,env(safe-area-inset-top))_max(0.75rem,env(safe-area-inset-right))_max(0.75rem,env(safe-area-inset-bottom))_max(0.75rem,env(safe-area-inset-left))] sm:p-5">
          {mode === 'locker' ? (
            <Locker
              outfit={progress.outfit} trying={trying} target={progress.target} save={account.save} points={account.points} signedIn={account.signedIn}
              onLook={(kind) => { if (stage.current) stage.current.detail = kind; }}
              onTry={(o) => { setTrying(o); stage.current?.wear(o); }} onWear={wear} onTarget={(target) => keep({ ...progress, target })}
              onBuy={account.buy} onFriend={() => void meet(null)} onPlay={() => start(rival.city ? rival : OPPONENTS[progress.open - 1], progress)} onClose={quit} playLabel={t('Play {name}', { name: rival.city ? rival.name : OPPONENTS[progress.open - 1].name })}
            />
          ) : mode === 'room' && online ? (
            <Lobby state={online} onClose={quit} onBack={lock} />
          ) : (
          <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2">
            <div><HudButton icon="x" label={t('Leave the game')} onClick={quit} /></div>
            <Score you={score[0]} them={score[1]} name={rival.name} serving={server === 1} />
            <div className="flex flex-wrap justify-end gap-2">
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
          </div>
          )}

          {mode === 'play' && (
            <>
              <p className="sr-only" role="status">{point ? `${score[0]}–${score[1]}. ${t(point.line)}` : ''}</p>
              {wipe > 0 && <span key={wipe} aria-hidden="true" className="wipe" onAnimationEnd={(e) => e.target === e.currentTarget && setWipe(0)}><i /></span>}
              {rerun && <p className="chip mt-3 justify-self-start self-start bg-lime px-3! py-1! text-subhead!">{t('Replay')}</p>}
              {call && !coaching && !rerun && (
                <p key={call.key} className={`chip animate-pop mx-auto mt-3 px-3! py-1! text-subhead! ${call.tone === 'lime' ? 'bg-lime' : call.tone === 'peach' ? 'bg-peach' : 'bg-white'}`}>{call.text}</p>
              )}
              {/* 手机上放在比分下面，宽屏放左下角：都不挡自己的球员 */}
              {!coaching && !rerun && (point || intro) && (
                <div className="mt-3 grid justify-items-center sm:mt-auto sm:justify-items-start">
                  {point ? <Recap key={point.key} point={point} /> : <Intro rival={rival} serving={serving} />}
                </div>
              )}
              <div className={`grid justify-items-center ${coaching || !(point || intro) || rerun ? 'mt-auto' : ''}`}>
                {online?.status === 'left' ? <Hint>{t('Your friend has left.')}</Hint>
                  : coaching ? <Teach lesson={lesson} />
                  : point || intro || rerun ? null
                  : tip ? <Hint>{t(tip)}</Hint>
                  : serving ? <Hint>{t('Swipe up to serve long, tap to serve short')}</Hint> : null}
              </div>
            </>
          )}
          {mode === 'over' && (
            <div className="pointer-events-auto m-auto grid max-h-full w-full max-w-md overflow-y-auto overscroll-contain p-1.5 max-sm:-mx-1">
              <Result
                rival={rival} next={next} victory={victory} score={score} best={best} progress={progress}
                onPlay={(r) => start(r, progress)} onLocker={lock} total={account.points}
                online={online} onAgain={again}
              />
            </div>
          )}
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
    <section aria-labelledby="lobby" className="sticker animate-sheet pointer-events-auto mt-auto grid w-full gap-3 p-4 sm:p-5 md:my-auto md:ml-auto md:w-[25rem]">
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

function HudButton({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="button pointer-events-auto button-quiet size-11 min-h-0! rounded-full! p-0!">
      <Icon name={icon} className="size-5" />
    </button>
  );
}

function Score({ you, them, name, serving }: { you: number; them: number; name: string; serving: boolean }) {
  const dot = (on: boolean) => <span className={`size-2 shrink-0 rounded-full ${on ? 'bg-lime' : 'bg-transparent'}`} />;
  return (
    <div className="flex items-center gap-2 rounded-2xl border-2 border-[#17140f] bg-[#17140f] px-3 py-1.5 text-[#f5f0e6] sm:gap-3 sm:px-4">
      {dot(serving)}
      <span className="text-footnote font-bold">{t('You')}</span>
      <span className="text-title3 font-black tabular-nums"><b key={you} className="inline-block animate-pop text-lime">{you}</b><span className="px-1.5 opacity-60">–</span><b key={`t${them}`} className="inline-block animate-pop">{them}</b></span>
      <span className="max-w-24 truncate text-footnote font-bold">{name}</span>
      {dot(!serving)}
    </div>
  );
}

const Hint = ({ children }: { children: ReactNode }) => (
  <p className="sticker animate-pop max-w-sm px-4 py-2.5 text-center text-subhead font-bold">{children}</p>
);

/** 开场：对手是谁、打法是什么（知道了就有办法打） */
function Intro({ rival, serving }: { rival: Rival; serving: boolean }) {
  return (
    <div className="sticker animate-sheet flex w-full max-w-md items-center gap-3 p-3.5">
      <Jersey rival={rival} />
      <div className="min-w-0">
        <p className="text-headline">{rival.name} <span className="text-footnote font-bold text-ink-secondary">{rival.city ? t(rival.city) : t('Online')}</span></p>
        <p className="text-subhead text-ink-secondary">{t(rival.line)}</p>
        {serving && <p className="mt-1 text-footnote font-bold">{t('Swipe up to serve long, tap to serve short')}</p>}
      </div>
    </div>
  );
}

/** 对手的号码衣：球衣颜色 + 等级 */
export function Jersey({ rival, small = false }: { rival: Rival; small?: boolean }) {
  const dark = rival.look.shirt === '#17140f' || rival.look.shirt === '#5a6bd8';
  return (
    <span aria-hidden="true" className={`relative grid shrink-0 place-items-center ${small ? 'size-10' : 'size-14'}`}>
      <svg viewBox="0 0 56 56" className="absolute inset-0 size-full">
        <path d="M19 6 5 13l5 13 6-2.5V50h24V23.5l6 2.5 5-13-14-7c-1.5 4-4.5 6-9 6s-7.5-2-9-6Z" fill={rival.look.shirt} stroke="#17140f" strokeWidth="2.5" strokeLinejoin="round" />
      </svg>
      <b className={`relative font-black ${small ? 'mt-1.5 text-subhead' : 'mt-2 text-title3'}`} style={{ color: dark ? '#fff' : '#17140f' }}>{rival.level}</b>
    </span>
  );
}

/** 教学：一只手指示范怎么划 */
function Teach({ lesson }: { lesson: Lesson }) {
  const [title, text] = lessons[lesson];
  return (
    <div className="grid justify-items-center gap-3">
      <span aria-hidden="true" className={`teach teach-${lesson} relative block h-28 w-16`}><i /></span>
      <div className="sticker animate-pop grid gap-0.5 bg-lime! px-6 py-3 text-center text-on-accent">
        <p className="text-title3">{t(title)}</p>
        <p className="text-subhead font-bold">{t(text)}</p>
      </div>
    </div>
  );
}

/** 一分结束：最后几拍的球路图 + 一句话 */
function Recap({ point }: { point: Point }) {
  return (
    <div className="sticker animate-sheet flex w-full max-w-md items-center gap-3.5 p-3">
      <RallyMap shots={point.shots} />
      <div className="grid min-w-0 gap-1">
        <p className={`chip justify-self-start ${point.mine ? 'bg-lime' : 'bg-peach'}`}>{point.mine ? t('Your point') : t('Their point')}</p>
        <p className="font-bold text-balance">{t(point.line)}</p>
        <p className="text-footnote text-ink-secondary">{t('{n}-shot rally', { n: point.shots.length })}</p>
      </div>
    </div>
  );
}

/** 俯视的球场，画出最后几拍的球路。最后一拍最粗 */
export function RallyMap({ shots, count = 5, className = 'h-32' }: { shots: LoggedShot[]; count?: number; className?: string }) {
  const last = shots.slice(-count);
  const X = (x: number) => 34 + (x / 3.05) * 28;
  const Z = (z: number) => 68 + (z / 6.7) * 62;
  return (
    <svg viewBox="0 0 68 136" className={`shrink-0 ${className}`} role="img" aria-label={t('Where the last shots went')}>
      <rect x="1.25" y="1.25" width="65.5" height="133.5" rx="7" fill="#1b9a69" stroke="#17140f" strokeWidth="2.5" />
      <g fill="none" stroke="#fff" strokeWidth="1.1" opacity=".85">
        <rect x="6" y="6" width="56" height="124" />
        <path d={`M${X(-2.59)} 6V130M${X(2.59)} 6V130M6 ${Z(-1.98)}H62M6 ${Z(1.98)}H62M34 6V${Z(-1.98)}M34 130V${Z(1.98)}`} />
      </g>
      <path d="M3 68H65" stroke="#17140f" strokeWidth="2.5" strokeDasharray="2 1.5" />
      {last.map((s, i) => {
        const end = i === last.length - 1;
        const x1 = X(s.from.x);
        const y1 = Z(s.from.z);
        const x2 = X(s.to.x);
        const y2 = Z(s.to.z);
        const bend = (s.height - 2.5) * 1.6 * (s.to.x > s.from.x ? 1 : -1);
        const d = `M${x1.toFixed(1)} ${y1.toFixed(1)}Q${((x1 + x2) / 2 + bend).toFixed(1)} ${((y1 + y2) / 2).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
        const color = s.side === 1 ? '#d4f33f' : '#ffb3cf';
        return (
          <g key={i} className="rally-shot" style={{ animationDelay: `${i * 130}ms`, opacity: end ? 1 : 0.35 + 0.12 * i }}>
            <path d={d} fill="none" stroke="#17140f" strokeWidth={end ? 5.2 : 3} strokeLinecap="round" />
            <path d={d} fill="none" stroke={color} strokeWidth={end ? 2.8 : 1.5} strokeLinecap="round" />
            {end && <circle cx={x2} cy={y2} r="4" fill={color} stroke="#17140f" strokeWidth="1.6" />}
          </g>
        );
      })}
    </svg>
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
    const text = victory ? t('I beat {name} {score} in the Badie badminton game.', { name: rival.name, score: `${score[0]}–${score[1]}` }) : t('Can you beat {name} in the Badie badminton game?', { name: rival.name });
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
          <Jersey rival={rival} />
          <div className="min-w-0 flex-1">
            <h2 className="text-title2 text-balance">{victory ? t('You beat {name}', { name: rival.name }) : t('{name} won this one', { name: rival.name })}</h2>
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
              {online.status !== 'playing' ? t('Your friend has left.') : online.again === 'them' ? t('{name} wants to play again', { name: rival.name }) : t('Play again')}
            </Button>
          ) : (
          <button type="button" autoFocus onClick={() => onPlay(forward)} className="button button-lg">
            {victory && !last ? (forward.level > 9 ? t('Next: {name}', { name: forward.name }) : t('Next: {name}, {city}', { name: forward.name, city: t(forward.city) })) : t('Play again')}
          </button>
          )}
          <button type="button" onClick={share} aria-label={t('Share')} className="button button-lg button-quiet aspect-square p-0!"><Icon name="share" className="size-5" /></button>
        </div>
        {!online && <ul className="grid grid-cols-9 gap-1" aria-label={t('Opponents')}>
          {OPPONENTS.filter((r) => r.level <= 9 || progress.open > 9).map((r) => {
            const open = r.level <= progress.open;
            return (
              <li key={r.level}>
                <button
                  type="button" disabled={!open} onClick={() => onPlay(r)}
                  aria-label={`${t('Level {n}', { n: r.level })} · ${r.name}`} title={open ? `${r.name}, ${t(r.city)}` : undefined}
                  className={`press mx-auto grid aspect-square w-full max-w-9 place-items-center rounded-full border-2 text-footnote font-black ${progress.beaten.includes(r.level) ? 'border-stroke bg-lime text-on-accent' : open ? 'border-stroke bg-surface' : 'border-dashed border-ink-tertiary text-ink-tertiary'}`}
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
