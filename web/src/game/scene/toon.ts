// 画风：两档明暗的平涂 + 墨线描边，和网站的 Court Pop 一个样子。人、球拍、球都用它

import * as THREE from 'three';
import { folds, lines } from './folds.ts';

export const INK = '#17140f';

/** 太阳方向（从地面指向光），平涂的明暗分界按它算 */
/** 光从哪边来。所有平涂材质共用这一个，换灯时改它 */
export const SUN = new THREE.Vector3(2.6, 12, 4.4).normalize();

/** 布和头发慢半拍跟上：离身体越远的地方晃得越多。往身体里去的那一半收掉，不会穿进去。描边用同一段，线才贴得住 */
const swing = /* glsl */ `
// 布的里层法线朝里，搬动时按外层的方向算
#if defined(SWAY) && SWAY < 3
#define LAYER (1.0 - 2.0 * paint.x)
#else
#define LAYER 1.0
#endif
// 体型各不相同，花纹、褶皱、贴图都按标准体型的坐标对位置
#ifdef STILL
attribute vec3 still;
#define REST still
#else
#define REST position
#endif
#ifdef SWAY
// 0 下摆，1 左袖，2 右袖，3 左裤腿，4 右裤腿，5 头发
uniform vec3 sway[6];
uniform vec3 swayFrom;
uniform vec3 swayTo;
#if SWAY == 3
/** 戴了发带是 1：搭在额头上的头发垫高一点，盖在发带外面 */
uniform float band;
#endif
vec3 swung(vec3 r, vec4 paint_, vec3 n) {
  vec3 s;
  #if SWAY == 1 // 上衣和它的滚边
  vec3 a = vec3(swayFrom.x * sign(r.x), swayFrom.yz), ax = vec3(swayTo.x * sign(r.x), swayTo.yz) - a;
  float sleeve = smoothstep(0.165, 0.215, abs(r.x)) * smoothstep(1.02, 1.10, r.y);
  float hem = smoothstep(1.17, 0.88, r.y);
  float cuff = clamp(dot(r - a, ax) / dot(ax, ax) * 1.5, 0.0, 1.0);
  s = mix(sway[0] * hem * hem, (r.x > 0.0 ? sway[1] : sway[2]) * cuff * cuff, sleeve);
  #elif SWAY == 2 // 短裤
  float leg = smoothstep(0.88, 0.62, r.y);
  s = mix(sway[4], sway[3], smoothstep(-0.03, 0.03, r.x)) * leg * leg;
  #else // 头发：第四个数是离发根多远
  s = sway[5] * paint_.w * paint_.w * (r.y < 1.60 ? 2.2 : 1.0);
  // 跟着骨头链走的那部分已经在甩了，不再叠一遍
  s *= dot(skinWeight, vec4(lessThan(skinIndex, vec4(0.5))));
  vec3 up = normalize(r - vec3(0.0, 1.7131, -0.0058));
  float tall = dot(up, vec3(0.0, 0.9806, 0.1961));
  s += up * band * 0.007 * smoothstep(0.12, 0.24, tall) * smoothstep(0.60, 0.46, tall) * smoothstep(0.25, 0.5, paint_.w);
  #endif
  return s - n * min(0.0, dot(s, n)) * 0.92;
}
#endif
`;

const vertex = /* glsl */ `
#include <common>
#include <uv_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <fog_pars_vertex>
varying vec3 vN;
varying vec3 vView;
varying vec2 vFace;
varying vec3 vRest;
#ifdef PLATE
varying float vFlip;
#endif
#ifdef PAINT
attribute vec4 paint;
varying vec4 vPaint;
#endif
#ifdef FACE
uniform float eye;
// 头放大多少、往哪挪：五官先除回去，头再大、脸再宽，眼睛鼻子也不变形
uniform vec3 skull;
#endif
${swing}
void main() {
  vRest = REST;
  #ifdef PLATE
  // 左手的人整个是镜像的，字要再翻回来
  vFlip = determinant(mat3(modelMatrix)) < 0.0 ? -1.0 : 1.0;
  #endif
  #ifdef PAINT
  vPaint = paint;
  #endif
  #ifdef FACE
  vFace = 0.5 + ((position.xy - skull.yz) / skull.x - vec2(0.0, eye)) / 0.26;
  #endif
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #ifdef SWAY
  transformed += swung(REST, paint, normalize(objectNormal) * LAYER);
  #endif
  #include <project_vertex>
  #include <worldpos_vertex>
  #include <shadowmap_vertex>
  #include <fog_vertex>
  vN = inverseTransformDirection(transformedNormal, viewMatrix);
  vView = -mvPosition.xyz;
}`;

