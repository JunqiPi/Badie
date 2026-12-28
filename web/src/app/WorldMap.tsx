// 首页的世界地图：白点是陆地，黑点是真实的球馆，越大越多。羽毛球在有对手的城市之间飞，落到哪就标出那里有几家球馆。
// 指着哪里就显示哪个国家（或城市）、几家球馆，点一下进那一页

import { useEffect, useRef, useState } from 'react';
import type { World } from '../lib/world';
import { currentLocale, t, useLocale } from './i18n';
import { navigate } from './router';

let data: Promise<World> | undefined;
export const loadWorld = () =>
  (data ??= fetch('/world.json').then((r) => {
    if (!r.ok) throw new Error(String(r.status));
    return r.json() as Promise<World>;
  }).catch((error) => {
    data = undefined;
    throw error;
  }));

export function useWorld() {
  const [world, setWorld] = useState<World>();
  useEffect(() => {
    let gone = false;
    loadWorld().then((w) => !gone && setWorld(w)).catch(() => undefined);
    return () => {
      gone = true;
    };
  }, []);
  return world;
}

export function countryName(code: string) {
  const upper = code.toUpperCase();
  const short = new Intl.DisplayNames([currentLocale()], { type: 'region', style: 'short' }).of(upper) ?? upper;
  // 有的语言短名是缩写（AS、UK），那就用全名
  return /[.॰]|^[A-Z]+$/.test(short) ? (new Intl.DisplayNames([currentLocale()], { type: 'region' }).of(upper) ?? short) : short;
}

/** 球馆目录有中文版：在 /zh/ 首页上点过去还是中文 */
export const inLanguage = (path: string) =>
  document.documentElement.dataset.fixedLocale === 'zh-Hans' && /^\/courts\/[a-z]/.test(path) ? `/zh${path}` : path;

const INK = '#17140f';

