// 潮玩人物的画法：两档明暗、边缘一圈品红的光、深紫的描边。模型是 scripts/game/pop.py 做的，衣服和鞋是一整块，
// 每个点记着用调色板第几格，一个人画下来只有皮肤、头、衣服、头发几次。

import * as THREE from 'three';
import type { Look } from '../rivals.ts';
import { inked, PATTERN, SUN, type Toon } from './toon.ts';

export const PLUM = '#2a1238';
/** 外圈的描边 */
export const BLACK = '#0d0612';
/** 边缘的光：左边品红、右边紫，换场馆时改这两个 */
export const RIM = [new THREE.Color('#ff4fd8'), new THREE.Color('#9a5bff')];

const vertex = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>
attribute vec4 paint;
varying vec4 vPaint;
varying vec3 vN;
varying vec3 vSee;
varying vec3 vView;
#ifdef WEAR
uniform vec3 colours[WEAR];
varying vec3 vBase;
attribute vec3 still;
varying vec3 vRest;
varying float vKind;
#endif
#if defined(FACE) || defined(OVER)
uniform vec2 eye;
uniform vec3 skull;
varying vec2 vFace;
#endif
#ifdef OVER
varying float vFront;
#endif
#ifdef WEAR
varying float flip;
#endif
void main() {
  vPaint = paint;
  #ifdef WEAR
  // 左手的人整个左右镜像，字要再翻回来
  flip = determinant(mat3(modelMatrix)) < 0.0 ? -1.0 : 1.0;
  #endif
  #ifdef WEAR
  vBase = colours[int(paint.w * 255.0 + 0.5)];
  vKind = floor(paint.w * 255.0 + 0.5);
  // 花纹和号码照标准体型的坐标画，换算成 toon.ts 那件球衣的尺寸
  vRest = vec3(still.x * 1.35, (still.y - 1.05) * 1.45 + 0.93, still.z);
  #endif
  #if defined(FACE) || defined(OVER)
  vec2 on = (position.xy - skull.yz) / skull.x;
  vFace = 0.5 + vec2(on.x, on.y - eye.x) / eye.y;
  #endif
  #ifdef OVER
  vFront = position.z;
  #endif
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  #include <fog_vertex>
  vSee = transformedNormal;
  vN = inverseTransformDirection(transformedNormal, viewMatrix);
  vView = -mvPosition.xyz;
}`;

const fragment = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
// 边缘的光打不打得到，做模型时算好的；头上这一格另有用处
#ifdef FACE
#define OPEN 0.22
#else
#define OPEN vPaint.z
#endif
uniform vec3 color;
uniform vec3 shade;
uniform vec3 sun;
uniform vec3 rimLeft;
uniform vec3 rimRight;
uniform float gloss;
varying vec4 vPaint;
varying vec3 vN;
varying vec3 vSee;
varying vec3 vView;
#ifdef WEAR
varying vec3 vBase;
varying vec3 vRest;
varying float vKind;
varying float flip;
uniform sampler2D plate;
uniform vec3 plateColor;
uniform vec3 dye;
uniform int print;
${PATTERN}
#endif
#if defined(FACE) || defined(OVER)
uniform sampler2D face;
varying vec2 vFace;
#endif
#ifdef OVER
varying float vFront;
#endif
void main() {
  vec3 n = normalize(vN), s = normalize(vSee), v = normalize(vView);
  #ifdef WEAR
  vec3 base = vBase;
  if (vKind < 0.5) {
    base = mix(base, dye, pattern(vRest));
    vec2 pq = vec2(0.25 - flip * vRest.x / 0.76, (vRest.y - 1.0) / 0.38);
    if (vRest.z < -0.05 && abs(vRest.x) < 0.185 && pq.y > 0.0 && pq.y < 1.0) base = mix(base, plateColor, texture2D(plate, pq).r);
  }
  #else
  vec3 base = color;
  #endif
  #ifdef BLUSH
  base = mix(base, base * vec3(1.0, 0.66, 0.62), vPaint.w * 0.6);
  #endif
  float light = dot(n, sun) * 0.5 + 0.5 + (vPaint.y - 0.6) * 0.28;
  float lit = smoothstep(0.50, 0.56, light);
  // 暗的那一档里再沉一层，交界处柔一点，不是一刀切
  float deep = smoothstep(0.34, 0.16, light);
  vec3 c = mix(base * shade, base, lit);
  c *= mix(vec3(1.0), shade * 0.5 + 0.42, deep);
  // 亮的那一档里也有一点深浅，像喷枪扫过；挨着别的东西的地方再暗一点
  c *= mix(0.90, 1.03, smoothstep(0.46, 0.95, light));
  c *= mix(shade * 0.4 + 0.5, vec3(1.0), smoothstep(0.12, 0.56, vPaint.y));
  #ifdef FACE
  // 五官自己不分明暗，在暗处也看得清
  if (vPaint.z > 0.5) {
    vec4 f = texture2D(face, vFace);
    c = c * (1.0 - f.a) + f.rgb * mix(shade * 0.5 + 0.5, vec3(1.0), lit);
  }
  #endif
  float edge = 1.0 - max(0.0, dot(s, v));
  float side = abs(s.x) + 0.35 * max(0.0, s.y);
  float rim = smoothstep(0.46, 0.80, edge) * smoothstep(0.30, 0.80, side) * OPEN;
  c = mix(c, (s.x < 0.0 ? rimLeft : rimRight) * (0.45 + 0.75 * max(max(base.r, base.g), base.b)), rim * 0.72);
  #ifdef OVER
  // 睫毛盖在头发上面：只取图里最深的那部分
  if (vFront > 0.03) {
    vec4 f = texture2D(face, vFace);
    c = mix(c, f.rgb / max(f.a, 0.01), smoothstep(0.6, 0.95, f.a) * smoothstep(0.05, 0.02, dot(f.rgb, vec3(0.3, 0.6, 0.1)) / max(f.a, 0.01)));
  }
  #endif
  float h = dot(n, normalize(normalize((vec4(vView, 0.0) * viewMatrix).xyz) + sun));
  c += gloss * smoothstep(0.965, 0.985, h) * lit;
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

const SHADE = { skin: '#f7cdc6', cloth: '#cfa3c4', hair: '#b9709c' };

export function pop(color: string, kind: keyof typeof SHADE, { face, over = false, wear = 0, gloss = 0, plate }: { face?: { map: THREE.Texture; eye: number; span: number }; over?: boolean; wear?: number; gloss?: number; plate?: THREE.Texture } = {}): Toon {
  const m = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    fog: true,
    defines: { ...(wear ? { WEAR: wear } : {}), ...(face ? { [over ? 'OVER' : 'FACE']: '' } : {}), ...(kind === 'skin' ? { BLUSH: '' } : {}) },
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { color: { value: new THREE.Color(color) }, shade: { value: new THREE.Color(SHADE[kind]) }, gloss: { value: gloss } }]),
  });
  Object.assign(m.uniforms, { sun: { value: SUN }, rimLeft: { value: RIM[0] }, rimRight: { value: RIM[1] } });
  if (wear) Object.assign(m.uniforms, { colours: { value: Array.from({ length: wear }, () => new THREE.Color('#fff')) }, plate: { value: plate }, plateColor: { value: new THREE.Color('#fff') }, dye: { value: new THREE.Color('#fff') }, print: { value: 0 } });
  if (face) Object.assign(m.uniforms, { face: { value: face.map }, eye: { value: new THREE.Vector2(face.eye, face.span) }, skull: { value: new THREE.Vector3(1, 0, 0) } });
  return m as unknown as Toon;
}

export const plum = (width = 6.4) => {
  const m = inked(width);
  m.uniforms.color.value.set(BLACK);
  // 远了也不细下去：比赛里人只有一百多像素高，黑边要看得见
  m.uniforms.least.value = 0.5;
  return m;
};

/** 衣服鞋子每一格用什么颜色 */
export function palette(look: Look): Record<string, string> {
  const dark = '#5c225c';
  const accent = look.accent ?? look.dye ?? '#fc4f90';
  return {
    shirt: look.shirt, collar: look.trim, shorts: look.shorts, stripe: look.stripe ?? accent, pad: look.pad ?? (look.trim || dark), sock: '#fee3d0', hose: look.hose ?? (look.bottom === 'skirt' ? look.trim || dark : '#fee3d0'),
    upper: look.shoes, tongue: '#fee7d6', sole: '#fee3d0', tread: look.gum ?? accent, patch: '#fde134', ink: '#54244f', heel: accent,
  };
}

/** 定下画风的两个人：新玩家还没捏自己的时候是左边这位 */
export const GIRL: Look = {
  skin: '#fdc0a5', hair: '#fd5f91', streak: 'tip:#fed9b8', cut: 'short', front: 'doll', back: 'horns', eye: '#eb3f6c', top: 'tee', bottom: 'bubble', lash: true,
  shirt: '#782973', trim: '#5c225c', shorts: '#fee7d3', shoes: '#fc4f90', accent: '#fc4f90', height: 1.775,
};
const BOY: Look = {
  skin: '#fdb68c', hair: '#d6e6dc', cut: 'short', front: 'curls', back: 'curls', eye: '#2fa89a', top: 'zip', bottom: 'pants',
  shirt: '#a6deb0', trim: '#5c225c', shorts: '#5c225c', shoes: '#fee7d6', accent: '#a0dca8', height: 1.8,
};
export const CAST = { girl: GIRL, boy: BOY };
