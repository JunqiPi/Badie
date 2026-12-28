// 画风：两档明暗的平涂 + 墨线描边，和网站的 Court Pop 一个样子。人、球拍、球都用它

import * as THREE from 'three';

export const INK = '#17140f';

/** 太阳方向（从地面指向光），平涂的明暗分界按它算 */
/** 光从哪边来。所有平涂材质共用这一个，换灯时改它 */
export const SUN = new THREE.Vector3(2.6, 12, 4.4).normalize();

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
#ifdef FACE
uniform float eye;
#endif
void main() {
  vRest = position;
  #ifdef FACE
  vFace = 0.5 + (position.xy - vec2(0.0, eye)) / 0.26;
  #endif
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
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
uniform vec3 color;
uniform vec3 shade;
uniform vec3 sun;
uniform float gloss;
uniform float wrap;
#ifdef FACE
uniform sampler2D face;
#endif
#ifdef DYED
uniform vec3 dye;
uniform int print;
// 花纹都按站姿的坐标画，跟着布走；边缘按屏幕像素抹平，远看不闪
float edge(float d) { float w = fwidth(d) + 1e-4; return smoothstep(-w, w, d); }
float band(float v, float half_) { return edge(half_ - abs(v)); }
float tri(float v) { return abs(fract(v) - 0.5) * 2.0; }
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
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
  #endif
  float d = dot(n, sun) * 0.5 + 0.5;
  float w = fwidth(d) + 0.004;
  float lit = smoothstep(wrap - w, wrap + w, d);
  float s = getShadowMask();
  lit *= smoothstep(0.35, 0.65, s);
  vec3 c = mix(base * shade, base, lit);
  // 逆光的一道亮边：把人从场地里托出来
  vec3 v = normalize((vec4(vView, 0.0) * viewMatrix).xyz);
  float rim = 1.0 - max(0.0, dot(n, v));
  float rw = fwidth(rim) + 0.01;
  c += base * 0.35 * smoothstep(0.72 - rw, 0.72 + rw, rim) * step(0.0, n.y + 0.15) * lit;
  float h = max(0.0, dot(n, normalize(v + sun)));
  c += gloss * smoothstep(0.955, 0.965, h) * lit;
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export interface Toon extends THREE.ShaderMaterial {
  uniforms: { color: { value: THREE.Color }; shade: { value: THREE.Color }; [name: string]: THREE.IUniform };
}

export function toon(color: string, { shade = '#9a8fb8', gloss = 0, wrap = 0.52, face, dyed, side = THREE.FrontSide }: { shade?: string; gloss?: number; wrap?: number; face?: THREE.Texture; dyed?: 1 | 2 | 3; side?: THREE.Side } = {}): Toon {
  const m = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    lights: true,
    fog: true,
    side,
    defines: { ...(face ? { FACE: '' } : {}), ...(dyed ? { DYED: dyed } : {}) },
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog, { color: { value: new THREE.Color(color) }, shade: { value: new THREE.Color(shade) }, sun: { value: SUN }, gloss: { value: gloss }, wrap: { value: wrap } }]),
  });
  // merge 会把向量复制一份，换回共用的那个
  m.uniforms.sun = { value: SUN };
  if (face) m.uniforms.face = { value: face };
  // 第二个颜色和花纹：1 球衣，2 鞋面，3 鞋底
  if (dyed) Object.assign(m.uniforms, { dye: { value: new THREE.Color(color) }, print: { value: 0 } });
  return m as Toon;
}

const lineVertex = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>
attribute float line;
uniform float width;
uniform vec2 screen;
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  #include <fog_vertex>
  // 画背面时 three 会把法线翻过来，这里翻回去往外推。粗细按屏幕像素算，近了略粗、远了略细，永远看得清轮廓
  float px = width * line * clamp(3.2 / gl_Position.w, 0.42, 1.7);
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
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { color: { value: new THREE.Color(INK) }, width: { value: width } }]),
  });

/** merge 会复制一份，屏幕尺寸要在外面挂回同一个 */
export const inked = (width?: number) => {
  const m = outline(width);
  m.uniforms.screen = screen;
  return m;
};