export function WorldMap({ world }: { world?: World }) {
  useLocale();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [over, setOver] = useState<{ country: number; city: number; x: number; y: number } | null>(null);
  /** 球刚落在哪个城市 */
  const [landed, setLanded] = useState(-1);
  const hot = useRef(-1);
  const redraw = useRef<() => void>(() => {});
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const { current: box } = rail;
    if (box) box.scrollLeft = ((180 - new Date().getTimezoneOffset() / 4) / 360) * box.scrollWidth - box.clientWidth / 2;
  }, []);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !world) return;
    const ctx = el.getContext('2d')!;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = 0;
    let unit = 1;
    let frame = 0;
    let seen = false;
    // 点画在另一张画布上，只有大小或者指着的国家变了才重画
    const base = document.createElement('canvas');

    const dots = () => {
      const ratio = Math.min(2, devicePixelRatio || 1);
      width = el.clientWidth;
      unit = width / world.columns;
      const w = Math.round(width * ratio);
      const h = Math.round(world.rows * unit * ratio);
      for (const c of [el, base]) {
        c.width = w;
        c.height = h;
      }
      const b = base.getContext('2d')!;
      b.scale(ratio, ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const dot = (column: number, row: number, r: number) => {
        const x = (column + 0.5) * unit;
        const y = (row + 0.5) * unit;
        b.moveTo(x + r * unit, y);
        b.arc(x, y, r * unit, 0, 7);
      };
      b.fillStyle = '#ffffff';
      b.beginPath();
      let at = 0;
      for (const [i, run] of world.land.entries()) {
        if (i % 2) for (let k = at; k < at + run; k++) dot(k % world.columns, Math.floor(k / world.columns), 0.34);
        at += run;
      }
      b.fill();
      for (const pass of [false, true]) {
        b.fillStyle = pass ? '#ff5a3c' : INK;
        b.beginPath();
        for (let i = 0; i < world.cells.length; i += 4) {
          if ((world.cells[i + 3] === hot.current) !== pass) continue;
          dot(world.cells[i], world.cells[i + 1], Math.min(0.62, 0.34 + Math.log10(world.cells[i + 2]) * 0.12) * (pass ? 1.2 : 1));
        }
        b.fill();
      }
    };

    // 羽毛球：从一个城市飞到下一个，出手快、越飞越慢，和真球一样
    const cities = world.cities;
    let from = Math.floor(Math.random() * cities.length);
    let to = (from + 3) % cities.length;
    let began = 0;
    let told = 0;
    const flight = 2100;
    const path = (u: number) => {
      const a = cities[from];
      const b = cities[to];
      const x1 = a[1] * unit;
      const y1 = a[2] * unit;
      const x2 = b[1] * unit;
      const y2 = b[2] * unit;
      const s = (1 - Math.exp(-2.4 * u)) / (1 - Math.exp(-2.4));
      const lift = Math.min(world.rows * unit * 0.34, Math.hypot(x2 - x1, y2 - y1) * 0.42 + 14);
      const hump = Math.sin(Math.PI * u ** 1.25) * lift;
      return [x1 + (x2 - x1) * s, y1 + (y2 - y1) * s - hump] as const;
    };

    const draw = (now: number) => {
      ctx.clearRect(0, 0, width, world.rows * unit);
      ctx.drawImage(base, 0, 0, width, world.rows * unit);
      const pin = Math.max(3.5, unit * 1.05);
      for (const [i, c] of cities.entries()) {
        ctx.beginPath();
        ctx.arc(c[1] * unit, c[2] * unit, i === to || i === from ? pin * 1.25 : pin, 0, 7);
        ctx.fillStyle = '#d4f33f';
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = INK;
        ctx.stroke();
      }
      if (still) return;
      if (!began) began = now;
      let u = (now - began) / flight;
      if (u >= 1 && !told) {
        told = now;
        setLanded(to);
      }
      if (told && now - told > 1900) {
        told = 0;
        setLanded(-1);
        from = to;
        to = (to + 1 + Math.floor(Math.random() * (cities.length - 1))) % cities.length;
        began = now;
        u = 0;
      }
      const head = Math.min(1, u);
      const tail = Math.max(0, u - 0.3);
      if (tail < 1) {
        for (const [style, w] of [[INK, 5.5], ['#ffffff', 2.8]] as const) {
          ctx.beginPath();
          for (let k = 0; k <= 26; k++) {
            const [x, y] = path(tail + ((head - tail) * k) / 26);
            if (k) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
          }
          ctx.lineWidth = w;
          ctx.lineCap = ctx.lineJoin = 'round';
          ctx.strokeStyle = style;
          ctx.stroke();
        }
      }
      if (u < 1) {
        const [x, y] = path(head);
        const [px, py] = path(Math.max(0, head - 0.015));
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.atan2(y - py, x - px));
        const s = Math.max(0.8, Math.min(1.5, unit / 3.2));
        ctx.scale(s, s);
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = INK;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.moveTo(2, -3);
        ctx.lineTo(-10, -7);
        ctx.quadraticCurveTo(-8, 0, -10, 7);
        ctx.lineTo(2, 3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(3, 0, 3.6, 0, 7);
        ctx.fillStyle = '#d4f33f';
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else {
        const ring = Math.min(1, (u - 1) / 0.25);
        ctx.beginPath();
        ctx.arc(cities[to][1] * unit, cities[to][2] * unit, pin * (1.2 + ring * 2.6), 0, 7);
        ctx.strokeStyle = `rgba(23,20,15,${1 - ring})`;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
      if (seen) frame = requestAnimationFrame(draw);
    };

    const run = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    };
    redraw.current = () => {
      dots();
      run();
    };
    const size = new ResizeObserver(() => el.clientWidth !== width && redraw.current());
    size.observe(el);
    const view = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      if (seen) run();
    });
    view.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      view.disconnect();
    };
  }, [world]);

  /** 离指针最近的点属于哪个国家 */
  function find(e: React.PointerEvent | React.MouseEvent) {
    if (!world) return null;
    const box = e.currentTarget.getBoundingClientRect();
    const unit = box.width / world.columns;
    const x = (e.clientX - box.left) / unit;
    const y = (e.clientY - box.top) / unit;
    let best = -1;
    let near = (18 / unit) ** 2;
    for (let i = 0; i < world.cells.length; i += 4) {
      const d = (world.cells[i] + 0.5 - x) ** 2 + (world.cells[i + 1] + 0.5 - y) ** 2;
      if (d < near) {
        near = d;
        best = world.cells[i + 3];
      }
    }
    const city = world.cities.findIndex((c) => Math.hypot(c[1] - x, c[2] - y) * unit < 11);
    return best < 0 ? null : { country: best, city, x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
  }
  function point(found: ReturnType<typeof find>) {
    setOver(found);
    if ((found?.country ?? -1) === hot.current) return;
    hot.current = found?.country ?? -1;
    redraw.current();
  }

  const country = over && world ? world.countries[over.country] : null;
  // 指着的国家或城市；没指着就是球刚落下的城市
  const city = world?.cities[over ? over.city : landed];
  const label = !world ? null
    : city ? { name: t(city[0]), count: city[3], x: city[1] / world.columns, y: city[2] / world.rows, lift: 12 }
    : country && over ? { name: countryName(country[0]), count: country[2], x: over.x, y: over.y, lift: 14 }
    : null;
  return (
    // 手机上地图比屏幕宽，左右滑着看；一开始停在自己这边（按时区估）
    <div ref={rail} className="-mt-10 overflow-x-auto overscroll-x-contain pt-10 [scrollbar-width:none]">
      <div className="relative min-w-[44rem]">
      <canvas
        ref={canvas}
        role="img"
        aria-label={t('World map of badminton courts')}
        style={{ aspectRatio: `${world?.columns ?? 288} / ${world?.rows ?? 110}` }}
        className={`block w-full ${country ? 'cursor-pointer' : ''}`}
        onPointerMove={(e) => e.pointerType === 'mouse' && point(find(e))}
        onPointerLeave={() => point(null)}
        onClick={(e) => {
          const found = find(e);
          if (found && world) navigate(inLanguage(world.cities[found.city]?.[4] ?? world.countries[found.country][1]));
        }}
      />
      {label && (
        <p
          key={label.name}
          className="sticker pointer-events-none absolute z-10 rounded-xl! px-3 py-1.5 text-footnote font-bold whitespace-nowrap"
          style={{ left: `${label.x * 100}%`, top: `${label.y * 100}%`, transform: `translate(${label.x > 0.7 ? '-100%' : label.x < 0.3 ? '0' : '-50%'}, calc(-100% - ${label.lift}px))` }}
        >
          {label.name} · {t('{n} place to play|{n} places to play', { n: label.count })}
        </p>
      )}
      </div>
    </div>
  );
}
