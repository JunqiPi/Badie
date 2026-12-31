// 潮玩人物的画法：平涂。一块底色、一块齐边的影子、一圈黑描边，没有渐变和高光。模型是 scripts/game/pop.py 做的，衣服和鞋是一整块，
// 每个点记着用调色板第几格，一个人画下来只有皮肤、头、衣服、头发几次。

import * as THREE from 'three';
import { legsOf, tight } from '../features.ts';
import type { Look } from '../rivals.ts';
import { inked, PATTERN, SUN, type Toon } from './toon.ts';

export const PLUM = '#2a1238';
/** 外圈的描边 */
export const BLACK = '#0d0612';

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
uniform vec3 color;
uniform vec3 shade;
uniform vec3 sun;
#ifdef LOCKS
uniform vec4 rim;
#endif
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
// 一条干净的边：不管远近都只有一个像素多宽，soft 是最宽能多宽
float side(float x, float soft) { return smoothstep(-0.5, 0.5, x / max(fwidth(x) * 1.4, soft)); }
void main() {
  vec3 n = normalize(vN);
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
  float light = dot(n, sun) * 0.5 + 0.5;
  float lit = side(light - 0.42, 0.006);
  #ifndef LOCKS
  // 挨得很紧的缝里也算影子（领口、腋下、裤裆），同一个颜色，边一样齐
  lit *= side(vPaint.y - 0.16, 0.02);
  #endif
  // 影子：同一个颜色更浓更深一档
  vec3 c = mix(pow(max(base, 0.0), vec3(1.3)) * shade, base, lit);
  #ifdef LOCKS
  // 黑头发贴着墨线里边一道品红，不然一整团黑，看不出是几块；发缝那条带子的遮蔽写的是 0，就是一笔墨线
  vec3 s = normalize(vSee);
  c = mix(c, rim.rgb, side(0.42 - dot(s, normalize(vView)), 0.01) * side(s.y - 0.12, 0.02) * rim.a);
  c = mix(c, vec3(0.004, 0.002, 0.006), vPaint.y < 0.03 ? 1.0 : 0.0);
  #endif
  #ifdef FACE
  // 五官自己不分明暗，在暗处也看得清
  if (vPaint.z > 0.5) {
    vec4 f = texture2D(face, vFace);
    c = c * (1.0 - f.a) + f.rgb * mix(shade * 0.5 + 0.5, vec3(1.0), lit);
  }
  #endif
  #ifdef OVER
  // 睫毛盖在头发上面：只取图里最深的那部分
  if (vFront > 0.03) {
    vec4 f = texture2D(face, vFace);
    c = mix(c, f.rgb / max(f.a, 0.01), smoothstep(0.6, 0.95, f.a) * smoothstep(0.05, 0.02, dot(f.rgb, vec3(0.3, 0.6, 0.1)) / max(f.a, 0.01)));
  }
  #endif
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

const SHADE = { skin: '#f5dce2', cloth: '#ccbcd4', hair: '#ccbcd4' };
const LIFT = new THREE.Color('#6b5596');
const GLOW = new THREE.Color('#e436d8');

/** 头发的颜色。太黑就和墨线糊成一团：往紫里提一点，里边再加一道品红 */
export function dyeHair(m: Toon, color: string) {
  const c = m.uniforms.color.value.set(color) as THREE.Color;
  c.lerp(LIFT, 0.1 * THREE.MathUtils.clamp((0.06 - (0.3 * c.r + 0.59 * c.g + 0.11 * c.b)) / 0.038, 0, 1));
  m.uniforms.rim.value.set(GLOW.r, GLOW.g, GLOW.b, Math.max(c.r, c.g, c.b) < 0.2 ? 1 : 0);
}

export function pop(color: string, kind: keyof typeof SHADE, { face, over = false, wear = 0, locks = false, plate }: { face?: { map: THREE.Texture; eye: number; span: number }; over?: boolean; wear?: number; locks?: boolean; plate?: THREE.Texture } = {}): Toon {
  const m = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    fog: true,
    defines: { ...(wear ? { WEAR: wear } : {}), ...(face ? { [over ? 'OVER' : 'FACE']: '' } : {}), ...(locks ? { LOCKS: '' } : {}) },
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { color: { value: new THREE.Color(color) }, shade: { value: new THREE.Color(SHADE[kind]) } }]),
  });
  m.uniforms.sun = { value: SUN };
  if (locks) m.uniforms.rim = { value: new THREE.Vector4() };
  if (wear) Object.assign(m.uniforms, { colours: { value: Array.from({ length: wear }, () => new THREE.Color('#fff')) }, plate: { value: plate }, plateColor: { value: new THREE.Color('#fff') }, dye: { value: new THREE.Color('#fff') }, print: { value: 0 } });
  if (face) Object.assign(m.uniforms, { face: { value: face.map }, eye: { value: new THREE.Vector2(face.eye, face.span) }, skull: { value: new THREE.Vector3(1, 0, 0) } });
  return m as unknown as Toon;
}