/** 球衣上的花纹，两种画法共用。要先有 uniform int print */
export const PATTERN = /* glsl */ `float edge(float d) { float w = fwidth(d) + 1e-4; return smoothstep(-w, w, d); }
float band(float v, float half_) { return edge(half_ - abs(v)); }
float tri(float v) { return abs(fract(v) - 0.5) * 2.0; }
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float pattern(vec3 r) {
  float k = 0.0;
  // 球衣。y：下摆 0.9，胸口 1.3，领口 1.5；x 是左右，袖子在 0.19 以外
  float ax = abs(r.x);
  if (print == 1) { // 网点从下往上越来越小
    vec2 g = mat2(0.707, -0.707, 0.707, 0.707) * vec2(r.x + (r.z > -0.05 ? 0.0 : 0.013), r.y) / 0.026;
    float big = 1.06 * clamp((1.36 - r.y) / 0.40, 0.0, 1.0);
    k = max(edge(big * 0.72 - length(fract(g) - 0.5)), edge(0.965 - r.y));
  } else if (print == 2) k = band((r.x * (r.z > -0.05 ? 1.0 : -1.0)) * 0.78 + (r.y - 1.2) * 0.63, 0.046) * step(ax, 0.215);
  else if (print == 3) { float v = r.y - 1.20 - ax * 0.55; k = max(max(band(v, 0.016), band(v - 0.062, 0.016)), band(v + 0.062, 0.016)); }
  else if (print == 4) k = edge(r.x);
  else if (print == 5) k = edge(0.5 - tri(r.x / 0.082 + 0.25));
  else if (print == 6) { float v = r.y - 1.19 - tri(r.x / 0.125) * 0.055; k = max(band(v, 0.017), band(v + 0.062, 0.009)); }
  else if (print == 7) k = edge(0.5 - tri(r.y / 0.112 + 0.1)) * step(r.y, 1.33);
  else if (print == 8) k = edge(ax - 0.118 - 0.05 * smoothstep(1.0, 1.4, r.y) + 0.03 * smoothstep(1.1, 0.95, r.y));
  else if (print == 9) { float v = r.y / 0.058 + noise(vec2(r.x * 14.0, r.y * 9.0)) * 1.5; k = edge(0.40 - tri(v) - 0.55 * smoothstep(0.13, 0.0, ax + 0.03 * noise(r.xy * 30.0))) ; }
  else if (print == 10) k = edge(noise(r.xy * vec2(9.0, 8.0) + (r.z > -0.05 ? 3.7 : 11.0)) - 0.60);
  else if (print == 11) { vec2 g = r.xy / 0.05 + (r.z > -0.05 ? 0.0 : 7.0); vec2 c = floor(g); vec2 q = fract(g) - 0.5 - (vec2(hash(c), hash(c + 9.0)) - 0.5) * 0.45; float s = hash(c + 3.0); k = edge(0.05 + 0.13 * s * s - (abs(q.x) + abs(q.y)) * 0.62) * step(0.35, s); }
  return k;
}`;

