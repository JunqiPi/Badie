// 潮玩人物的画法：两档明暗、边缘一圈品红的光、深紫的描边。模型是 scripts/game/pop.py 做的，衣服和鞋是一整块，
// 每个点记着用调色板第几格，一个人画下来只有皮肤、头、衣服、头发几次。

import * as THREE from 'three';
import type { Look } from '../rivals.ts';
import { inked, SUN, type Toon } from './toon.ts';

export const PLUM = '#2a1238';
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
#endif
#if defined(FACE) || defined(OVER)
uniform vec2 eye;
varying vec2 vFace;
#endif
#ifdef OVER
varying float vFront;
#endif
void main() {
  vPaint = paint;
  #ifdef WEAR
  vBase = colours[int(paint.w * 255.0 + 0.5)];
  #endif
  #if defined(FACE) || defined(OVER)
  vFace = 0.5 + vec2(position.x, position.y - eye.x) / eye.y;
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

export function pop(color: string, kind: keyof typeof SHADE, { face, over = false, wear = 0, gloss = 0 }: { face?: { map: THREE.Texture; eye: number; span: number }; over?: boolean; wear?: number; gloss?: number } = {}): Toon {
  const m = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    fog: true,
    defines: { ...(wear ? { WEAR: wear } : {}), ...(face ? { [over ? 'OVER' : 'FACE']: '' } : {}), ...(kind === 'skin' ? { BLUSH: '' } : {}) },
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { color: { value: new THREE.Color(color) }, shade: { value: new THREE.Color(SHADE[kind]) }, gloss: { value: gloss } }]),
  });
  Object.assign(m.uniforms, { sun: { value: SUN }, rimLeft: { value: RIM[0] }, rimRight: { value: RIM[1] } });
  if (wear) m.uniforms.colours = { value: Array.from({ length: wear }, () => new THREE.Color('#fff')) };
  if (face) Object.assign(m.uniforms, { face: { value: face.map }, eye: { value: new THREE.Vector2(face.eye, face.span) } });
  return m as unknown as Toon;
}

export const plum = (width = 4.0) => {
  const m = inked(width);
  m.uniforms.color.value.set(PLUM);
  return m;
};

/** 衣服鞋子每一格用什么颜色 */
export function palette(look: Look): Record<string, string> {
  const dark = '#5c225c';
  const accent = look.accent ?? look.dye ?? '#fc4f90';
  return {
    shirt: look.shirt, collar: look.trim, shorts: look.shorts, stripe: accent, pad: look.trim || dark, sock: '#fee3d0',
    upper: look.shoes, tongue: '#fee7d6', sole: '#fee3d0', tread: look.gum ?? accent, patch: '#fde134', ink: '#6b2f5e',
  };
}

/** 现在只有一个人：自己是粉的，对面先用同一个人换个颜色站着 */
const GIRL: Look = {
  skin: '#fdc0a5', hair: '#fd5f91', streak: 'tip:#fed9b8', cut: 'short', front: 'doll', back: 'horns', eye: '#eb3f6c',
  shirt: '#782973', trim: '#5c225c', shorts: '#fee7d3', shoes: '#fc4f90', accent: '#fc4f90', height: 1.775,
};
const MINT: Look = { ...GIRL, skin: '#e9a37c', hair: '#7fe3cf', streak: 'tip:#fff3d6', eye: '#2fa89a', shirt: '#fff0dc', trim: '#3b2a78', shorts: '#4a3596', shoes: '#35c9b4', accent: '#35c9b4' };
export const cast = (foe: boolean): Look => (foe ? MINT : GIRL);