/** 裙子上的每个点最后都查一次：在腿里就推到腿外面。骨头带着走的布，褶子凹进去的地方免不了插进腿里。legs 见 skirt.ts */
export function outside(m: THREE.ShaderMaterial, legs: THREE.Vector4[]) {
  m.uniforms.legAt = { value: legs };
  m.vertexShader = (m.vertexShader.includes('attribute vec4 paint') && !m.vertexShader.includes('#ifdef SWAY\nattribute vec4 paint') ? '' : 'attribute vec4 paint;\n') + 'uniform vec4 legAt[12];\n' + m.vertexShader.replace('#include <skinning_vertex>', `#include <skinning_vertex>
  if (paint.x > 0.3) for (int k = 0; k < 6; k++) {
    vec4 a = legAt[k * 2], b = legAt[k * 2 + 1];
    vec3 l = b.xyz - a.xyz;
    float u = clamp(dot(transformed - a.xyz, l) / max(dot(l, l), 1e-6), 0.0, 1.0);
    vec3 d = transformed - a.xyz - l * u;
    float deep = max(length(d), 1e-5);
    transformed += d / deep * max(0.0, mix(a.w, b.w, u) + (paint.x > 0.8 ? 0.0050 : 0.0015) - deep);
  }`);
}

/** 沿着视线往后退多少米：贴着身子的线就被身子挡住，只剩真正的边。退到地板底下就看不见了，贴着地的那一截不退 */
const behind = /* glsl */ `
  vec4 there = modelMatrix * vec4(transformed, 1.0);
  vec3 way = normalize(there.xyz - cameraPosition);
  float far = way.y < -0.01 ? clamp((there.y - 0.012) / -way.y, 0.0, BACK) : BACK;
  vec4 deep = projectionMatrix * viewMatrix * vec4(there.xyz + way * far, 1.0);
  gl_Position.z = deep.z / deep.w * gl_Position.w;
}`;
/** 黑线分两层：外面一圈粗的（退得多，只剩整个人的轮廓），里面细的（只在两块隔开的地方看得见） */
export const RIM = 0.25;
export const INNER: Record<string, number> = { hair: 0.012, head: 0.006 };
export const plum = (width = 7.2, back = 0) => {
  const m = inked(width);
  if (back) m.vertexShader = m.vertexShader.replace(/\}\s*$/, behind.replace(/BACK/g, back.toFixed(3)));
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
    shirt: look.shirt, collar: look.trim, shorts: look.shorts, stripe: look.stripe ?? accent, pad: look.pad ?? (look.trim || dark), sock: '#fee3d0', hose: look.hose ?? (!look.legs && look.bottom === 'skirt' && look.trim ? look.trim : tight(legsOf(look)) ? dark : '#fee3d0'),
    upper: look.shoes, tongue: '#fee7d6', sole: '#fee3d0', tread: look.gum ?? accent, patch: '#fde134', ink: '#54244f', heel: accent,
  };
}

/** 定下画风的两个人：新玩家还没捏自己的时候是左边这位 */
export const GIRL: Look = {
  skin: '#fbd2c0', hair: '#fb4a90', streak: 'tip:#fee0c4', cut: 'short', front: 'doll', back: 'horns', eye: '#eb3f6c', top: 'tee', bottom: 'bubble', lash: true,
  shirt: '#782973', trim: '#5c225c', shorts: '#fee7d3', shoes: '#fc4f90', accent: '#fc4f90', height: 1.775, face: { eyes: 'plain', brows: 'none', mouth: 'plain', extra: 'none' },
};
const BOY: Look = {
  skin: '#fdb68c', hair: '#d6e6dc', cut: 'short', front: 'curls', back: 'curls', eye: '#2fa89a', top: 'zip', bottom: 'pants',
  shirt: '#a6deb0', trim: '#5c225c', shorts: '#5c225c', shoes: '#fee7d6', accent: '#a0dca8', height: 1.8,
};
export const CAST = { girl: GIRL, boy: BOY };