const fragment = /* glsl */ `
#include <common>
#include <packing>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
uniform vec3 color;
uniform vec3 shade;
uniform vec3 sun;
uniform float gloss;
uniform float wrap;
#ifdef FACE
uniform sampler2D face;
uniform vec3 stubble;
uniform float shaved;
#endif
#ifdef PAINT
varying vec4 vPaint;
#endif
#if defined(PAINT) && PAINT == 3
// 挑染的颜色；streaks：0 不染，1 挑几束，2 染发梢
uniform vec3 streak;
uniform float streaks;
float chance(float id, float k) { return fract(sin(id * 255.0 * 12.9898 + k * 78.233) * 43758.5453); }
#endif
#ifdef FOLDS
uniform sampler2D folds;
// 转身（带正负）、左手举多高、右手举多高、抬腿
uniform vec4 pull;
#if FOLDS == 1
uniform vec3 shoulder;
uniform vec3 elbow;
#endif
vec2 foldAt(vec3 r) {
  #if FOLDS == 1
  if (vPaint.w > 0.5) { // 袖子
    vec3 a = vec3(shoulder.x * sign(r.x), shoulder.yz), e = vec3(elbow.x * sign(r.x), elbow.yz);
    vec3 ax = normalize(e - a), q = r - a; float u = dot(q, ax); q -= u * ax;
    vec3 dn = normalize(vec3(-sign(r.x), -0.6, 0.0) - ax * dot(vec3(-sign(r.x), -0.6, 0.0), ax));
    float an = atan(dot(q, cross(ax, dn)) * -sign(r.x), dot(q, dn));
    float up = r.x > 0.0 ? pull.y : pull.z;
    vec3 f = texture2D(folds, vec2(an / 6.28318 + 0.5, 0.8 + 0.2 * clamp(u / 0.20, 0.02, 0.98))).rgb;
    return vec2(max(f.r * 0.95, f.b * up), 0.0);
  }
  float an = atan(r.x, r.z + 0.035) / 6.28318;
  float v = (1.5 - r.y) / 0.65 * 0.5;
  vec3 f = texture2D(folds, vec2(0.5 + an, v)).rgb;
  float g = texture2D(folds, vec2(0.5 + an * sign(pull.x), v)).g;
  float up = an > 0.0 ? pull.y : pull.z;
  return vec2(max(max(f.r * (1.0 - 0.35 * abs(pull.x)), g * abs(pull.x)), f.b * up), 0.0);
  #else
  vec2 uv = vec2((r.z > -0.03 ? 0.0 : 0.5) + (clamp(r.x, -0.215, 0.215) + 0.22) / 0.44 * 0.5, 0.5 + clamp((1.0 - r.y) / 0.4, 0.01, 0.99) * 0.3);
  vec3 f = texture2D(folds, uv).rgb;
  return vec2(max(f.r * 0.95, f.b * pull.w), 0.0);
  #endif
}
#endif
#ifdef LINES
uniform sampler2D lines;
uniform vec3 collar;
float lineAt(vec3 r) {
  vec2 q = vec2(abs(r.x), r.y - collar.y) / 0.24;
  return r.y > 1.36 && abs(r.x) < 0.12 && r.z > collar.z - 0.02 ? texture2D(lines, vec2(0.5 + q.x, 0.5 - q.y)).r : 0.0;
}
#endif
#ifdef PLATE
uniform sampler2D plate;
varying float vFlip;
uniform vec3 plateColor;
#endif
#ifdef DYED
uniform vec3 dye;
uniform int print;
// 花纹都按站姿的坐标画，跟着布走；边缘按屏幕像素抹平，远看不闪
${PATTERN}
#endif
varying vec3 vN;
varying vec3 vView;
varying vec2 vFace;
varying vec3 vRest;
void main() {
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 base = color;
  #ifdef FACE
  if (vRest.z > 0.03) { vec4 f = texture2D(face, vFace); base = base * (1.0 - f.a) + f.rgb; }
  #endif
  #ifdef DYED
  vec3 r = vRest;
  float k = 0.0;
  #if DYED == 1
  k = pattern(r);
  #else
  // 球鞋：先换成顺着脚的坐标，f 从后跟 0 到鞋尖 1，y 离地
  float f = (r.z + 0.171) / 0.312;
  #if DYED == 2
  float side = r.y - 0.034;
  float toe = edge(f - 0.86 + r.y * 1.1);
  float heel = edge(0.15 - f + r.y * 0.35);
  // 侧面一片羽毛：根在前面贴着鞋底，往后越来越宽，中间一道羽轴
  float along = (0.66 - f) / 0.40;
  float mid = side - 0.006 - 0.020 * along;
  float wing = band(mid, 0.0135 * sqrt(clamp(along, 0.0, 1.0))) * edge(along) * edge(1.0 - along - mid * 9.0) * (1.0 - band(mid, 0.0013));
  k = max(max(toe, heel), wing);
  #else
  k = edge(0.011 - r.y);
  #endif
  #endif
  base = mix(base, dye, k);
  #ifdef PLATE
  // 印在衣服上的字：左半张贴图是背后的名字和号码，右半张是胸口的小字
  vec2 pq = r.z < -0.05 ? vec2(0.25 - vFlip * r.x / 0.76, (r.y - 1.02) / 0.38) : vec2(0.75 + vFlip * r.x / 0.76, (r.y - 1.02) / 0.38);
  if (abs(r.x) < 0.185 && pq.y > 0.0 && pq.y < 1.0) base = mix(base, plateColor, texture2D(plate, pq).r);
  #endif
  #endif
  #if defined(PAINT) && PAINT == 3
  // 头发上画的四样：x 横着在这一束的哪儿（中间 0，边上 1），y 遮蔽，z 束的编号，w 离发根多远
  float id = floor(vPaint.z * 255.0 + 0.5) / 255.0;
  float dip = streaks < 1.5 ? step(chance(id, 1.0), 0.24) * step(0.5, streaks) : smoothstep(-0.01, 0.01, vPaint.w - 0.60 - 0.16 * chance(id, 2.0) + 0.13 * abs(vPaint.x - 0.35));
  base = mix(base, streak, dip);
  #endif
  float d = dot(n, sun) * 0.5 + 0.5;
  #ifdef PAINT
  // 画在模型上的四样：x 折痕（布料上是“里层”的记号），y 遮蔽（下巴底下、领口里），z 离缝线多远，w 泛红（膝盖、手肘、指节、耳朵）
  d += (vPaint.y - 0.6) * 0.55;
  #if PAINT == 1
  base = mix(base, base * vec3(1.03, 0.80, 0.76), vPaint.w * 0.55);
  #ifdef FACE
  // 推短的两鬓：两层青茬，边是齐的
  float fz = fwidth(vPaint.z) + 1e-4;
  float fuzz = 0.42 * smoothstep(0.10 - fz, 0.10 + fz, vPaint.z) + 0.34 * smoothstep(0.52 - fz, 0.52 + fz, vPaint.z);
  base = mix(base, stubble, fuzz * shaved);
  #endif
  #endif
  #endif
  float w = fwidth(d) + 0.004;
  float lit = smoothstep(wrap - w, wrap + w, d);
  float s = getShadowMask();
  lit *= smoothstep(0.35, 0.65, s);
  #ifdef PAINT
  // 暗部不是一块死色：靠近明暗交界的一道更艳，最背光的地方再沉一层
  #if PAINT == 1
  float edgeBand = smoothstep(wrap - 0.05 - w, wrap - 0.05 + w, d);
  #else
  float edgeBand = smoothstep(wrap - 0.03 - w, wrap - 0.03 + w, d);
  #endif
  float deep = 1.0 - smoothstep(wrap - 0.27 - w, wrap - 0.27 + w, d);
  #if PAINT == 1
  vec3 dark = base * mix(shade, vec3(0.86, 0.50, 0.44), edgeBand * 0.75);
  #else
  vec3 dark = base * mix(shade, vec3(1.0, 0.92, 0.86) * 0.84, edgeBand * 0.45);
  #endif
  dark *= mix(1.0, PAINT == 3 ? 0.90 : 0.84, deep);
  vec3 c = mix(dark, base, lit);
  // 折痕：一笔有粗细的深色线，不是黑的
  #if PAINT == 1
  float cw = max(fwidth(vPaint.x), 0.02);
  float line = smoothstep(0.5 - cw, 0.5 + cw, vPaint.x);
  c = mix(c, base * shade * 0.62, line * 0.85);
  #endif
  #ifdef LINES
  float k0 = lineAt(vRest), kw = max(fwidth(k0), 0.02);
  c = mix(c, base * shade * 0.80, smoothstep(0.42 - kw, 0.42 + kw, k0) * 0.9);
  #endif
  #ifdef FOLDS
  // 褶：宽的一片是暗面，中间一道是墨线。暗面往下错开一点，看着是鼓起来的
  float f0 = foldAt(vRest).x, f1 = foldAt(vRest + vec3(0.0, 0.0045, 0.0)).x;
  float fw = max(fwidth(f0), 0.02);
  c = mix(c, min(c, dark), smoothstep(0.30 - fw, 0.30 + fw, f1));
  c = mix(c, base * shade * 0.52, smoothstep(0.60 - fw, 0.60 + fw, f0) * 0.92);
  #endif
  #if PAINT == 2
  // 缝线：离得近才看得见，远了淡掉
  float far = fwidth(vRest.y) + fwidth(vRest.x) + 1e-6;
  float seam = abs(vPaint.z - 0.5) * 0.12;
  float sw = fwidth(seam) + 1e-6;
  c = mix(c, c * 0.72, (1.0 - smoothstep(0.0007, 0.0007 + sw, seam)) * (1.0 - smoothstep(0.0012, 0.004, far)));
  #endif
  #else
  vec3 c = mix(base * shade, base, lit);
  #endif
  // 逆光的一道亮边：把人从场地里托出来
  vec3 v = normalize((vec4(vView, 0.0) * viewMatrix).xyz);
  float rim = 1.0 - max(0.0, dot(n, v));
  float rw = fwidth(rim) + 0.01;
  c += base * 0.35 * smoothstep(0.72 - rw, 0.72 + rw, rim) * step(0.0, n.y + 0.15) * lit;
  float h = max(0.0, dot(n, normalize(v + sun)));
  c += gloss * smoothstep(0.955, 0.965, h) * lit;
  #if defined(PAINT) && PAINT == 3
  // 头发：每束深浅略有不同
  c *= 0.95 + 0.09 * step(0.5, chance(id, 3.0));
  // 束里面的发丝：从发根画出去、越来越细的一两笔。远了糊成一片，淡掉
  float ua = fwidth(vPaint.x) + 1e-4;
  float pen = 0.10 * (1.0 - smoothstep(0.15, 0.35 + 0.45 * chance(id, 4.0), vPaint.w)) * step(0.35, chance(id, 5.0));
  float ink = (1.0 - smoothstep(pen - ua, pen + ua, abs(vPaint.x - 0.5))) * step(0.012, pen);
  // 一束压着一束：上面那束的边描一道
  float rimAt = 0.80 + 0.12 * abs(vPaint.w - 0.5) * 2.0;
  ink = max(ink, smoothstep(rimAt - ua, rimAt + ua, vPaint.x) * smoothstep(0.03, 0.10, vPaint.w));
  c = mix(c, c * 0.52, ink * (1.0 - smoothstep(0.20, 0.55, ua)));
  // 一圈高光绕着头顶，每束错开一点、中间高两边低，断成一截一截
  vec3 hd = normalize(vRest - vec3(0.0, 1.70, -0.01));
  float ring = abs(hd.y - 0.70 - 0.08 * chance(id, 6.0) + 0.10 * vPaint.x);
  float rg = fwidth(ring) + 1e-4;
  float shine = (1.0 - smoothstep(0.055 - rg, 0.055 + rg, ring)) * step(0.22, chance(id, 7.0)) * step(0.04, vPaint.w);
  c = mix(c, base * 1.6 + mix(vec3(0.075, 0.07, 0.105), base * vec3(0.45, 0.30, 0.10), smoothstep(0.02, 0.09, dot(base, vec3(0.3, 0.6, 0.1)))), shine * (0.30 + 0.55 * lit));
  #endif
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export interface Toon extends THREE.ShaderMaterial {
  uniforms: { color: { value: THREE.Color }; shade: { value: THREE.Color }; [name: string]: THREE.IUniform };
}

export function toon(color: string, { shade = '#9a8fb8', gloss = 0, wrap = 0.52, face, dyed, paint, plate, folded, lined, side = THREE.FrontSide }: { shade?: string; gloss?: number; wrap?: number; paint?: 1 | 2 | 3; plate?: THREE.Texture; folded?: 1 | 2; lined?: boolean; face?: THREE.Texture; dyed?: 1 | 2 | 3; side?: THREE.Side } = {}): Toon {
  const m = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    lights: true,
    fog: true,
    side,
    defines: { ...(face ? { FACE: '' } : {}), ...(dyed ? { DYED: dyed } : {}), ...(paint ? { PAINT: paint } : {}) },
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog, { color: { value: new THREE.Color(color) }, shade: { value: new THREE.Color(shade) }, sun: { value: SUN }, gloss: { value: gloss }, wrap: { value: wrap } }]),
  });
  // merge 会把向量复制一份，换回共用的那个
  m.uniforms.sun = { value: SUN };
  if (face) Object.assign(m.uniforms, { face: { value: face }, stubble: { value: new THREE.Color('#3d3239') }, shaved: { value: 0 }, skull: { value: new THREE.Vector3(1, 0, 0) } });
  // 第二个颜色和花纹：1 球衣，2 鞋面，3 鞋底
  if (folded) { m.defines.FOLDS = folded; Object.assign(m.uniforms, { folds: { value: folds() }, pull: { value: new THREE.Vector4() }, shoulder: { value: new THREE.Vector3() }, elbow: { value: new THREE.Vector3() } }); }
  if (lined) { m.defines.LINES = ''; Object.assign(m.uniforms, { lines: { value: lines() }, collar: { value: new THREE.Vector3() } }); }
  if (plate) { m.defines.PLATE = ''; Object.assign(m.uniforms, { plate: { value: plate }, plateColor: { value: new THREE.Color(INK) } }); }
  if (paint === 3) Object.assign(m.uniforms, { streak: { value: new THREE.Color(color) }, streaks: { value: 0 } });
  if (dyed) Object.assign(m.uniforms, { dye: { value: new THREE.Color(color) }, print: { value: 0 } });
  return m as Toon;
}

const lineVertex = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>
attribute float line;
uniform float width;
uniform float least;
uniform vec2 screen;
#ifdef SWAY
attribute vec4 paint;
#endif
${swing}
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #ifdef SWAY
  transformed += swung(REST, paint, normalize(objectNormal) * LAYER);
  #endif
  #include <project_vertex>
  #include <fog_vertex>
  // 画背面时 three 会把法线翻过来，这里翻回去往外推。粗细按屏幕像素算，近了略粗、远了略细，永远看得清轮廓
  float px = width * line * clamp(3.2 / gl_Position.w, least, 1.7);
  vec2 dir = normalize((projectionMatrix * vec4(-normalize(transformedNormal), 0.0)).xy * screen + 1e-6);
  gl_Position.xy += dir * px * 2.0 / screen * gl_Position.w;
  gl_Position.z += 0.0004 * gl_Position.w;
}`;

const lineFragment = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform vec3 color;
void main() {
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** 所有描边共用屏幕尺寸，换大小时只改一处 */
export const screen = { value: new THREE.Vector2(1280, 720) };

export const outline = (width = 2.6) =>
  new THREE.ShaderMaterial({
    vertexShader: lineVertex,
    fragmentShader: lineFragment,
    side: THREE.BackSide,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { color: { value: new THREE.Color(INK) }, width: { value: width }, least: { value: 0.42 } }]),
  });

/** 描边要这一条：每个点推多远。圆柱方块这些现成的形状没有 */
export const lined = <T extends THREE.BufferGeometry>(g: T): T => (g.setAttribute('line', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(1), 1)), g);

/** merge 会复制一份，屏幕尺寸要在外面挂回同一个 */
export const inked = (width?: number) => {
  const m = outline(width);
  m.uniforms.screen = screen;
  return m;
};
