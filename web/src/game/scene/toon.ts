// 画风：两档明暗的平涂 + 墨线描边，和网站的 Court Pop 一个样子。人、球拍、球都用它

import * as THREE from 'three';

export const INK = '#17140f';

/** 太阳方向（从地面指向光），平涂的明暗分界按它算 */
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

export function toon(color: string, { shade = '#9a8fb8', gloss = 0, wrap = 0.52, face, side = THREE.FrontSide }: { shade?: string; gloss?: number; wrap?: number; face?: THREE.Texture; side?: THREE.Side } = {}): Toon {
  const m = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    lights: true,
    fog: true,
    side,
    defines: face ? { FACE: '' } : {},
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog, { color: { value: new THREE.Color(color) }, shade: { value: new THREE.Color(shade) }, sun: { value: SUN }, gloss: { value: gloss }, wrap: { value: wrap } }]),
  });
  if (face) m.uniforms.face = { value: face };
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
