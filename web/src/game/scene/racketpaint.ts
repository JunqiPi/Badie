// 球拍的漆：点上写着是第几号颜色，换拍子换颜色表、花纹、漆面。对应手机版的 Racket.shader，改花纹要两边一起改。
// 花纹全是在这里算的：h 从三通到拍头顶 0–1，v 从拍框里沿到外沿 0–1，q 是 h 换成“几个拍框那么宽”，铺出来的格子不会拉长。
// 明暗、亮边、高光和 toon.ts 的平涂一模一样，拍子和人站在一起才是一个画风。颜色都是线性的

import * as THREE from 'three';
import type { Racket, RacketPrint, RacketSkin } from '../kit.ts';
import { LONG } from './frames.ts';
import { SUN } from './toon.ts';

const PRINTS: (RacketPrint | '')[] = ['', 'spear', 'halves', 'slash', 'candy', 'brick', 'scales', 'crack', 'flame', 'petals', 'brush', 'facets', 'nebula', 'tabby', 'bamboo', 'tiles', 'stripes'];
const SKINS: (RacketSkin | '')[] = ['', 'matte', 'metal', 'pearl'];
/** 名字写进着色器里：#define PRINT_SPEAR 1 */
const names = (head: string, list: string[]) => list.map((x, i) => `#define ${head}_${(x || 'plain').toUpperCase()} ${i}`).join('\n');

const vertex = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
#include <fog_pars_vertex>
attribute vec2 slot;
attribute vec4 place;
varying vec3 vN;
varying vec3 vView;
varying vec2 vAt;
// 哪一段、尖上的颜色、第几号颜色
flat varying vec3 vPart;
void main() {
  vAt = place.xy;
  vPart = vec3(place.zw, slot.x);
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <project_vertex>
  #include <worldpos_vertex>
  #include <shadowmap_vertex>
  #include <fog_vertex>
  vN = inverseTransformDirection(transformedNormal, viewMatrix);
  vView = -mvPosition.xyz;
}`;

const fragment = /* glsl */ `
#include <common>
#include <packing>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${names('PRINT', PRINTS)}
${names('SKIN', SKINS)}
// 拍框、第二色、深色、亮银、手胶、第三色、发亮的；第四个数是高光多亮
uniform vec4 palette[7];
uniform vec3 shade;
uniform vec3 sun;
uniform int kind;
uniform int finish;
// 0 不动，1 会亮，2 还扫一道光
uniform float live;
// 中杆上印不印花纹
uniform bool shaft;
// 半圈有多少个拍框宽
uniform float girth;
uniform float time;
varying vec3 vN;
varying vec3 vView;
varying vec2 vAt;
flat varying vec3 vPart;

