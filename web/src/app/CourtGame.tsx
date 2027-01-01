// 首页的羽毛球小游戏。没开始时，两个电脑球员在后面自己打；点“开打”先选人、选装备、选对手，再开始。
// 三维部分（three.js、人物模型）用到才下载；浏览器画不了三维就只显示一张图，下面的球馆照常用

import { POP } from '../game/style';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Sound, Track } from '../game/audio';
import { type Features, pack, shuffle, unpack } from '../game/features';
import { toWorld, vigour } from '../game/body';
import { cloneOf, EVEN, HabitLog } from '../game/clone';
import { Course, pupil, teacher, type Steer } from '../game/course';
import { type CupId, cupOf, enter as enterCup, foe, place, played, purseOf, type Run, shelfOf, shelve } from '../game/cup';
import { COACH, Drill as Workout, type DrillId, feeder, openTo, TOP, trainee, trainsOf } from '../game/drills';
import { type Device, type Dir, listen, padAim, standAt } from '../game/input';
import type { GameEvent, Match } from '../game/match';
import { CHEERS, earned, OUTFIT, racketOf, type Outfit } from '../game/kit';
import { COURT } from '../game/physics';
import { ease, finished, LAST, loadProgress, saveProgress, won, type Progress } from '../game/progress';
import { canLeap, level, overall } from '../game/ratings';
import { type Look, RIVALS, type Rival } from '../game/rivals';
import { apart, humanSkill, lookOf, OPPONENTS, playerOf, ratingsOf, skillFor, type Trained, trainedRatings } from '../game/roster';
import type { Stage, StageOptions, View } from '../game/scene/stage';
import { circle, EDGE, type Intent, serveSpot, spotOf, type Stroke } from '../game/strokes';
import { because, cupName, faultLine, jumpTips, roundName, slideTip, strokeName, tips } from '../game/words';
import { CourseBar, CourseCard, EndCard, PickCard, type Drill } from './Course';
import { AimPad, Board, type Call, Callout, CutLine, type CutText, HudButton, Keys, levelText, PauseMenu, personName, Serve, Shirt, Teach } from './GameHud';
import { counts } from './counts';
import { CupCard, CupPage } from './Cup';
import { type Kind, useGameSave } from './gameSave';
import { Badge, Climb, Ladder } from './Ladder';
import { type Card, type Duel, duelAgain, type Stand, type Standing, useLadder, type Way } from './standings';
import { Chatter, LINES } from './Chatter';
import { FaceEditor } from './FaceEditor';
import { cordOf, pitchOf, pounds } from '../game/strings';
import { Stringer } from './Stringer';
import { Locker } from './Locker';
import { bestOf, DrillBar, DrillCard, DrillHint, Training } from './Training';
import { Arrival, Points } from './PointShop';
import { usePointShop } from './buying';
import { ENOUGH, type Friend, type Going, lastSeat, leaveSeat, myName, newCode, Room, type RoomEvents, roomLink, roomOf, type Seat } from './online';
import { PlayForReal } from './PlayForReal';
import { t, useLocale } from './i18n';
import { Icon } from './icons';
import { navigate } from './router';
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
/** 教学里还没轮到自己打的时候，先写这个名字 */
const PLAIN: Record<Intent, Stroke> = { deep: 'clear', attack: 'smash', soft: 'drop' };
/** 这一场的最好成绩；record = 哪几项破了自己的纪录 */
type Best = { smash: number; rally: number; record: ('smash' | 'rally')[]; points: number };
type Point = { mine: boolean; line: string; key: number };
/** 这个对手的名字怎么写：朋友自己起的名字不翻译 */
const nameOf = (r: Rival) => (r.city ? personName(r.name) : r.name);
/** 名字旁边写什么：克隆体要写明，不冒充真人 */
const placeOf = (r: Rival) => (r.clone ? t('Ghost') : r.city ? t(r.city) : t('Online'));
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
/** 联机、排位时两边的总评都拉平：谁的球员贵不算数 */
const evened = (o: Outfit, trained?: Trained) => level(ratingsOf(o, trained), EVEN);
/** 朋友也当成一个对手来画 */
/** 真人对手没有介绍词，写他拿什么拍、什么线、几磅 */
const gearOf = (o: Outfit) => `${t(racketOf(o.racket).name)} · ${t(cordOf(o.string).name)} · ${t('{n} lb', { n: pounds(o.tension) })}`;
const rivalOf = (f: Friend, level = 6): Rival => {
  const p = playerOf(f.outfit.player);
  return { level, name: f.name || t('Your friend'), city: '', at: [0, 0], country: '', path: '', hand: p.hand, line: gearOf(f.outfit), skill: skillFor(f.outfit, evened(f.outfit)), taste: {}, look: lookOf(f.outfit), style: p.style, racket: f.outfit.racket, string: f.outfit.string, tension: f.outfit.tension, win: f.outfit.win };
};
/** 这个对手赢了跳什么 */
const winOf = (r: Rival) => r.win ?? CHEERS[r.level % CHEERS.length].id;
type RoomState = { code: string; status: 'waiting' | 'joining' | 'full' | 'failed' | 'left' | 'away' | 'playing'; again: 'no' | 'me' | 'them' };
/** 连着的断了：对方走了，或者自己切走太久 */
const goneText = (s: RoomState) => (s.status === 'away' ? t('You were away for too long.') : t('Your friend has left.'));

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
  /** 自己的头像（新画风） */
  const [selfie, setSelfie] = useState('');
  const [failed, setFailed] = useState(false);
  const [wanted, setWanted] = useState(false);
  /** 系统把画面收走了，过了两秒还没还回来 */
  const [dark, setDark] = useState(false);
  const lost = useRef<(gone: boolean) => void>(() => {});
  /** 打完了，正在看赢的人跳：谁赢了 */
  const [curtain, setCurtain] = useState<1 | -1 | null>(null);
  /** 赛末点：下一分可能就结束 */
  const [edge, setEdge] = useState(false);
  const lift = useRef(0);
  const card = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'idle' | 'face' | 'locker' | 'string' | 'room' | 'rank' | 'gym' | 'cup' | 'play' | 'over'>('idle');
  const room = useRef<Room | null>(null);
  const [online, setOnline] = useState<RoomState | null>(null);
  const round = useRef({ n: 0, me: false, them: false });
  const [progress, setProgress] = useState<Progress>(loadProgress);
  const [rival, setRival] = useState<Rival>(() => OPPONENTS[loadProgress().open - 1]);
  const account = useGameSave();
  const ladder = useLadder(account.signedIn);
  const shop = usePointShop(account, mode === 'locker', open);
  const { wanted: wish } = shop;
  useEffect(() => {
    if (shop.seen) sound.current?.coins();
  }, [shop.seen]);
  /** 正在打的这一场排位；ended = 已经报过了 */
  const ranked = useRef<{ duel: string; name: string; ended: boolean; way: Way } | null>(null);
  /** 正在找、或者上一次找的是哪一种 */
  const [way, setWay] = useState<Way>('casual');
  /** 正在打的这一场是哪一站锦标赛的；null = 不是 */
  const inCup = useRef<CupId | null>(null);
  /** 上一次看的那一站 */
  const [cupAt, setCupAt] = useState<CupId | null>(null);
  /** 刚打完的那场之后，对阵图成了什么样 */
  const [drawn, setDrawn] = useState<Run | null>(null);
  const [duel, setDuel] = useState<{ found: string | null; wrong: string; back?: boolean }>({ found: null, wrong: '' });
  /** 联机时对方几秒没动静了 */
  const [quiet, setQuiet] = useState(0);
  /** 网络几格 */
  const [bars, setBars] = useState(3);
  /** 不想看对方说的话 */
  const [deaf, setDeaf] = useState(false);
  /** 两边刚说的那一句：几点说的，还没显示是 0 */
  const lines = useRef<Record<'mine' | 'theirs', { text: string; from: number } | null>>({ mine: null, theirs: null });
  /** 打完了看成绩单时，对方说的 */
  const [heard, setHeard] = useState('');
  /** 自己的人练成什么样了 */
  const trained = useRef<Trained>({});
  trained.current = account.save?.trained ?? {};
  /** 正在捏的脸；first = 新玩家，捏完直接开打 */
  const [face, setFace] = useState<{ now: Features; first: boolean } | null>(null);
  /** 更衣室里正在看的那一身 */
  const [trying, setTrying] = useState<Outfit>(() => loadProgress().outfit);
  const [tip, setTip] = useState('');
  const [score, setScore] = useState<[number, number]>([0, 0]);
  const [server, setServer] = useState(1);
  const [point, setPoint] = useState<Point | null>(null);
  const [call, setCall] = useState<Call | null>(null);
  const [cut, setCut] = useState<CutText | null>(null);
  const cutNow = useRef<CutText | null>(null);
  cutNow.current = cut;
  const onCut = useRef<NonNullable<StageOptions['onCut']>>(() => {});
  const [lesson, setLesson] = useState<{ way: Lesson; stroke: Stroke } | null>(null);
  const [intro, setIntro] = useState(false);
  /** 出场：0 = 对手走进来，1 = 你走进来；null = 没在演 */
  const [entry, setEntry] = useState<0 | 1 | null>(null);
  /** 上一场和谁打的：同一个人再来一局就不再出场 */
  const met = useRef('');
  const [serving, setServing] = useState(false);
  const [rerun, setRerun] = useState(false);
  /** 分与分之间切镜头的那一下转场 */
  const [wipe, setWipe] = useState(0);
  const wiped = useRef(0);
  const [best, setBest] = useState<Best>({ smash: 0, rally: 0, record: [], points: 0 });
  const learned = useRef<Set<Lesson>>(new Set());
  const lessonNow = useRef<Lesson | null>(null);
  const tries = useRef<Record<Lesson, number>>({ deep: 0, attack: 0, soft: 0 });
  /** 新手关：正在学就有，平常是 null */
  const course = useRef<Course | null>(null);
  const [drill, setDrill] = useState<Drill | null>(null);
  const drilled = useRef('');
  /** 做成别的了：卡片晃一下 */
  const [nudge, setNudge] = useState(0);
  /** 训练：正在练就有 */
  const workout = useRef<Workout | null>(null);
  /** 有结果的打了几个：变了就重画进度 */
  const [marks, setMarks] = useState(0);
  /** 练完了：成绩卡 */
  const [scored, setScored] = useState<{ hits: number; before: { at: number; reps: number }; record: boolean; busy: boolean } | null>(null);
  /** 上一次练的 */
  const [practised, setPractised] = useState<{ id: DrillId; level: number } | null>(null);
  /** 跳过几次了：头两次提醒一下怎么跳 */
  const jumps = useRef(0);

  // ———— 操作
  const [device, setDevice] = useState<Device>(() => (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse'));
  /** held：拇指还按在小球场上。松开了落点也留着，打出这一拍才收回 */
  const control = useRef<{ device: Device; dir: Dir; held: boolean }>({ device, dir: { x: 0, y: 0 }, held: false });
  const pad = useRef<HTMLDivElement>(null);
  const [dir, setDir] = useState<Dir>({ x: 0, y: 0 });
  /** 刚才用的是哪种打法：底下那一行跟着跳一下 */
  const [used, setUsed] = useState<{ intent: Intent; key: number; jump?: boolean } | null>(null);
  const [menu, setMenu] = useState(false);
  const paused = useRef(false);
  /** 从暂停回来：先慢后快，来得及把手放回键上 */
  const ramp = useRef(1);
  const myLegs = useRef<HTMLElement>(null);
  const theirLegs = useRef<HTMLElement>(null);
  const tags = useRef<Partial<Record<'ring' | 'stand' | 'jump' | 'mine' | 'theirs', HTMLElement | null>>>({});

  const keep = useCallback((next: Progress) => {
    setProgress(next);
    // 点数归 gameSave 记，这里手上的可能是旧的，别盖回去
    saveProgress({ ...next, points: loadProgress().points });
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
      sound.current.quiet(loadProgress().quiet);
      const s = new k.Stage(canvas.current, {
        sound: sound.current, name: (city) => t(city), calm: calm(), quality: small ? 0.45 : 1,
        onEvent: (e) => handler.current(e),
        onFrame: (x) => onFrame.current(x),
        onCut: (c) => onCut.current(c),
        onFace: setSelfie,
        onLost: (gone) => lost.current(gone),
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
    // 付完款、登录完、点了朋友的链接进来的：就是来玩的，马上下载
    if (open) void load();
    else if (!light) idle(() => void load(), { timeout: 1500 });
    return () => {
      gone.current = true;
      loading.current = false;
      stage.current?.dispose();
      stage.current = null;
      sound.current?.close();
      sound.current = null;
    };
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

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

  /** 这一场自己怎么打的 */
  const log = useRef(new HabitLog());

  /** even：排位，和电脑打也拉平，也不因为连输就放水。lesson：新手关，对面是教练。drill：训练，练的是自己那个人 */
  const start = useCallback((next: Rival, set: Progress, friend?: { first: boolean; target: number; now?: Going }, even = false, lesson = false, drill?: { id: DrillId; level: number }) => {
    const saved = drill ? { ...set, outfit: { ...set.outfit, player: 'you' } } : set;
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
    const m = drill
      ? new k.Match(next, { target: 99, human: trainee(humanSkill(ratingsOf(saved.outfit, trained.current), saved.outfit), drill.id), hand })
      : lesson
      ? new k.Match(teacher(next), { target: saved.target, human: pupil(humanSkill(ratingsOf(saved.outfit, trained.current), saved.outfit)), hand })
      : friend
      ? new k.Match(next, { target: friend.target, human: humanSkill(evened(saved.outfit), saved.outfit), hand, online: { first: friend.first } })
      : even
      ? new k.Match(next, { target: 11, human: humanSkill(evened(saved.outfit, trained.current), saved.outfit), hand })
      : new k.Match(next.level === rival.level ? ease(next, saved.losses) : next, { target: saved.target, human: humanSkill(ratingsOf(saved.outfit, trained.current), saved.outfit), hand });
    // 断线回来的：接着刚才的比分
    if (friend?.now) m.restore(...friend.now.score, friend.now.mine ? 1 : -1);
    match.current = m;
    course.current = lesson ? new Course(m, control.current.device === 'touch') : null;
    m.coach = course.current;
    workout.current = drill ? new Workout(m, drill.id, drill.level) : null;
    if (workout.current) m.train(workout.current);
    setMarks(0);
    setScored(null);
    drilled.current = '';
    setDrill(null);
    setNudge(0);
    log.current = new HabitLog();
    if (import.meta.env.DEV || import.meta.env.PUBLIC_TRIAL) Object.assign(window, { badieMatch: m, badieStage: s });
    if (!drill) setRival(next);
    lines.current = { mine: null, theirs: null };
    setHeard('');
    if (room.current) room.current.playing = true;
    setScore([m.score[1], m.score[-1]]);
    setServer(m.server);
    setPoint(null);
    setEdge(false);
    setCall(null);
    setBest({ smash: 0, rally: 0, record: [], points: 0 });
    setTip('');
    setIntro(!lesson && !drill && !friend?.now);
    setServing(false);
    setMode('play');
    wiped.current = 0;
    setWipe(0);
    setRerun(false);
    learned.current = new Set(saved.taught || friend || lesson || drill ? ['deep', 'attack', 'soft'] : []);
    lessonNow.current = null;
    tries.current = { deep: 0, attack: 0, soft: 0 };
    setLesson(null);
    setUsed(null);
    setMenu(false);
    paused.current = false;
    ramp.current = 1;
    control.current.dir = { x: 0, y: 0 };
    control.current.held = false;
    setDir({ x: 0, y: 0 });
    s.speed = 1;
    s.shift = { x: 0, y: 0 };
    s.resize(canvas.current!.clientWidth, canvas.current!.clientHeight);
    s.ring.strength = 1;
    sound.current?.tune(pitchOf(saved.outfit), pitchOf(next));
    s.play(m, { ...next, look: apart(next.look, lookOf(saved.outfit)) }, saved.view as View, t('You'), saved.outfit);
    resting.current = false;
    s.start();
    setCurtain(null);
    // 庆祝动作趁打球的时候下载
    void s.rehearse().catch(() => {});
    if (lesson || drill) return setEntry(null);
    const who = `${next.level} ${next.name}`;
    if (friend?.now || met.current === who || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setEntry(null);
      window.setTimeout(() => setIntro(false), 4200);
    } else {
      setIntro(false);
      s.enter(setEntry);
    }
    met.current = who;
    if (!friend?.now) counts.began();
  }, [rival.level]);

  // 先看一段跳舞，成绩单再出来。按一下就直接看成绩单；刚打完手还在按，前半秒不算
  const unveil = useCallback(() => {
    window.clearTimeout(lift.current);
    setCurtain(null);
  }, []);
  useEffect(() => {
    if (curtain === null) return;
    const from = performance.now();
    const key = (e: KeyboardEvent) => {
      if (!['Space', 'Enter', 'Escape'].includes(e.code)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat && performance.now() - from > 600) unveil();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [curtain, unveil]);
  useEffect(() => () => window.clearTimeout(lift.current), []);
  // 成绩单出来了：跳舞的人往空的那边让
  useEffect(() => {
    const { current: el } = card;
    const { current: box } = canvas;
    if (mode !== 'over' || curtain !== null || !el || !box) return;
    const fit = () => {
      const [a, b] = [el.getBoundingClientRect(), box.getBoundingClientRect()];
      if (!a.width || !b.width) return;
      stage.current?.makeRoom(a.width < b.width * 0.62 ? { x: Math.min(0.6, (b.right - a.left) / b.width), y: 0 } : { x: 0, y: Math.min(0.72, (b.bottom - a.top) / b.height) });
    };
    const size = new ResizeObserver(fit);
    size.observe(el);
    size.observe(box);
    return () => size.disconnect();
  }, [mode, curtain]);

  // 出场时按空格、回车、Esc 都是跳过，别传给打球的按键
  useEffect(() => {
    if (entry === null) return;
    const key = (e: KeyboardEvent) => {
      if (!['Space', 'Enter', 'Escape'].includes(e.code)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      stage.current?.begin();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [entry]);

  /** “开打”：先进赛前页，挑好人、装备和对手再开始 */
  const busy = wanted || (open && !ready && !failed);
  const reload = () => {
    // 画面没了不是自己走的：排位里和电脑打的这一场作废
    if (ranked.current && !ranked.current.ended && !online) ladder.drop(ranked.current.duel, 'they_left');
    window.setTimeout(() => location.assign('/arena/?locker'), 300);
  };
  const play = () => {
    if (failed) return;
    if (dark) return reload();
    sound.current?.unlock();
    if (ready) return enter();
    setWanted(true);
    void load();
  };
  // 点了“开打”但还没下载完：下载完马上进去
  useEffect(() => {
    if (ready && wanted) {
      setWanted(false);
      enter();
    }
  }, [ready, wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  /** 排位打到一半走了：马上判负，不让对方干等 */
  const { stop: unseek, drop } = ladder;
  const forfeit = useCallback(() => {
    unseek();
    if (ranked.current && !ranked.current.ended) drop(ranked.current.duel, 'i_left');
    ranked.current = null;
    inCup.current = null;
    setQuiet(0);
  }, [unseek, drop]);

  /** 更衣室：三维画面里只留自己 */
  const lock = useCallback(() => {
    const { current: s } = stage;
    const { current: k } = tools;
    if (!s || !k) return;
    const saved = loadProgress();
    const m = new k.Match(OPPONENTS[saved.open - 1], { target: 11, hand: playerOf(saved.outfit.player).hand });
    match.current = m;
    course.current = workout.current = null;
    forfeit();
    room.current?.quit();
    room.current = null;
    setOnline(null);
    setMenu(false);
    paused.current = false;
    setRival((r) => (r.city ? r : OPPONENTS[saved.open - 1]));
    setPoint(null);
    setCall(null);
    // 付完款、登录完回来：还穿着刚才想要的那一件
    const look = wish.current ? { ...saved.outfit, [wish.current.kind]: wish.current.id } : saved.outfit;
    setTrying(look);
    setStrung(false);
    setMode('locker');
    s.speed = 1;
    s.shift = aside();
    s.resize(canvas.current!.clientWidth, canvas.current!.clientHeight);
    s.play(m, m.rival, 'locker', t('You'), look);
    if (wish.current && wish.current.kind !== 'string') s.detail = wish.current.kind;
    resting.current = false;
    s.start();
  }, [forfeit, wish]);
  /** 刚从穿线机回来：更衣室停在球拍那一栏 */
  const [strung, setStrung] = useState(false);
  const theStage = useCallback(() => stage.current, []);
  const theSound = useCallback(() => sound.current, []);
  /** 穿线机摆在哪：挑线的时候让开选单，穿的时候让开下面那张卡 */
  const benchAt = useCallback((step: 'pick' | 'pull' | 'done' | null) => {
    const { current: s } = stage;
    const { current: c } = canvas;
    if (!s || !c) return;
    const flat = !wide() && innerWidth > innerHeight;
    s.shift = step === null || (step === 'pick' && !flat) ? aside() : flat ? { x: step === 'pick' ? -0.26 : -0.17, y: 0 } : { x: 0, y: wide() ? 0.15 : 0.1 };
    // 选单刚换的那一瞬间，画布的高度还没排好
    requestAnimationFrame(() => s.resize(c.clientWidth, c.clientHeight));
  }, []);
  /** 捏脸：镜头凑到脸前面 */
  const sculpt = (first: boolean) => {
    lock();
    const { outfit } = loadProgress();
    const now = outfit.face ? unpack(outfit.face) : shuffle();
    setFace({ now, first });
    setMode('face');
    const { current: s } = stage;
    if (!s) return;
    s.wear({ ...outfit, player: 'you', face: pack(now) });
    s.portrait();
  };
  /** 新玩家先捏脸，捏过的直接进更衣室 */
  const enter = () => {
    const { outfit } = loadProgress();
    if (outfit.player === 'you' && !outfit.face && !wish.current) sculpt(true);
    else lock();
  };
  /** 联机时两种房间（排位、朋友）都一样的那几件事 */
  const hears = useCallback((live: () => boolean): Pick<RoomEvents, 'wire' | 'lag' | 'quiet' | 'say' | 'back'> => ({
    wire: (w) => match.current?.online && match.current.receive(w),
    lag(s) {
      if (match.current) match.current.lag = s;
      setBars(s < 0.14 ? 3 : s < 0.28 ? 2 : 1);
    },
    quiet: (s) => live() && setQuiet(s),
    say(n) {
      const text = LINES[n];
      if (!live() || !text || hush.current) return;
      lines.current.theirs = { text: t(text), from: 0 };
      if (match.current?.phase === 'over') setHeard(t(text));
    },
    back(fresh) {
      const m = match.current;
      if (!live() || !m?.online || m.phase === 'over') return null;
      // 球还在飞就刷新了：这一分归没走的人，不然快输的时候刷新一下就能重打
      const mine = fresh && m.phase === 'rally';
      if (mine) m.score[1] += 1;
      m.restore(m.score[1], m.score[-1], mine ? 1 : m.server);
      setScore([m.score[1], m.score[-1]]);
      setServer(m.server);
      setPoint(null);
      setEdge(m.matchPoint !== null);
      setQuiet(0);
      setCall({ text: t('{name} is back', { name: nameOf(m.rival) }), always: true, tone: 'lime', key: m.clock });
      return { score: [m.score[1], m.score[-1]], mine: m.server === 1, n: round.current.n };
    },
  }), []);
  const hush = useRef(false);
  hush.current = deaf;

  /** 排位：配上了就进同一个房间。名字和等级用服务器给的，不用对方自己报的。seat：刷新网页以后回来接着打 */
  const duelWith = useCallback((d: Duel | Stand, seat?: Seat) => {
    room.current?.quit();
    const saved = loadProgress();
    setDeaf(false);
    if (!('room' in d)) {
      // 没有真人：和克隆体、电脑对手打，马上开始
      const foe = 'clone' in d ? cloneOf({ name: d.name, level: d.theirs.level, rating: d.theirs.rating, ...d.clone, outfit: { ...OUTFIT, ...d.clone.outfit } }) : OPPONENTS[d.house - 1];
      ranked.current = { duel: d.duel, name: foe.name, ended: false, way: d.casual ? 'casual' : 'ranked' };
      return start(foe, saved, undefined, true);
    }
    setMode('rank');
    setDuel({ found: d.name, wrong: '', back: Boolean(seat) });
    const me = { duel: d.duel, name: d.name, ended: false, way: d.casual ? 'casual' as const : 'ranked' as const };
    setWay(me.way);
    ranked.current = me;
    const live = () => ranked.current === me;
    const go = (f: Friend, now?: Going) => {
      window.clearTimeout(late);
      if (!live()) return;
      setDuel({ found: null, wrong: '' });
      setOnline({ code: d.room, status: 'playing', again: 'no' });
      start(rivalOf({ ...f, name: d.name }, d.theirs.level), saved, { first: d.host, target: 11, now });
    };
    // 十二秒没连上：对方关了网页。不算输赢，接着找。自己刷新回来的，那边已经不等了，算自己走的
    const late = window.setTimeout(() => {
      if (!live()) return;
      r.quit();
      ranked.current = null;
      drop(d.duel, seat ? 'i_left' : 'they_left');
      if (!seat) return search.current(me.way);
      setDuel({ found: null, wrong: t('{name} is no longer in the match.', { name: d.name }) });
    }, seat ? 9000 : 12000);
    const r: Room = new Room(d.room, d.host, { name: '', outfit: saved.outfit, target: 11 }, {
      ...hears(live),
      joined: (f) => go(f),
      resumed: (f, _, now) => go(f, now),
      left(mine) {
        if (!live()) return;
        setQuiet(0);
        // 打完了才走的，只是不能再来一场
        if (me.ended) return setOnline((o) => o && { ...o, status: 'left' });
        me.ended = true;
        const s = match.current?.score;
        void ladder.end(d.duel, mine ? 'i_left' : 'they_left', s?.[1] ?? 0, s?.[-1] ?? 0);
        setOnline((o) => o && { ...o, status: mine ? 'away' : 'left' });
        setMenu(false);
        setMode('over');
      },
      again: () => live() && setOnline((o) => o && { ...o, again: o.again === 'me' ? 'me' : 'them' }),
      full: () => {}, failed: () => {},
    }, { seat, duel: { duel: d.duel, name: d.name, level: d.theirs.level, casual: d.casual } });
    room.current = r;
  }, [start, drop, ladder.end, hears]);
  /** 排位打完，和同一个人再来一场：两边都点了，服务器开新的一场 */
  const onceMore = async () => {
    const was = ranked.current;
    if (!was || online?.again === 'me') return;
    setOnline((o) => o && { ...o, again: 'me' });
    room.current?.send({ k: 'again' });
    const next = await duelAgain(was.duel, () => ranked.current !== was || gone.current);
    if (ranked.current !== was) return;
    if (next) return duelWith(next);
    setOnline((o) => o && { ...o, again: 'no' });
    toast(t('{name} didn’t answer.', { name: was.name }));
  };
  /** 看名片：画面里换成那个人。手机横着拿时选单在右边，人挪到左边 */
  const show = (card: Card | null) => {
    const { current: s } = stage;
    if (!s) return;
    s.wear(card ? { ...OUTFIT, ...card.outfit } : loadProgress().outfit);
    s.shift = card && !wide() && innerWidth > innerHeight ? { x: -0.26, y: 0 } : aside();
    requestAnimationFrame(() => canvas.current && s.resize(canvas.current.clientWidth, canvas.current.clientHeight));
  };
  /** 和榜上那个人的克隆体打着玩：两边一样强，不动排位分 */
  const spar = (c: Card) => start(cloneOf({ name: c.name, level: c.level, rating: c.rating, habit: c.habit, trained: c.trained, outfit: { ...OUTFIT, ...c.outfit } }), loadProgress(), undefined, true);
  const search = useRef<(which: Way) => void>(() => {});
  search.current = (which) => {
    setWay(which);
    setDuel({ found: null, wrong: '' });
    setMode('rank');
    ladder.seek(which, duelWith, (wrong) => setDuel({ found: null, wrong }));
  };
  /** 联机那一页。now：一进去就接着找这一种的对手 */
  const openRank = useCallback((now?: Way) => {
    lock();
    setDuel({ found: null, wrong: '' });
    setMode('rank');
    void ladder.refresh();
    if (now) search.current(now);
  }, [lock, ladder.refresh]);

  /** 训练：挑一项 */
  const gym = useCallback(() => {
    lock();
    stage.current?.wear({ ...loadProgress().outfit, player: 'you' });
    setMode('gym');
  }, [lock]);
  /** 锦标赛：挑一站、看对阵图 */
  const cups = useCallback(() => {
    const at = inCup.current;
    lock();
    if (at) setCupAt(at);
    setMode('cup');
  }, [lock]);
  /** 打这一站的下一场。连输了对手也不放水 */
  const cupOn = (run: Run) => {
    const next = foe(run);
    if (!next) return;
    setCupAt(run.cup);
    inCup.current = run.cup;
    start(next, { ...loadProgress(), target: run.target, losses: 0 });
  };
  /** 报名：抽一张新的对阵图 */
  const cupIn = (id: CupId) => {
    const now = loadProgress();
    setCupAt(id);
    keep({ ...now, runs: { ...now.runs, [id]: enterCup(cupOf(id), now.target, Math.floor(Math.random() * 2 ** 31)) } });
  };
  const drillOn = (id: DrillId, level: number) => {
    setPractised({ id, level });
    start(feeder(COACH), loadProgress(), undefined, false, false, { id, level });
  };
  /** 十个打完了：最好成绩先记在这个浏览器里，登录了的再报给服务器涨能力 */
  const drillDone = (w: Workout) => {
    const k = trainsOf(w.id);
    const all = bestOf(w.id, progress.drills, account.save?.drills);
    const old = all[w.level - 1];
    all[w.level - 1] = Math.max(old, w.hits);
    keep({ ...progress, drills: { ...progress.drills, [w.id]: all } });
    setScored({ hits: w.hits, before: { at: trainedRatings('you', trained.current)[k], reps: account.save?.reps?.[k] ?? 0 }, record: old > 0 && w.hits > old, busy: account.signedIn });
    void account.drill(w.id, w.level, w.hits).then((wrong) => {
      if (wrong) toast(wrong, 'error');
      setScored((s) => s && { ...s, busy: false });
    });
  };

  /** 开房间，或者进朋友的房间 */
  const meet = useCallback(async (code: string | null, seat?: Seat) => {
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
    setDeaf(false);
    const host = seat ? seat.host : !code;
    let friend: { rival: Rival; target: number } | null = null;
    const go = () => {
      if (!friend) return;
      now.me = now.them = false;
      setOnline({ code: at, status: 'playing', again: 'no' });
      // 一场换一个人先发球
      start(friend.rival, loadProgress(), { first: (now.n++ % 2 === 0) === host, target: friend.target });
    };
    rematch.current = go;
    const r: Room = new Room(at, host, { name, outfit: saved.outfit, target: saved.target }, {
      ...hears(() => room.current === r),
      joined(f, target) {
        friend = { rival: rivalOf(f), target };
        go();
      },
      resumed(f, target, going) {
        window.clearTimeout(late);
        friend = { rival: rivalOf(f), target };
        now.n = going.n ?? 1;
        setOnline({ code: at, status: 'playing', again: 'no' });
        start(friend.rival, loadProgress(), { first: going.mine, target, now: going });
      },
      left: (mine) => change(mine ? 'away' : 'left'),
      full: () => change('full'),
      failed: () => change('failed'),
      again() {
        now.them = true;
        if (now.me) go();
        else setOnline((o) => o && { ...o, again: 'them' });
      },
    }, { seat });
    // 自己刷新回来，那边已经不等了
    const late = seat ? window.setTimeout(() => {
      r.quit();
      change('left');
    }, 9000) : 0;
    room.current = r;
  }, [lock, start, hears]);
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
    // 没打完就刷新了：先回那一场
    const seat = lastSeat();
    leaveSeat();
    if (seat?.duel) {
      lock();
      duelWith({ duel: seat.duel.duel, room: seat.code, host: seat.host, name: seat.duel.name, casual: seat.duel.casual, theirs: { rating: 0, level: seat.duel.level, peak: 0, wins: 0, losses: 0, rank: null } }, seat);
    } else if (seat) void meet(seat.code, seat);
    else if (invited.current) void meet(invited.current);
    else if (['online', 'ranked'].some((k) => new URLSearchParams(location.search).has(k))) openRank();
    else if (new URLSearchParams(location.search).has('training')) gym();
    else if (new URLSearchParams(location.search).has('tournament')) cups();
    else enter();
    invited.current = null;
  }, [open, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => room.current?.quit(), []);
  const wear = useCallback((outfit: Outfit) => {
    keep({ ...loadProgress(), outfit });
    account.wear(outfit);
  }, [keep, account.wear]);

  // 换了手机、换了浏览器：账号里存着的那一身穿回来。账号里还没有脸，就把这里捏好的存上去
  const dressed = useRef(false);
  useEffect(() => {
    if (!account.save || dressed.current) return;
    dressed.current = true;
    const local = loadProgress();
    const outfit = { ...local.outfit, ...account.save.outfit };
    keep({ ...local, outfit });
    if (outfit.face && !account.save.outfit.face) account.wear(outfit);
    if (stage.current && mode === 'locker') {
      const look = wish.current ? { ...outfit, [wish.current.kind]: wish.current.id } : outfit;
      setTrying(look);
      stage.current.wear(look);
    }
  }, [account.save]); // eslint-disable-line react-hooks/exhaustive-deps

  /** 换到手了：响一声；是球员就跳一段给你看 */
  const showing = useRef(0);
  const buy = async (kind: Kind, id: string) => {
    sound.current?.unlock();
    const wrong = await account.buy(kind, id);
    if (wrong) return wrong;
    sound.current?.coins();
    if (kind === 'player' && !calm()) {
      void stage.current?.audition(loadProgress().outfit.win);
      window.clearTimeout(showing.current);
      showing.current = window.setTimeout(() => stage.current?.detail !== 'win' && void stage.current?.audition(null), 8000);
    }
    return '';
  };

  /** 攒点数和谁打最快：赢过的人里（加上正选着的这个），照现在的样子赢一局挣得最多的 */
  const mine = overall(ratingsOf(progress.outfit, account.save?.trained ?? {}));
  const richest = [rival, ...OPPONENTS.filter((r) => progress.beaten.includes(r.level) || account.save?.beaten.includes(r.level))]
    .map((r) => ({ rival: r, gain: earned(progress.target, true, r.level, progress.target, mine - RIVAL_OVERALL[r.level - 1]) }))
    .reduce((a, b) => (b.gain > a.gain ? b : a));

  const quit = useCallback(() => {
    forfeit();
    course.current = workout.current = null;
    room.current?.quit();
    room.current = null;
    // 登录的人从 /arena/ 进来：一步回到首页（发现），不停在小游戏的封面
    if (location.pathname.startsWith('/arena/')) return navigate('/');
    setOnline(null);
    setMode('idle');
    setMenu(false);
    paused.current = false;
    setPoint(null);
    setLesson(null);
    lessonNow.current = null;
    demo();
  }, [demo, forfeit]);

  handler.current = (e) => {
    const m = match.current;
    if (!m || m.demo || mode === 'locker' || mode === 'string' || mode === 'face' || mode === 'room' || mode === 'rank' || mode === 'gym' || mode === 'cup') {
      if (m?.demo && e.type === 'over') window.setTimeout(() => match.current === m && demo(), 2600);
      return;
    }
    const { current: c } = course;
    if (c) {
      const went = c.take(e);
      if (went === 'good') sound.current?.tick(true);
      if (went === 'again') setNudge((n) => n + 1);
      if (e.type === 'point') {
        setCall(null);
        // 没有比分，照样要切一下镜头再发球
        wiped.current = -1;
      }
      if (e.type !== 'hit' && e.type !== 'swing' && e.type !== 'tape') return;
    }
    const { current: w } = workout;
    if (w) {
      const r = w.take(e);
      if (r) {
        setMarks(w.marks.length);
        if (r.good) {
          stage.current?.scored(r.at);
          sound.current?.chime(w.streak);
          if (w.streak > 2 && r.at) setCall({ text: `×${w.streak}`, tone: 'lime', big: w.streak % 5 === 0, key: m.clock + 0.01 });
        } else {
          sound.current?.tick();
          setCall({ text: t(faultLine[r.fault!]), tone: 'peach', key: m.clock + 0.01 });
        }
        if (w.done) window.setTimeout(() => workout.current === w && drillDone(w), 900);
        if (!r.good) return;
      }
      // 没有比分，照样要切一下镜头再发球
      if (e.type === 'point') wiped.current = -1;
      if (e.type !== 'hit' && e.type !== 'swing' && e.type !== 'tape') return;
    }
    log.current.add(e);
    if (e.type === 'serve') {
      setPoint(null);
      setServing(false);
      // 三种打法都会了：每隔两分多教一样
      const played = m.score[1] + m.score[-1];
      // 还不会跳杀的，先不教跳杀，等练会了再教
      const at = tips.findIndex((x, i) => i >= progress.tips && (canLeap(m.me.skill) || !jumpTips.includes(x)));
      const more = progress.hints && progress.taught && at >= 0 && played % 2 === 1;
      const touch = control.current.device === 'touch';
      setTip(!more ? '' : touch && at === 0 && progress.steer === 'slide' ? slideTip : tips[at][touch ? 1 : 0]);
      if (more) keep({ ...progress, tips: at + 1 });
    }
    if (e.type === 'hit' && e.side === -1) {
      setTip('');
    }
    if (e.type === 'tape' && e.cord) setCall({ text: t('Net cord'), tone: e.side === 1 ? 'lime' : 'peach', big: e.side === 1, key: m.clock });
    if (e.type === 'bet' && !m.me.dive) setCall({ text: e.right ? t('Good read') : t('Wrong way'), tone: e.right ? 'lime' : 'peach', key: m.clock });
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
      const times = m.streak > 1 ? `×${m.streak}` : '';
      const key = m.clock;
      // 停顿、换方向，对方真的跑错了：大字下面带一句，没有大字就晚一点单独说
      const fooled = e.held && m.foe.fooled ? t('Deception') : '';
      const big = e.cut || (heavy && perfect && !e.dive && !e.late);
      // 边上的特写已经写着打法了，只把时速补上去，不再出大字
      if (cutNow.current?.mine) {
        if (heavy) setCut((x) => x && { ...x, more: speed });
      }
      else if (e.cut) setCall({ text: t('Intercepted'), more: speed, tone: 'hot', big: true, key });
      else if (heavy && perfect && !e.dive && !e.late) setCall({ text: speed, more: [stroke === 'jump-smash' ? t('Perfect jump smash') : stroke === 'kill' ? t('Perfect net kill') : t('Perfect smash'), fooled || times].filter(Boolean).join('  '), tone: 'hot', big: true, key });
      else if (e.hard > 0.7 && e.clean !== 'rough') setCall({ text: t('Great save'), more: e.dive ? t('Dive') : times, tone: 'lime', big: true, key });
      else if (e.dive) setCall({ text: t('Dive'), more: off || name, tone: off ? 'peach' : 'lime', key });
      else if (off) setCall({ text: `${name} · ${off}`, tone: 'peach', key });
      else if (e.late) setCall({ text: name, more: speed, tone: 'peach', key });
      else if (perfect) setCall({ text: `${name} · ${t('Perfect')}`, more: times, tone: 'lime', key });
      else setCall({ text: heavy ? `${name} · ${speed}` : name, tone: 'surface', key });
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
      setPoint({ mine: e.to === 1, line: because[e.reason], key: m.clock });
      sound.current?.play('flap', e.to === 1 ? 1 : 0.7, e.to === 1 ? 1.12 : 0.9);
      // 刚到赛末点响一声；一直在赛末点就不再响。训练不算
      if (!m.done) {
        const last = !m.coach && !workout.current && m.matchPoint !== null;
        if (last && !edge) sound.current?.play('point');
        setEdge(last);
      }
      // 快打完了：领先的人的音乐先合成好
      const lead = m.score[1] >= m.score[-1] ? 1 : -1;
      if (m.score[lead] >= m.target - 2) {
        const id = lead === 1 ? progress.outfit.win : winOf(m.rival);
        void stage.current?.rehearse().then((all) => {
          const d = all.find((x) => x.id === id);
          return d && sound.current?.score(d.id, d.long / d.beats);
        }).catch(() => {});
      }
    }
    if (e.type === 'over') {
      if (room.current) room.current.playing = false;
      const mine = m.score[1];
      const theirs = m.score[-1];
      // 用比对手强很多的球员打，点数少
      const even = ranked.current !== null;
      const edge = m.online || m.rival.clone ? 0 : (even ? EVEN : overall(ratingsOf(progress.outfit, trained.current))) - RIVAL_OVERALL[m.rival.level - 1];
      const points = earned(mine, e.winner === 1, m.rival.level, m.target, edge);
      const was = inCup.current ? progress.runs[inCup.current] : undefined;
      const run = was && played(was, mine, theirs);
      const at = run ? place(run) : null;
      setDrawn(run ?? null);
      setPoint(null);
      setBest((b) => {
        // 第一场什么都是纪录，不算
        const record = (['smash', 'rally'] as const).filter((k) => progress[k] > 0 && b[k] > progress[k]);
        const base = { ...progress, taught: true, smash: Math.max(progress.smash, b.smash), rally: Math.max(progress.rally, b.rally) };
        const next = m.online || even || m.rival.clone ? base : finished(e.winner === 1 ? won(base, m.rival.level, mine, theirs) : base, m.rival.level, e.winner === 1);
        if (run) Object.assign(next, { runs: { ...progress.runs, [run.cup]: run }, cups: shelve(progress.cups, run) });
        queueMicrotask(() => keep(next));
        return { ...b, record, points };
      });
      if (ranked.current && !ranked.current.ended) {
        ranked.current.ended = true;
        void ladder.end(ranked.current.duel, 'done', mine, theirs);
      } else if (!m.online && !m.rival.clone) void ladder.climb({ level: m.rival.level, mine, theirs, target: m.target });
      queueMicrotask(async () => {
        await account.finish({ level: m.rival.level, mine, theirs, target: m.target, points, habit: log.current.habit });
        // 名次和奖金：最后一场报完了才报
        const wrong = run && at ? await account.cup(run.cup, at, run.target, purseOf(cupOf(run.cup), at, run.target)) : '';
        if (wrong) toast(wrong, 'error');
      });
      counts.ended();
      sound.current?.play(e.winner === 1 ? 'win' : 'lose');
      setMode('over');
      const long = stage.current?.celebrate(e.winner, e.winner === 1 ? progress.outfit.win : winOf(m.rival), run && at === 1 ? run.cup : null) ?? 0;
      if (long && !calm()) {
        setCurtain(e.winner);
        lift.current = window.setTimeout(() => setCurtain(null), long * 1000);
      }
    }
  };

  // 联机：这一帧里要告诉对方的话，画完就发
  const speak = (m: Match) => {
    for (const w of m.wires.splice(0)) room.current?.send(w);
  };

  /** 手机上现在怎么选落点。新手关里两种都要试，选过了才照选的来 */
  const steering = () => (course.current && !course.current.picked ? 'both' : progress.steer);

  /** 这一拍打到哪：按着 W A S D 就听它的，没按就看滑得往哪边斜，都没有就往对方空着的那边偏一点 */
  const shotAt = (m: Match, intent: Intent, slant = 0) => {
    const strokes = m.choices;
    const { dir: d } = control.current;
    const empty = m.phase === 'ready' ? 0 : m.foe.body.r > 0.25 ? 0.6 : m.foe.body.r < -0.25 ? -0.6 : 0;
    // 选了“按小球场”的人，滑歪了不算数
    const tilt = Math.abs(slant) > 0.15 && !(control.current.device === 'touch' && steering() === 'pad') ? slant : 0;
    const side = d.x || tilt || empty;
    return { aim: side, target: strokes && m.phase === 'rally' ? spotOf(strokes[intent], side, d.y) : undefined, flat: d.y > 0 ? 0 : d.y < 0 ? 0.85 : 0.45, deep: d.y };
  };
  const put = (name: keyof typeof tags.current, p: { x: number; y: number } | null) => {
    const el = tags.current[name];
    if (!el) return;
    el.hidden = !p;
    if (p) el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%)`;
  };

  /** 每帧：对面场上的落点、时机圈旁边的字、两边的体力条 */
  const guide = (m: Match, s: Stage) => {
    const strokes = m.choices;
    const { dir: d } = control.current;
    const live = !paused.current && !s.replaying;
    // 按着 W A S D：对面场上亮出要打的那一块
    const serve = m.phase === 'ready' && m.server === 1;
    const aiming = live && (d.x || d.y) && (serve || m.phase === 'rally');
    // 圈有多大，球就真的会散多大：控球好、有力气的时候很小，累了就大到线外面去
    const loose = circle(m.me.body, m.me.skill.spread, d.y < 0);
    // 颜色和体力条一样：条黄了圈也黄，条红了圈也红
    const tint = vigour(m.me.body.legs);
    const spot = serve ? serveSpot(Math.sign(m.me.home.r) || 1, d.y >= 0, d.x, d.y) : { r: -d.x * (COURT.halfSingles - EDGE), d: d.y > 0 ? 6 : d.y < 0 ? 1.5 : 4 };
    s.target.set(aiming ? toWorld(-1, spot, 0) : null, tint, Math.max(0.26, loose + 0.03) / 0.633);
    if (aiming && strokes && m.phase === 'rally') m.show('attack', d.x);
    // 时机圈旁边：这一拍难在哪
    const c = m.me.contact;
    const word = !live || !s.ring.on || !c ? '' : c.cut ? t('Intercept') : m.me.dive ? t('Dive') : m.me.fooled ? t('Wrong way') : m.me.hard > 0.66 ? t('Hard to reach') : '';
    const ring = tags.current.ring;
    if (ring && word && ring.textContent !== word) ring.textContent = word;
    const ball = word ? s.project(m.shuttle.p) : null;
    put('ring', ball && { x: ball.x, y: ball.y - s.renderer.domElement.clientHeight * 0.085 });
    // 说的话冒在头顶上：球在飞的时候先不出来，挡着看球
    for (const [who, side] of [['mine', m.me], ['theirs', m.foe]] as const) {
      const line = lines.current[who];
      const el = tags.current[who];
      if (!el || (!line && el.hidden)) continue;
      const now = performance.now();
      if (line && !line.from && m.phase !== 'rally') {
        line.from = now;
        el.textContent = line.text;
      }
      const on = line && line.from > 0 && now - line.from < 2600 && m.phase !== 'rally';
      if (line && line.from && !on) lines.current[who] = null;
      const head = on ? s.project(toWorld(side.side, side.body, 2.05)) : null;
      put(who, head && { x: Math.max(60, Math.min(s.renderer.domElement.clientWidth - 60, head.x)), y: head.y });
    }
    const { wish } = m.me;
    const stand = tags.current.stand;
    const waiting = live && wish && m.phase === 'rally' && m.hitter === 1;
    if (stand && waiting) {
      const name = wish.d < 2.75 ? t('Rush net') : wish.d > 4.4 ? t('Drop back') : wish.r > 0.3 ? t('Right') : wish.r < -0.3 ? t('Left') : t('Middle');
      if (stand.textContent !== name) stand.textContent = name;
    }
    // 高球来了，跳不跳自己定
    const { current: c0 } = course;
    const high = live && learned.current.size > 2 && (!c0 || c0.step === 'jump') && m.canJump;
    const button = tags.current.jump;
    if (button) button.hidden = !(high && control.current.device === 'touch');
    // 手机：小球场。三种打法都教过了才出来，一样一样学
    const touch = control.current.device === 'touch';
    const board = pad.current;
    const show = live && touch && learned.current.size > 2 && m.phase !== 'over' && steering() !== 'slide' && (!c0 || c0.pad);
    if (board && board.hidden === show) {
      board.hidden = !show;
      frame.current?.toggleAttribute('data-aim', show);
    }
    if (board && show) {
      const chosen = d.x !== 0 || d.y !== 0;
      board.toggleAttribute('data-on', chosen);
      // 点画在线里面，和场上亮的那个圈是同一个地方
      // 圈跟场上那个一个比例，占小球场宽度的几成
      board.style.setProperty('--loose', ((loose * 0.84) / COURT.halfSingles).toFixed(2));
      board.style.setProperty('--blot', tint);
      board.style.setProperty('--x', (0.5 + d.x * 0.35).toFixed(3));
      board.style.setProperty('--y', d.y > 0 ? '0.2' : d.y < 0 ? '0.77' : '0.46');
      const z = workout.current?.zone;
      board.toggleAttribute('data-zone', Boolean(z));
      if (z) {
        // 和白点一个算法：对面的左右是反的，底边是网
        const x = (r: number) => 0.5 - (r / COURT.halfSingles) * 0.42;
        const y = (d: number) => 0.94 - (d / COURT.halfLength) * 0.87;
        for (const [k, v] of [['--zl', x(z.r1)], ['--zr', 1 - x(z.r0)], ['--zt', y(z.d1)], ['--zb', 1 - y(z.d0)]] as const) board.style.setProperty(k, `${(v * 100).toFixed(1)}%`);
      }
      board.style.setProperty('--fx', (0.5 - (m.foe.body.r / COURT.halfSingles) * 0.42).toFixed(3));
      board.style.setProperty('--fy', (0.94 - (m.foe.body.d / COURT.halfLength) * 0.87).toFixed(3));
    }
    const remind = high && control.current.device === 'mouse' && jumps.current < 2;
    if (stand && remind && stand.textContent !== t('Right button: jump')) stand.textContent = t('Right button: jump');
    const foot = waiting ? s.project(toWorld(1, wish, 0)) : remind ? s.project(toWorld(1, m.me.body, 0)) : null;
    put('stand', foot && { x: foot.x, y: foot.y + (remind ? 54 : 26) });
    for (const [el, { legs, tank }] of [[myLegs.current, m.me.body], [theirLegs.current, m.foe.body]] as const) {
      if (!el) continue;
      const full = tank.toFixed(2);
      if (el.style.getPropertyValue('--tank') !== full) el.style.setProperty('--tank', full);
      const now = String(Math.round(legs * 100));
      if (el.getAttribute('aria-valuenow') === now) continue;
      el.setAttribute('aria-valuenow', now);
      el.style.setProperty('--legs', legs.toFixed(2));
      el.style.setProperty('--tone', vigour(legs));
      el.toggleAttribute('data-low', legs < 0.28);
    }
  };

  const hit = (intent: Intent, slant = 0, ago = 0) => {
    const m = match.current;
    if (!m || m.demo || paused.current) return;
    setIntro(false);
    if (stage.current?.replaying) return stage.current.skip();
    if (m.phase === 'dead') return m.skip();
    const { current: lesson } = course;
    if (lesson) {
      if (lesson.step === 'pick' || lesson.step === 'end') return;
      if (lesson.waits) return setNudge((n) => n + 1);
      const { x, y } = control.current.dir;
      lesson.swung(x || (Math.abs(slant) > 0.15 ? slant : 0), x !== 0 || y !== 0);
    }
    const a = shotAt(m, intent, slant);
    const used = m.press(intent, a.aim, false, stage.current?.speed === 1 ? ago : 0, a.target, a.flat, a.deep);
    if (used) setUsed({ intent, key: m.clock, jump: m.me.leap > 0 });
    // 小球场上选的落点用掉了；拇指还按着就接着用
    const c = control.current;
    if (used && c.device === 'touch' && (c.dir.x || c.dir.y)) {
      if (!c.held) c.dir = { x: 0, y: 0 };
      if (progress.aimed < 3) keep({ ...progress, aimed: progress.aimed + 1 });
    }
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
    if (!m || paused.current || !m.canPause || (course.current && course.current.step !== 'hold')) return;
    if (m.pause(shotAt(m, 'deep').aim)) setCall({ text: t('Hold'), tone: 'surface', key: m.clock });
  };
  const takeOff = () => {
    const m = match.current;
    if (!m || m.demo || paused.current || stage.current?.replaying || learned.current.size < 3 || (course.current && course.current.step !== 'jump')) return;
    if (m.jump()) {
      jumps.current += 1;
      setCall({ text: t('Jump'), tone: 'peach', key: m.clock });
    } else if (m.phase === 'rally' && m.hitter === -1 && m.me.body.legs <= 0.3 && (m.me.contact?.p.y ?? 0) > 2.05) setCall({ text: t('Low stamina'), tone: 'peach', key: m.clock });
  };
  const aimAt = (u: number, v: number) => {
    const c = control.current;
    const was = c.dir;
    c.held = true;
    c.dir = padAim(u, v);
    if (Math.round(was.x) !== Math.round(c.dir.x) || Math.round(was.y) !== Math.round(c.dir.y)) navigator.vibrate?.(6);
  };
  const openMenu = (on: boolean) => {
    setMenu(on);
    // 联机的时候球不等人，菜单只是盖在上面
    if (match.current?.online) return;
    paused.current = on;
    if (!on) ramp.current = 0.15;
  };

  // 画面没了：比赛先停住。还回来就停在暂停页，准备好了再接着打；一直没回来就请他重新打开
  const waiting = useRef(0);
  lost.current = (gone) => {
    window.clearTimeout(waiting.current);
    if (mode === 'play' && !match.current?.online) {
      if (gone) paused.current = true;
      else openMenu(true);
    }
    if (gone) waiting.current = window.setTimeout(() => setDark(true), 2000);
    else setDark(false);
  };
  useEffect(() => () => window.clearTimeout(waiting.current), []);

  // 焦点落在最下面的按钮上，浏览器会把卡片滚下去：滚回来，先看到谁赢了、几比几
  useEffect(() => {
    if (mode === 'over' && curtain === null) card.current?.scrollTo(0, 0);
  }, [mode, curtain]);

  // 第一场的教学：球到面前时放慢，告诉你这一球按哪个键。三种都打过就不再出现
  onCut.current = (c) => {
    const name = c.mine ? (progress.outfit.player === 'you' ? t('You') : personName(playerOf(progress.outfit.player).name)) : nameOf(rival);
    const key = performance.now();
    setCall(null);
    setCut({ title: c.kind === 'save' ? t('Great save') : t(strokeName[c.stroke]), name, more: c.kmh ? t('{n} km/h', { n: Math.round(c.kmh) }) : '', mine: c.mine, shape: c.shape, long: c.long, key });
    window.setTimeout(() => setCut((x) => (x?.key === key ? null : x)), c.long * 1000);
  };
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
    if (workout.current) s.zone = workout.current.zone;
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
    const { current: lesson } = course;
    if (lesson) {
      const speed = lesson.speed();
      ramp.current = Math.min(1, ramp.current + 0.02);
      s.speed = Math.min(speed, ramp.current);
      const { step, move, at, got, need } = lesson;
      const intent = step === 'deep' || step === 'soft' || step === 'attack' ? step : null;
      const stroke = (intent && (m.choices?.[intent] ?? (drill?.step === step ? drill.stroke : PLAIN[intent]))) || 'clear';
      // 选一种、学完了：等画面停住再出来
      const card = step === 'pick' || step === 'end' ? speed === 0 : true;
      const key = [step, move, got, stroke, m.me.held, card].join();
      if (key !== drilled.current) {
        drilled.current = key;
        setDrill({ step, move, at, total: lesson.steps.length, got, need, stroke, held: m.me.held, leaps: canLeap(humanSkill(ratingsOf(progress.outfit, trained.current), progress.outfit)), card });
      }
      return;
    }
    const missing = learned.current.size < 3;
    const c = m.me.contact;
    const { due } = m;
    if (missing && m.phase === 'rally' && c && due !== null && !m.me.swing && due < 0.5) {
      if (!lessonNow.current) {
        const left = (['deep', 'attack', 'soft'] as Lesson[]).filter((l) => !learned.current.has(l));
        const fits: Lesson[] = c.p.y > 2 ? ['attack', 'soft', 'deep'] : ['deep', 'soft', 'attack'];
        lessonNow.current = fits.find((l) => left.includes(l)) ?? left[0];
        setLesson({ way: lessonNow.current, stroke: m.choices![lessonNow.current] });
      }
      // 越靠近击球点越慢，到了就停住等你
      s.speed = due < 0.06 ? 0 : Math.max(0.14, (due - 0.06) / 0.44);
      m.patient = s.speed === 0;
    } else {
      m.patient = false;
      ramp.current = Math.min(1, ramp.current + 0.02);
      if (s.speed !== ramp.current) s.speed = ramp.current;
    }
  };

  // 操作
  const latest = useRef({ hit, holdOn, takeOff, openMenu, menu });
  latest.current = { hit, holdOn, takeOff, openMenu, menu };
  useEffect(() => {
    if (mode !== 'play' || !canvas.current || !tools.current) return;
    const h = control.current;
    const flying = () => match.current?.phase === 'rally' && match.current.hitter === 1;
    const off = listen(canvas.current, {
      swing: (intent, slant, ago) => latest.current.hit(intent, slant, ago),
      turn: () => (flying() ? 'stand' : 'swing'),
      stand(d) {
        const m = match.current;
        // 刚打完那一下手还在滑，不算
        if (!m || paused.current || m.since <= 0.24) return;
        m.place(standAt(d));
        course.current?.moved(d);
      },
      steer(d) {
        h.dir = d;
        setDir(d);
      },
      pause: () => latest.current.holdOn(),
      jump: () => latest.current.takeOff(),
      menu: () => latest.current.openMenu(!latest.current.menu),
      device(kind) {
        if (h.device === kind) return;
        h.device = kind;
        setDevice(kind);
      },
    }, tags.current.jump);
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

  // 背景音乐跟着画面走。首页的封面、最后一分落地以后、庆祝、回放都不放
  const track: Track | null = mode === 'idle' || (mode === 'play' && (rerun || match.current?.done)) || (mode === 'over' && curtain !== null) ? null
    : mode === 'over' ? 'result'
    : mode !== 'play' ? 'lobby'
    : edge ? 'point' : 'match';
  useEffect(() => {
    sound.current?.music(track);
  }, [track, ready]);
  /** 游戏里的按钮都响一下：大的、小的。起跳是在打球，不算 */
  const clicked = (e: React.MouseEvent) => {
    const button = (e.target as Element).closest('button');
    if (!button || button.matches('.game-jump')) return;
    sound.current?.unlock();
    sound.current?.play(button.matches('.button-lg') ? 'tap' : 'soft');
  };

  // 只记每天的次数，不记是谁（counts.ts）
  useEffect(() => counts.saw(), []);
  useEffect(() => {
    if (mode !== 'play') return;
    const id = window.setInterval(() => !document.hidden && !paused.current && counts.half(), 30_000);
    return () => window.clearInterval(id);
  }, [mode]);

  // ———— 新手关
  /** 没走过新手关的人先走一遍，随时能跳过 */
  const begin = (r: Rival, saved: Progress) => start(r, saved, undefined, false, !saved.drilled);
  const learn = () => start(rival, progress, undefined, false, true);
  const pick = (steer: Steer) => {
    keep({ ...progress, steer });
    course.current?.next();
  };
  /** 学完了（或者跳过）：打第一场。学完的人，比赛里不再从头教 */
  const drillOver = (done: boolean) => {
    const next = { ...progress, drilled: true, ...(done ? { taught: true, tips: Math.max(3, progress.tips), aimed: 3 } : {}) };
    keep(next);
    start(rival, next);
  };

  const playing = mode !== 'idle';
  /** 正在打、刚打完的这一场属于哪一站 */
  const cupRun = mode === 'over' ? drawn : mode === 'play' && inCup.current ? progress.runs[inCup.current] : null;
  const cupEnd = cupRun && mode === 'over' ? place(cupRun) : null;
  const coaching = lesson !== null && mode === 'play';
  const next = OPPONENTS[Math.min(LAST, rival.level + 1) - 1];
  const me = playerOf(progress.outfit.player);
  const victory = score[0] > score[1];
  const full = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void frame.current?.requestFullscreen?.().catch(() => {});
  };

  return (
    <section
      ref={frame}
      onClick={clicked}
      aria-label={t('Badminton Together')}
      data-game={mode}
      data-pop={POP || undefined}
      style={POP ? ({ '--game-court': '#0b86b8' } as React.CSSProperties) : undefined}
      className={playing ? 'game-shell fixed inset-0 z-50 text-ink' : 'sticker relative isolate h-[clamp(27rem,calc(100svh-7rem-var(--tabbar)),52rem)] overflow-hidden rounded-[28px]! bg-[#17122a]!'}
    >
      <div className={playing ? 'game-court' : 'absolute inset-0'}>
      <picture className={`absolute inset-0 transition-opacity duration-500 ${ready ? 'opacity-0' : ''}`}>
        <source media="(max-aspect-ratio: 1/1)" srcSet={POP ? '/game/pop/poster-tall.webp' : '/game/poster-tall.webp'} />
        <img src={POP ? '/game/pop/poster.webp' : '/game/poster.webp'} alt="" className="size-full object-cover" fetchPriority="high" />
      </picture>
      <canvas
        ref={canvas}
        tabIndex={mode === 'play' ? 0 : -1}
        aria-label={t('Badminton Together')}
        onClick={mode === 'idle' ? play : undefined}
        className={`absolute inset-0 size-full outline-none select-none ${mode === 'play' ? 'cursor-grab touch-none active:cursor-grabbing' : mode === 'idle' ? 'cursor-pointer' : ''} ${ready ? '' : 'opacity-0'} transition-opacity duration-500`}
      />

      {mode === 'play' && (
        <div className="pointer-events-none absolute inset-0">
          <span hidden ref={(el) => { tags.current.stand = el; }} className="game-tag bg-butter!" />
          <span hidden ref={(el) => { tags.current.ring = el; }} className="game-tag bg-[var(--game-hot,#ff7d6b)]!" />
          <span hidden role="status" ref={(el) => { tags.current.theirs = el; }} className="game-tag game-says" />
          <span hidden ref={(el) => { tags.current.mine = el; }} className="game-tag game-says bg-lime!" />
          <button type="button" hidden ref={(el) => { tags.current.jump = el; }} className="game-jump">{t('Jump')}</button>
          <AimPad pad={pad} teach={progress.aimed < 3} onAim={aimAt} onLift={() => { control.current.held = false; }} />
          {wipe > 0 && <span key={wipe} aria-hidden="true" className="wipe" onAnimationEnd={(e) => e.target === e.currentTarget && setWipe(0)}><i /></span>}
          {rerun && <p className="chip absolute bottom-4 left-4 bg-lime px-3! py-1! text-subhead!">{t('Replay')}</p>}
          {cut && !rerun && <CutLine cut={cut} />}
          {call && !coaching && !rerun && (progress.feedback || call.always || workout.current || drill) && <Callout call={call} />}
          <div className="game-note">
            {rerun ? null
              : drill && course.current ? (drill.step === 'pick' ? drill.card && <PickCard onPick={pick} /> : drill.step === 'end' ? drill.card && <EndCard name={personName(rival.name)} onPlay={() => drillOver(true)} onAgain={learn} />
                : <CourseCard drill={drill} touch={device === 'touch'} nudge={nudge} />)
              : scored && practised && workout.current ? (
                <DrillCard key={marks} id={practised.id} level={practised.level} {...scored} save={account.save} signedIn={account.signedIn}
                  onAgain={() => drillOn(practised.id, practised.level)} onNext={practised.level < TOP ? () => drillOn(practised.id, practised.level + 1) : undefined} onList={gym} />
              ) : workout.current ? marks < 2 && !call && <DrillHint id={workout.current.id} touch={device === 'touch'} />
              : coaching && lesson ? <Teach lesson={lesson.way} stroke={lesson.stroke} device={device} />
              : point ? progress.hints && <Recap key={point.key} point={point} />
              : online?.status === 'left' || online?.status === 'away' ? (
                <Hint>{goneText(online)}<button type="button" onClick={lock} className="link pointer-events-auto ml-3 min-h-11 text-subhead">{t('Locker')}</button></Hint>
              )
              : quiet > 0 ? (
                <Hint>
                  <span role="timer">{t('Waiting for {name}…', { name: nameOf(rival) })} {quiet}</span>
                  {quiet >= ENOUGH && <button type="button" onClick={() => room.current?.giveUp()} className="link pointer-events-auto ml-3 min-h-11 text-subhead">{t('Cancel')}</button>}
                </Hint>
              )
              : entry !== null ? null
              : <>{tip ? <Hint>{t(tip)}</Hint> : intro ? <Intro rival={rival} /> : null}{serving && <Serve device={device} short={!progress.hints} />}</>}
          </div>
          <p className="sr-only" role="status">{point ? `${score[0]}–${score[1]}. ${t(point.line)}` : ''}</p>
        </div>
      )}
      {mode === 'play' && entry !== null && (
        <button type="button" onClick={() => stage.current?.begin()} aria-label={t('Skip')} className="game-entry">
          <Nameplate key={entry} mine={entry === 1} look={entry ? me.look : rival.look} name={entry ? (progress.outfit.player === 'you' ? t('You') : personName(me.name)) : nameOf(rival)}
            level={entry ? ladder.standing?.level ?? null : rival.level <= 9 ? rival.level : null}
            line={entry ? t('Overall {n}', { n: overall(online ? evened(progress.outfit) : ranked.current || rival.clone ? evened(progress.outfit, trained.current) : ratingsOf(progress.outfit, trained.current)) }) : cupRun ? `${t(cupName[cupRun.cup])} · ${t(roundName[cupRun.results.length])}` : placeOf(rival)} />
          <span aria-hidden="true" className="game-skip">{t('Skip')}</span>
        </button>
      )}
      {mode === 'over' && curtain !== null && (
        <button type="button" onClick={unveil} aria-label={t('Skip')} className="game-entry">
          <Nameplate small mine={curtain === 1} look={curtain === 1 ? me.look : rival.look} name={curtain === 1 ? (cupEnd === 1 ? t('Champion') : t('You win')) : t('{name} wins', { name: nameOf(rival) })} level={null} line={cupRun && cupEnd === 1 ? t(cupName[cupRun.cup]) : `${score[0]}–${score[1]}`} />
          <span aria-hidden="true" className="game-skip">{t('Skip')}</span>
        </button>
      )}
      {((mode === 'play' && entry === null) || (mode === 'over' && curtain === null)) && (
        <header className="game-top">
          {mode === 'play' && drill && <CourseBar drill={drill} />}
          {mode === 'play' && workout.current && <DrillBar drill={workout.current} marks={marks} />}
          {mode === 'play' && !drill && !workout.current && <Board rows={[
            { name: progress.outfit.player === 'you' ? t('You') : personName(me.name), score: score[0], serving: server === 1, mine: true, legs: myLegs },
            { name: nameOf(rival), score: score[1], serving: server === -1, mine: false, legs: theirLegs, bars: online ? (quiet > 0 ? 1 : bars) : undefined },
          ]} />}
          {mode === 'over' && heard && <p role="status" className="game-tag game-says relative! animate-pop">{nameOf(rival)}: {heard}</p>}
          <div className="ml-auto flex gap-2">
            {online?.status === 'playing' && room.current?.chatty && <Chatter name={nameOf(rival)} deaf={deaf} onDeaf={() => setDeaf(!deaf)} onSay={(n) => {
              room.current?.say(n);
              lines.current.mine = { text: t(LINES[n]), from: 0 };
              if (mode === 'over') toast(t(LINES[n]));
            }} />}
            {mode === 'play' && drill && drill.step !== 'end' && <button type="button" onClick={() => drillOver(false)} className="button button-quiet min-h-11! px-4!">{t('Skip')}</button>}
            <HudButton
              icon={progress.muted ? 'soundOff' : 'sound'}
              label={progress.muted ? t('Turn sound on') : t('Turn sound off')}
              onClick={() => {
                keep({ ...progress, muted: !progress.muted });
                sound.current?.mute(!progress.muted);
              }}
            />
            {!progress.muted && (
              <button
                type="button" aria-label={t('Music')} aria-pressed={!progress.quiet}
                onClick={() => {
                  keep({ ...progress, quiet: !progress.quiet });
                  sound.current?.quiet(!progress.quiet);
                }}
                className="button button-quiet size-11 min-h-0! rounded-full! p-0!"
              >
                <Icon name="music" className={`size-5 ${progress.quiet ? 'opacity-35' : ''}`} />
              </button>
            )}
            {mode === 'play' ? <HudButton icon="list" label={t('Menu')} onClick={() => openMenu(true)} /> : <HudButton icon="x" label={t('Quit')} onClick={quit} />}
          </div>
        </header>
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
            {/* 付完回来，三维场景还在下载（或者打不开）：先告诉他钱到哪了 */}
            {shop.arrival && <Arrival arrival={shop.arrival} />}
            <div className="flex w-full flex-wrap gap-3">
              {!failed && (
                <button type="button" onClick={play} aria-busy={busy || undefined} className="button button-lg whitespace-nowrap max-sm:flex-auto max-sm:px-4">
                  {busy ? <span aria-hidden="true" className="size-5 animate-spin rounded-full border-[3px] border-current border-t-transparent" /> : <Icon name="play" className="size-5" />}
                  {t('Play the game')}
                </button>
              )}
              <a href={location.pathname.startsWith('/arena/') ? '/courts/' : '#courts'} className="button button-lg button-quiet whitespace-nowrap max-sm:flex-auto max-sm:px-4">{t('Find a court')}</a>
            </div>
          </div>
        </div>
      )}

      {mode === 'face' && face && (
        <FaceEditor
          face={face.now} done={face.first ? t('Start match') : t('Done')} onClose={face.first ? quit : lock}
          onView={(part) => { if (stage.current) stage.current.detail = part; }}
          onChange={(now) => {
            setFace({ ...face, now });
            stage.current?.wear({ ...progress.outfit, player: 'you', face: pack(now) });
            if (match.current) stage.current?.me.grin(match.current.clock);
          }}
          onDone={() => {
            const outfit = { ...progress.outfit, player: 'you', face: pack(face.now) };
            wear(outfit);
            if (face.first) begin(rival, { ...progress, outfit });
            else lock();
          }}
        />
      )}
      {mode === 'locker' && (
        <Locker
          selfie={selfie}
          outfit={progress.outfit} trying={trying} target={progress.target} save={account.save} points={account.points} signedIn={account.signedIn}
richest={richest}
          rival={rival} beaten={progress.beaten} onRival={setRival}
          onLook={(kind) => {
            if (stage.current && kind !== 'string') stage.current.detail = kind;
            sound.current?.unlock();
            if (kind !== 'win') void stage.current?.audition(null);
          }}
          onTry={(o) => {
            setTrying(o);
            stage.current?.wear(o);
            if (stage.current?.detail === 'win') void stage.current.audition(o.win);
          }} onWear={wear} onTarget={(target) => keep({ ...progress, target })}
          onBuy={buy} onTrain={account.train} shop={shop} first={strung ? 'racket' : undefined} onStrings={() => { setTrying(progress.outfit); setMode('string'); }} onFace={() => sculpt(false)} onOnline={() => openRank()} onTraining={gym} onCup={cups} standing={ladder.standing} onPlay={(r) => begin(r, progress)} onClose={quit}
        />
      )}
      {mode === 'string' && (
        <Stringer
          outfit={progress.outfit} save={account.save} points={account.points} signedIn={account.signedIn} stage={theStage} sound={theSound} fit={benchAt}
          onBuy={(id) => buy('string', id)} onWear={(o) => { wear(o); setTrying(o); }}
          onClose={() => { setStrung(true); setMode('locker'); }}
        />
      )}
      {mode === 'rank' && (
        <Ladder
          standing={ladder.standing} signedIn={account.signedIn} way={way} seeking={ladder.seeking} found={duel.found} back={Boolean(duel.back)} wrong={duel.wrong} prize={ladder.prize}
          onLook={show} onClone={spar}
          onSeek={(which) => search.current(which)} onFriend={() => void meet(null)} onStop={ladder.stop}
          onClose={lock}
        />
      )}
      {mode === 'gym' && (
        <Training bests={progress.drills} save={account.save} signedIn={account.signedIn} first={practised && { ...practised, level: Math.min(practised.level, openTo(bestOf(practised.id, progress.drills, account.save?.drills))) }} onStart={drillOn} onClose={lock} />
      )}
      {mode === 'cup' && (
        <CupPage runs={progress.runs} shelf={shelfOf(progress.cups, account.save?.cups)} target={progress.target} mine={lookOf(progress.outfit)} first={cupAt}
          onTarget={(target) => keep({ ...progress, target })} onEnter={cupIn} onPlay={cupOn} onClose={lock} />
      )}
      {mode === 'room' && online && <Lobby state={online} onClose={quit} onBack={lock} />}

      {mode === 'play' && <Keys dir={dir} used={used} />}
      {mode === 'play' && menu && (
        <PauseMenu
          online={Boolean(online)} touch={device === 'touch'} steer={progress.steer} onSteer={(steer) => keep({ ...progress, steer })} hints={progress.hints} onHints={(hints) => { keep({ ...progress, hints }); setTip(''); }} feedback={progress.feedback} onFeedback={(feedback) => keep({ ...progress, feedback })} onLearn={online || ranked.current || workout.current || cupRun ? undefined : learn} away={workout.current ? t('Drills') : cupRun ? t('Bracket') : t('Change opponent')} first={progress.view === 'first'} onResume={() => openMenu(false)} onChange={workout.current ? gym : cupRun ? cups : lock} onLeave={quit} onFull={full}
          onView={() => {
            const view = progress.view === 'first' ? 'behind' : 'first';
            keep({ ...progress, view });
            stage.current?.setView(view);
            openMenu(false);
          }}
        />
      )}
      {playing && dark && (
        <div className="pointer-events-auto absolute inset-0 z-20 grid place-items-center bg-black/45 p-4">
          <div role="alert" className="sticker animate-sheet grid w-full max-w-sm gap-4 p-5">
            <p className="font-bold">{t('The picture stopped. Reload to keep playing.')}</p>
            <button type="button" autoFocus onClick={reload} className="button button-lg w-full">{t('Reload')}</button>
          </div>
        </div>
      )}
      {mode === 'over' && curtain === null && (
        <div ref={card} className="game-card pointer-events-auto">
          {cupRun ? (
            <CupCard run={cupRun} rival={rival} mine={lookOf(progress.outfit)} score={score} points={best.points} purse={cupEnd ? purseOf(cupOf(cupRun.cup), cupEnd, cupRun.target) : 0}
              onNext={() => cupOn(cupRun)} onAgain={() => { cupIn(cupRun.cup); cups(); }} onList={cups}
              onShare={() => void tell(t('I won the {cup} in Badminton Together.', { cup: t(cupName[cupRun.cup]) }))} extra={cupEnd ? <PlayForReal /> : null} />
          ) : <Result
            rival={rival} next={next} victory={victory} score={score} best={best} progress={progress}
            onPlay={(r) => start(r, progress, undefined, Boolean(r.clone))} onLocker={lock} total={account.points}
            online={online} onAgain={ranked.current ? () => openRank(ranked.current?.way ?? way) : again} onMore={() => void onceMore()} onBoard={() => openRank()} onRose={() => sound.current?.rise()}
            ranked={Boolean(ranked.current)} casual={ranked.current?.way === 'casual'} bot={!online} standing={ladder.standing} change={ladder.change} rose={ladder.rose}
          />}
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
          <p className="text-subhead text-ink-secondary">{t('Waiting for your friend to join')}</p>
          <input readOnly value={url} aria-label={t('Copy link')} onFocus={(e) => e.target.select()} className="field text-subhead!" />
          <button type="button" autoFocus onClick={send} className="button button-lg w-full"><Icon name="share" className="size-5" />{t('Invite friends')}</button>
          <p role="status" className="flex items-center justify-center gap-2 text-footnote font-bold text-ink-secondary"><Spinner />{t('Waiting for your friend to join')}</p>
        </>
      ) : state.status === 'joining' ? (
        <p role="status" className="flex items-center gap-2 py-3 font-bold"><Spinner />{t('Joining match')}</p>
      ) : (
        <>
          <p role="status" className="py-1 font-bold">{state.status === 'full' ? t('Two people are already playing here.') : state.status === 'left' || state.status === 'away' ? goneText(state) : t('Couldn’t connect. Check your network and try again.')}</p>
          <button type="button" onClick={onBack} className="button w-full">{t('Locker')}</button>
        </>
      )}
      <p className="text-footnote text-ink-secondary">{t('Same overall for both players')}</p>
    </section>
  );
}

const Spinner = () => <span aria-hidden="true" className="size-4 animate-spin rounded-full border-[3px] border-current border-t-transparent" />;

const Hint = ({ children }: { children: ReactNode }) => (
  <p className="sticker animate-pop max-w-sm px-4 py-2.5 text-center text-subhead font-bold">{children}</p>
);

/** 开场：对手是谁、打法是什么（知道了就有办法打） */
/** 出场时的名牌：名字大，几级、哪里人小 */
function Nameplate({ mine, look, name, level, line, small }: { small?: boolean; mine: boolean; look: Look; name: string; level: number | null; line: string }) {
  return (
    <span className="game-plate" data-mine={mine || undefined} data-small={small || undefined}>
      <b>{name}</b>
      <span className="flex items-center gap-2">
        {level !== null && <Badge level={level} big />}
        <span className="chip px-4! py-2! text-title3!" style={{ background: look.shirt, color: look.shirt === '#17140f' ? '#ffffff' : '#17140f' }}>{line}</span>
      </span>
    </span>
  );
}

function Intro({ rival }: { rival: Rival }) {
  return (
    <div className="sticker animate-sheet flex w-full max-w-md items-center gap-3 p-3.5">
      <Shirt look={rival.look} n={rival.level} />
      <div className="min-w-0">
        <p className="text-headline">{nameOf(rival)} <span className="text-footnote font-bold text-ink-secondary">{placeOf(rival)}</span></p>
        <p className="text-subhead text-ink-secondary">{t(rival.line)}</p>
      </div>
    </div>
  );
}

/** 一分结束：谁得分、怎么得的，一个词。菜单里能关 */
function Recap({ point }: { point: Point }) {
  return <p className="game-recap animate-sheet" data-mine={point.mine || undefined}><b>{t(point.line)}</b></p>;
}

/** 发给别人看 */
async function tell(text: string) {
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

function Result({ rival, next, victory, score, best, progress, onPlay, onLocker, total, online, onAgain, onMore, onBoard, onRose, ranked, casual, bot, standing, change, rose }: {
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
  /** 排位、普通对战：和刚才的真人再来一场 */
  onMore: () => void;
  /** 看排行榜 */
  onBoard: () => void;
  /** 升了一级：响一声 */
  onRose: () => void;
  /** 服务器配的对手：排位，或者普通对战 */
  ranked: boolean;
  /** 普通对战：不算分 */
  casual: boolean;
  /** 对面是电脑：不用等对方报比分 */
  bot: boolean;
  standing: Standing | null;
  /** 排位分加减了多少；null = 还没定 */
  change: number | null;
  rose: boolean;
}) {
  useEffect(() => {
    if (rose) onRose();
  }, [rose]); // eslint-disable-line react-hooks/exhaustive-deps
  /** 真人还在，可以再来一场 */
  const more = ranked && !bot && online?.status === 'playing';
  /** 排位打到一半，对方走了 */
  const alone = ranked && online?.status === 'left';
  const away = ranked && online?.status === 'away';
  const last = rival.level === LAST;
  const forward = victory && !last ? OPPONENTS[Math.max(next.level, Math.min(progress.open, rival.level + 2)) - 1] : rival;
  async function share() {
    const text = victory ? t('I beat {name} {score} in Badminton Together.', { name: nameOf(rival), score: `${score[0]}–${score[1]}` }) : t('Can you beat {name} in Badminton Together?', { name: nameOf(rival) });
    await tell(text);
  }
  return (
    <div className="grid gap-4 pb-2">
      <div className="sticker animate-sheet grid gap-4 p-5">
        <div className="flex items-center gap-3">
          <Shirt look={rival.look} n={rival.level} />
          <div className="min-w-0 flex-1">
            <h2 className="text-title2 text-balance">{away ? t('You were away for too long.') : alone ? t('{name} left the match', { name: nameOf(rival) }) : victory ? t('You beat {name}', { name: nameOf(rival) }) : t('{name} wins', { name: nameOf(rival) })}</h2>
            <p className="text-footnote font-bold text-ink-secondary">{levelText(rival)}</p>
          </div>
          <p className="text-title font-black tabular-nums">{score[0]}–{score[1]}</p>
        </div>
        {casual && <p className="text-subhead font-bold text-ink-secondary">{t('Not ranked')}</p>}
        {!casual && standing && (ranked || standing.rating > 0) && (ranked || (change ?? 0) > 0) && (
          <div className="grid gap-2">
            <Climb s={standing} change={change} rose={rose} />
            {ranked && !bot && change === null && <p className="text-footnote text-ink-secondary">{alone ? t('If they don’t come back within a minute, the win is yours.') : t('Waiting for {name}’s result', { name: nameOf(rival) })}</p>}
          </div>
        )}
        {!ranked && (progress.wins > 1 || progress.days > 1) && (
          <p className="flex flex-wrap gap-1.5">
            {progress.wins > 1 && <span className="chip bg-lime">{t('{n}-win streak', { n: progress.wins })}</span>}
            {progress.days > 1 && <span className="chip bg-peach">{t('{n}-day streak', { n: progress.days })}</span>}
          </p>
        )}
        <dl className="grid grid-cols-2 gap-2">
          <Stat label={t('Fastest smash')} value={best.smash ? t('{n} km/h', { n: best.smash }) : '–'} tint="bg-butter" record={best.record.includes('smash')} />
          <Stat label={t('Longest rally')} value={t('{n} shot|{n} shots', { n: best.rally })} tint="bg-lavender" record={best.record.includes('rally')} />
        </dl>
        <button type="button" onClick={onLocker} className="press flex items-center gap-2.5 rounded-2xl border-2 border-stroke bg-surface px-3.5 py-2.5 text-left">
          <span className="chip animate-pop gap-1 bg-butter text-on-accent tabular-nums"><Icon name="coins" className="size-4" />+{best.points}</span>
          <span className="min-w-0 flex-1 text-subhead font-bold">{progress.outfit.player === 'you' ? t('Upgrade your player') : t('Players, rackets, shoes')}</span>
          <span className="text-footnote font-bold text-ink-secondary tabular-nums">{t('{n} points', { n: total })}</span>
          <Icon name="chevronRight" className="size-4 shrink-0" />
        </button>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          {more ? (
            <Button type="button" autoFocus busy={online.again === 'me'} onClick={onMore} className="button-lg">
              {online.again === 'me' ? t('Waiting for {name}…', { name: nameOf(rival) }) : online.again === 'them' ? t('{name} wants to play again', { name: nameOf(rival) }) : t('Play again')}
            </Button>
          ) : ranked ? (
            <button type="button" autoFocus onClick={onAgain} className="button button-lg"><Icon name="bolt" className="size-5" />{t('Find match')}</button>
          ) : rival.clone ? (
            <button type="button" autoFocus onClick={() => onPlay(rival)} className="button button-lg">{t('Play again')}</button>
          ) : online ? (
            <Button type="button" autoFocus busy={online.again === 'me' && online.status === 'playing'} disabled={online.status !== 'playing'} onClick={onAgain} className="button-lg">
              {online.status !== 'playing' ? goneText(online) : online.again === 'them' ? t('{name} wants to play again', { name: nameOf(rival) }) : t('Play again')}
            </Button>
          ) : (
          <button type="button" autoFocus onClick={() => onPlay(forward)} className="button button-lg">
            {victory && !last ? t('Next match') : t('Play again')}
          </button>
          )}
          <button type="button" onClick={share} aria-label={t('Share')} className="button button-lg button-quiet aspect-square p-0!"><Icon name="share" className="size-5" /></button>
        </div>
        {more && <button type="button" onClick={onAgain} className="link min-h-11 justify-self-center text-subhead">{t('Find match')}</button>}
        {!more && (ranked || rival.clone) && <button type="button" onClick={onBoard} className="link min-h-11 justify-self-center text-subhead">{t('Leaderboard')}</button>}
        {!online && !ranked && !rival.clone && <ul className="grid grid-cols-9 gap-1" aria-label={t('Opponents')}>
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
    {record && <dd className="chip animate-pop absolute -top-4 right-2 bg-lime">{t('New record')}</dd>}
  </div>
);