float on(float d) { return saturate(d / max(fwidth(d), 1e-5) + 0.5); }
float wave(float x) { return abs(fract(x) - 0.5) * 4.0 - 1.0; }
// 从 a 到 b 的一段
float span(float x, float a, float b) { return on(min(x - a, b - x)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}

void draw(float h, float side, float v, inout vec3 c, inout float lamp) {
  vec3 A = palette[0].rgb, B = palette[1].rgb, C = palette[5].rgb, G = palette[6].rgb;
  float q = h * girth, t = time;
  if (kind == PRINT_PLAIN) c = mix(A, B, max(span(h, 0.18, 0.38), on(h - 0.845)));
  else if (kind == PRINT_SPEAR) { // 长枪：从下往上越来越细，顶上迎着来一道
    float x = h + (v - 0.5) * 0.03;
    c = mix(c, B, on(min(0.62 * (1.0 - saturate((x - 0.13) / 0.5)) - abs(v - 0.62), x - 0.13)));
    c = mix(c, C, on(min(0.5 * saturate((x - 0.62) / 0.3) - abs(v - 0.4), 1.2 - x)));
  } else if (kind == PRINT_HALVES) { // 左右两色，接缝斜着切
    float x = (h > 0.5 ? side * (1.0 - h) : side * h) + (v - 0.5) * 0.05;
    c = mix(A, mix(C, B, on(side)), on(abs(x) - 0.05));
    float y = h + side * (v - 0.5) * 0.05;
    c = mix(c, A, max(span(y, 0.44, 0.47), span(y, 0.5, 0.512)));
  } else if (kind == PRINT_SLASH) { // 越来越短的斜杠
    float x = h + (v - 0.5) * 0.05;
    c = mix(c, B, max(max(span(x, 0.14, 0.3), span(x, 0.34, 0.43)), max(span(x, 0.465, 0.515), span(x, 0.545, 0.57))));
    c = mix(c, C, max(on(x - 0.93), span(x, 0.87, 0.9)));
  } else if (kind == PRINT_CANDY) { // 糖果的斜条
    float x = q * 0.42 + v * 0.55;
    c = mix(c, B, on(abs(fract(x) - 0.5) - 0.27));
  } else if (kind == PRINT_BRICK) { // 砖
    float row = floor(v * 2.0);
    float x = q * 0.55 + row * 0.5;
    vec2 f = vec2(fract(x), fract(v * 2.0));
    c = mix(mix(A, C, step(0.55, hash(vec2(floor(x), row + side)))), B, 1.0 - on(min(min(f.x, 1.0 - f.x) * 1.8, min(f.y, 1.0 - f.y)) - 0.09));
  } else if (kind == PRINT_SCALES) { // 鳞：一片压一片，越往上越亮
    vec2 p = vec2(q * 1.15, v * 2.0);
    float row = floor(p.y);
    p.x += row * 0.5;
    vec2 f = vec2(fract(p.x), fract(p.y) - 0.5);
    float d = length(vec2(f.x * 1.05 - 0.12, f.y * 1.35));
    vec3 deep = mix(A, C, smoothstep(0.35, 1.05, h + hash(vec2(floor(p.x), row)) * 0.25));
    c = mix(deep, B, on(d - 0.68));
    float run = (1.0 - smoothstep(0.0, 0.16, abs(fract(h - t * 0.35) - 0.5))) * step(1.5, live);
    c = mix(c, G, run * on(0.6 - d) * 0.55);
    lamp += run * on(d - 0.6) * 0.6;
  } else if (kind == PRINT_CRACK) { // 裂纹、电光：一条折线跑到顶
    float y = wave(q * 0.17) * 0.2 + wave(q * 0.43 + 0.3) * 0.12;
    float d = abs(v - 0.52 - y);
    float run = 0.45 + 0.55 * (1.0 - smoothstep(0.0, 0.28, abs(fract(h * 1.4 - t * 0.7) - 0.5)));
    c = mix(c, C, live > 1.5 ? on(0.27 - d) : max(span(h, 0.25, 0.41), span(h, 0.65, 0.77)));
    c = mix(c, B, on(0.17 - d));
    float e = on(0.085 - d);
    c = mix(c, G, e);
    lamp += e * run;
  } else if (kind == PRINT_FLAME) { // 火：往上窜
    float n = noise(vec2(q * 0.55 - t * 1.7, v * 2.2 + side * 3.0)) * 0.75 + noise(vec2(q * 1.3 - t * 2.6, v * 3.0 + side)) * 0.35;
    float x = n + (1.0 - h) * 0.95 - 0.98 - abs(v - 0.45) * 0.35;
    c = mix(c, B, on(x));
    float hot = on(x - 0.2);
    c = mix(c, C, hot);
    lamp += hot * 0.35;
  } else if (kind == PRINT_PETALS) { // 花瓣
    vec2 p = vec2(q * 0.62 + side, v * 1.25);
    vec2 id = floor(p), f = fract(p) - 0.5;
    float a = hash(id) * 6.28 + t * 0.12;
    f = mat2(cos(a), sin(a), -sin(a), cos(a)) * (f + (hash(id + 7.0) - 0.5) * 0.2);
    float d = 0.3 - length(vec2(f.x, f.y * 1.75 + abs(f.x) * 0.5));
    c = mix(c, mix(B, C, step(0.55, hash(id + 3.0))), on(d));
  } else if (kind == PRINT_BRUSH) { // 飞白：一笔从底下刷上去
    float n = noise(vec2(q * 0.35 + side * 5.0, v * 9.0)) * 0.7 + noise(vec2(q * 1.4, v * 16.0)) * 0.3;
    c = mix(c, B, on(n - h * 1.25 + 0.12));
    c = mix(c, C, max(span(v + h * 0.1, 0.8, 0.9) * on(h - 0.42), on(h - 0.93)));
  } else if (kind == PRINT_FACETS) { // 冰的切面
    vec2 p = vec2(q * 0.55, v * 1.3 + 0.2);
    p.x += p.y * 0.35;
    vec2 id = floor(p), f = fract(p);
    float k = hash(id + step(1.0, f.x + f.y) * 17.0 + side);
    c = k < 0.4 ? A : k < 0.68 ? mix(A, C, 0.75) : k < 0.88 ? mix(A, B, 0.45) : B;
    float spark = pow(saturate(sin(t * 1.6 + k * 40.0)), 12.0) * step(0.55, k);
    c = mix(c, G, spark);
    lamp += spark * 0.5;
  } else if (kind == PRINT_NEBULA) { // 星云
    float n = noise(vec2(q * 0.3 - t * 0.35, v * 1.4 + t * 0.12 + side * 4.0)) * 0.7 + noise(vec2(q * 0.9 + t * 0.2, v * 3.0)) * 0.35;
    c = mix(A, B, smoothstep(0.38, 0.62, n));
    c = mix(c, C, smoothstep(0.66, 0.84, n));
    lamp += smoothstep(0.5, 0.9, n) * 0.25;
    vec2 p = vec2(q * 1.1 + side, v * 2.4);
    vec2 id = floor(p);
    vec2 f = fract(p) - 0.5 + (hash(id) - 0.5) * 0.4;
    float star = on(0.17 * step(0.62, hash(id + 5.0)) * (0.65 + 0.35 * sin(t * 3.0 + hash(id) * 40.0)) - (abs(f.x) + abs(f.y)) * 0.8 - 0.001);
    c = mix(c, G, star);
    lamp += star;
  } else if (kind == PRINT_TABBY) { // 虎斑：一边一道，尖朝里
    float x = q * 0.55 + (v - 0.5) * 0.25;
    float w = fract(x * 0.5) * 2.0 >= 1.0 ? v : 1.0 - v;
    c = mix(c, B, on(0.3 * (1.0 - w * 0.95) - abs(fract(x) - 0.5)));
    c = mix(c, C, on(h - 0.9));
  } else if (kind == PRINT_BAMBOO) { // 竹节
    float x = abs(fract(h * 5.0 + 0.5) - 0.5);
    c = mix(mix(A, C, 0.35 * step(0.5, v)), A, on(0.4 - x));
    c = mix(c, C, on(0.085 - x));
    c = mix(c, B, on(0.04 - x));
  } else if (kind == PRINT_TILES) { // 镜面小方块，一闪一闪
    vec2 p = vec2(q * 1.5, v * 3.0);
    vec2 id = floor(p), f = fract(p);
    float k = hash(id + side * 9.0);
    float blink = sin(t * 2.2 + k * 60.0);
    c = k < 0.45 ? A : k < 0.64 ? mix(A, B, 0.8) : k < 0.83 ? mix(A, C, 0.8) : mix(A, G, 0.7);
    c *= 0.72 + 0.38 * hash(id + 11.0);
    float hot = step(0.93, blink) * live;
    c = mix(c, vec3(1.0), hot);
    lamp += hot * 0.6;
    c = mix(c, vec3(0.012, 0.009, 0.02), 1.0 - on(min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) - 0.07));
  } else if (kind == PRINT_STRIPES) { // 顺着拍框的三道条纹
    float x = v + 0.03 * sin(h * 9.0);
    float stop = on(0.86 - h - v * 0.05);
    c = mix(c, B, span(x, 0.2, 0.42) * stop);
    c = mix(c, C, span(x, 0.52, 0.74) * stop);
  }
}

void main() {
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 v = normalize((vec4(vView, 0.0) * viewMatrix).xyz);
  int part = int(vPart.x + 0.5);
  vec4 own = palette[int(vPart.z + 0.5)];
  vec3 base = own.rgb;
  float gloss = own.a, lamp = 0.0, h = 0.0;
  float nv = saturate(dot(n, v)), nw = fwidth(nv) + 0.01;
  bool painted = part == 1 || (part == 2 && shaft);
  if (part == 1) {
    h = 1.0 - abs(2.0 * vAt.x - 1.0);
    base = palette[0].rgb;
    draw(h, vAt.x < 0.5 ? 1.0 : -1.0, vAt.y, base, lamp);
  } else if (part == 2) {
    h = 1.0 - vAt.x;
    if (shaft) { // 花纹顺着三通流下来，近锥帽那头收成深色
      base = palette[0].rgb;
      draw(h * 0.62, vAt.y > 0.5 ? 1.0 : -1.0, vAt.y, base, lamp);
      float x = vAt.x + (vAt.y - 0.5) * 0.02;
      float dark = on(x - 0.72);
      base = mix(base, palette[2].rgb, dark);
      base = mix(base, palette[1].rgb, max(span(x, 0.72, 0.75), span(x, 0.79, 0.805)));
      lamp *= 1.0 - dark;
    } else {
      base = mix(base, palette[0].rgb, span(vAt.x, 0.3, 0.46));
      base = mix(base, palette[3].rgb, max(span(vAt.x, 0.27, 0.292), span(vAt.x, 0.468, 0.49)));
    }
  } else if (part == 3) { // 装饰：尖上换一个颜色，斜着切
    int tip = int(vPart.y + 0.5);
    float k = on(vAt.x - 0.6 + (vAt.y - 0.5) * 0.16);
    base = mix(base, palette[tip].rgb, k);
    if (tip == 6) lamp += k * (0.35 + 0.3 * sin(time * 3.0));
    painted = true;
    h = vAt.x;
  } else if (part == 4) base *= mix(0.62, 1.0, on(abs(fract(vAt.x * 42.97 + vAt.y + 0.25) - 0.5) - 0.07));
  if (vPart.z > 5.5) lamp += 0.55;

  // 近锥帽那截深色的不上金属、珠光
  int coat = part == 2 && vAt.x > 0.71 ? SKIN_PLAIN : painted || vPart.z < 1.5 ? finish : SKIN_PLAIN;
  if (coat == SKIN_MATTE) gloss = 0.0;
  else if (coat == SKIN_METAL) { // 金属：几道硬的明暗带
    base *= mix(mix(1.05, 0.5, smoothstep(0.3 - nw, 0.3 + nw, nv)), mix(0.92, 1.5, smoothstep(0.9 - nw, 0.9 + nw, nv)), smoothstep(0.55 - nw, 0.55 + nw, nv));
  } else if (coat == SKIN_PEARL) { // 珠光：转一点就换颜色
    vec3 sheen = 0.5 + 0.5 * cos(6.2832 * (nv * 0.8 + h * 0.9 + vec3(0.0, 0.33, 0.67)));
    base = mix(base, base * 0.55 + sheen * 0.55, 0.42);
  }
  if (painted && live > 1.5) { // 一道光从三通扫到顶
    float far = abs(h + (vAt.y - 0.5) * 0.06 + 0.35 - fract(time * 0.36) * 2.2);
    base = mix(base, vec3(1.0), 0.75 * on(0.045 - far) + 0.35 * on(0.012 - abs(far - 0.07)));
  }

  // 从这里往下和 toon.ts 一样，只多了自己发亮的 lamp
  float d = dot(n, sun) * 0.5 + 0.5;
  float w = fwidth(d) + 0.004;
  float lit = smoothstep(0.52 - w, 0.52 + w, d);
  lit *= smoothstep(0.35, 0.65, getShadowMask());
  vec3 c = mix(base * shade, base, max(lit, saturate(lamp)));
  float rim = 1.0 - max(0.0, dot(n, v));
  float rw = fwidth(rim) + 0.01;
  c += base * 0.35 * smoothstep(0.72 - rw, 0.72 + rw, rim) * step(0.0, n.y + 0.15) * lit;
  c += gloss * smoothstep(0.955, 0.965, max(0.0, dot(n, normalize(v + sun)))) * lit;
  c += base * lamp * 0.8;
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** 一支球拍的漆。换拍子只换数，不用重新编译 */
export function racketPaint() {
  const palette = Array.from({ length: 7 }, () => new THREE.Vector4());
  const kind = { value: 0 };
  const finish = { value: 0 };
  const live = { value: 0 };
  const shaft = { value: false };
  const time = { value: 0 };
  const material = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    lights: true,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog]),
  });
  // merge 会复制一份，太阳要和别的平涂共用同一个，所以在外面挂
  Object.assign(material.uniforms, { palette: { value: palette }, shade: { value: new THREE.Color('#9a8fb8') }, sun: { value: SUN }, girth: { value: LONG }, kind, finish, live, shaft, time });
  const tint = new THREE.Color();
  const put = (i: number, hex: string, shine: number) => {
    // 纯黑提亮一点，墨线才看得见
    tint.set(hex === '#17140f' ? '#2b2733' : hex);
    palette[i].set(tint.r, tint.g, tint.b, shine);
  };
  return {
    material,
    paint(c: Pick<Racket, 'frame' | 'accent' | 'grip'>, design: Racket) {
      const third = design.third ?? '#ffffff';
      put(0, c.frame, 0.5);
      put(1, c.accent, 0.5);
      put(2, '#2b2733', 0.5);
      put(3, '#e9e4f0', 0.6);
      put(4, c.grip, 0);
      put(5, third, 0.5);
      put(6, design.glow ?? third, 0.3);
      kind.value = PRINTS.indexOf(design.print ?? '');
      finish.value = SKINS.indexOf(design.skin ?? '');
      live.value = Math.max(0, design.grade - 1);
      shaft.value = design.grade > 0;
    },
    /** 史诗以上才会动 */
    tick(seconds: number) {
      if (live.value > 0) time.value = seconds;
    },
  };
}
