Texture2D _Face, _Folds, _Lines, _Plate;
SamplerState sampler_linear_clamp, sampler_trilinear_repeat_aniso4;

struct Mid {
    float4 at : SV_POSITION;
    float3 p : TEXCOORD0;
    float3 n : TEXCOORD1;
    float3 r : TEXCOORD2;
#if PAINT
    float4 paint : COLOR;
#endif
    float z : TEXCOORD3;
};

Mid vert(In i) {
    Mid o;
    float3 n = normalize(mul((float3x3)unity_ObjectToWorld, i.n));
    o.p = mul(unity_ObjectToWorld, float4(i.p, 1)).xyz + Loose(i, n);
    o.n = n;
    o.r = i.r.xyz;
#if PAINT
    o.paint = i.paint;
#endif
    o.at = mul(unity_MatrixVP, float4(o.p, 1));
    o.z = o.at.w;
    return o;
}

float Edge(float d) { float w = fwidth(d) + 1e-4; return smoothstep(-w, w, d); }
float Strip(float v, float half_) { return Edge(half_ - abs(v)); }
float Tri(float v) { return abs(frac(v) - 0.5) * 2; }

#if defined(_SHIRT)
/// 球衣上的花。y：下摆 0.9，胸口 1.3，领口 1.5；x 是左右，袖子在 0.19 以外
float Print(float3 r) {
    float ax = abs(r.x);
    int print = (int)(_Print + 0.5);
    [branch] switch (print) {
    case 1: { // 网点从下往上越来越小
        float2 g = float2(0.707 * r.x + 0.707 * r.y + (r.z > -0.05 ? 0 : 0.0092), -0.707 * r.x + 0.707 * r.y - (r.z > -0.05 ? 0 : 0.0092)) / 0.026;
        float big = 1.06 * saturate((1.36 - r.y) / 0.40);
        return max(Edge(big * 0.72 - length(frac(g) - 0.5)), Edge(0.965 - r.y));
    }
    case 2: return Strip(r.x * (r.z > -0.05 ? 1 : -1) * 0.78 + (r.y - 1.2) * 0.63, 0.046) * step(ax, 0.215);
    case 3: { float v = r.y - 1.20 - ax * 0.55; return max(max(Strip(v, 0.016), Strip(v - 0.062, 0.016)), Strip(v + 0.062, 0.016)); }
    case 4: return Edge(r.x);
    case 5: return Edge(0.5 - Tri(r.x / 0.082 + 0.25));
    case 6: { float v = r.y - 1.19 - Tri(r.x / 0.125) * 0.055; return max(Strip(v, 0.017), Strip(v + 0.062, 0.009)); }
    case 7: return Edge(0.5 - Tri(r.y / 0.112 + 0.1)) * step(r.y, 1.33);
    case 8: return Edge(ax - 0.118 - 0.05 * smoothstep(1.0, 1.4, r.y) + 0.03 * (1 - smoothstep(0.95, 1.1, r.y)));
    case 9: { float v = r.y / 0.058 + Noise(float2(r.x * 14, r.y * 9)) * 1.5; return Edge(0.40 - Tri(v) - 0.55 * (1 - smoothstep(0, 0.13, ax + 0.03 * Noise(r.xy * 30)))); }
    case 10: return Edge(Noise(r.xy * float2(9, 8) + (r.z > -0.05 ? 3.7 : 11)) - 0.60);
    case 11: { float2 g = r.xy / 0.05 + (r.z > -0.05 ? 0 : 7), c = floor(g), q = frac(g) - 0.5 - (float2(Hash(c), Hash(c + 9)) - 0.5) * 0.45; float s = Hash(c + 3); return Edge(0.05 + 0.13 * s * s - (abs(q.x) + abs(q.y)) * 0.62) * step(0.35, s); }
    default: return 0;
    }
}
#endif

#if defined(_SHIRT) || defined(_SHORTS)
float FoldAt(float3 r, float sleeve, float lod) {
#if defined(_SHIRT)
    float side = r.x < 0 ? -1 : 1;
    float2 uv; float up;
    if (sleeve > 0.5) {
        float3 a = float3(_Shoulder.x * side, _Shoulder.yz), e = float3(_Elbow.x * side, _Elbow.yz);
        float3 ax = normalize(e - a), q = r - a;
        float u = dot(q, ax);
        q -= u * ax;
        float3 down = float3(-side, -0.6, 0), dn = normalize(down - ax * dot(down, ax));
        float an = atan2(dot(q, cross(ax, dn)) * -side, dot(q, dn));
        up = r.x > 0 ? _Pull.y : _Pull.z;
        float3 f = _Folds.SampleLevel(sampler_trilinear_repeat_aniso4, float2(an / 6.28318 + 0.5, 0.8 + 0.2 * clamp(u / 0.20, 0.02, 0.98)), lod).rgb;
        return max(f.r * 0.95, f.b * up);
    }
    float an = atan2(r.x, r.z + 0.035) / 6.28318;
    float v = (1.5 - r.y) / 0.65 * 0.5;
    float3 f = _Folds.SampleLevel(sampler_trilinear_repeat_aniso4, float2(0.5 + an, v), lod).rgb;
    float g = _Folds.SampleLevel(sampler_trilinear_repeat_aniso4, float2(0.5 + an * sign(_Pull.x), v), lod).g;
    up = an > 0 ? _Pull.y : _Pull.z;
    return max(max(f.r * (1 - 0.35 * abs(_Pull.x)), g * abs(_Pull.x)), f.b * up);
#else
    float2 uv = float2((r.z > -0.03 ? 0 : 0.5) + (clamp(r.x, -0.215, 0.215) + 0.22) / 0.44 * 0.5, 0.5 + clamp((1 - r.y) / 0.4, 0.01, 0.99) * 0.3);
    float3 f = _Folds.SampleLevel(sampler_trilinear_repeat_aniso4, uv, lod).rgb;
    return max(f.r * 0.95, f.b * _Pull.w);
#endif
}
#endif

float4 frag(Mid i, bool front : SV_IsFrontFace) : SV_Target {
    float3 r = i.r;
    // 第一视角只画自己的手臂：上臂一半以上的都不要
    if (_Arms > 0) {
        float side = r.x < 0 ? -1 : 1;
        float3 a = float3(_Shoulder.x * side, _Shoulder.yz), ax = float3(_Elbow.x * side, _Elbow.yz) - a;
        clip(dot(r - a, ax) / dot(ax, ax) - 0.5);
    }
    // 镜像的人正反面是反的
    float3 n = normalize(i.n) * (front == (_Flip > 0) ? 1 : -1);
    float3 base = _Color.rgb;
#if defined(_HEAD)
    if (r.z > 0.03) {
        float4 f = _Face.Sample(sampler_linear_clamp, 0.5 + (r.xy - float2(0, _Eye)) / 0.26);
        base = base * (1 - f.a) + f.rgb * f.a;
    }
#endif
#if defined(_SHIRT)
    base = lerp(base, _Dye.rgb, Print(r));
    // 印在衣服上的字：左半张贴图是背后的名字和号码，右半张是胸口的小字
    float2 pq = r.z < -0.05 ? float2(0.25 - _Flip * r.x / 0.76, (r.y - 1.02) / 0.38) : float2(0.75 + _Flip * r.x / 0.76, (r.y - 1.02) / 0.38);
    float ink = _Plate.Sample(sampler_linear_clamp, pq).r;
    if (abs(r.x) < 0.185 && pq.y > 0 && pq.y < 1) base = lerp(base, _PlateColor.rgb, ink);
#elif defined(_SHOE)
    float f0 = (r.z + 0.171) / 0.312, side0 = r.y - 0.034;
    float toe = Edge(f0 - 0.86 + r.y * 1.1), heel = Edge(0.15 - f0 + r.y * 0.35);
    // 侧面一片羽毛：根在前面贴着鞋底，往后越来越宽，中间一道羽轴
    float along = (0.66 - f0) / 0.40, mid = side0 - 0.006 - 0.020 * along;
    float wing = Strip(mid, 0.0135 * sqrt(saturate(along))) * Edge(along) * Edge(1 - along - mid * 9) * (1 - Strip(mid, 0.0013));
    base = lerp(base, _Dye.rgb, max(max(toe, heel), wing));
#elif defined(_SOLE)
    base = lerp(base, _Dye.rgb, Edge(0.011 - r.y));
#endif
    const float wrap = 0.52;
    float d = dot(n, _Sun) * 0.5 + 0.5;
#if PAINT
    // 画在模型上的四样：x 折痕（布料上是“里层”），y 遮蔽，z 离缝线多远，w 泛红（膝盖、手肘、指节、耳朵）
    d += (i.paint.y - 0.6) * 0.55;
#endif
#if FLESH
    base = lerp(base, base * float3(1.03, 0.80, 0.76), i.paint.w * 0.55);
#endif
#if defined(_HEAD)
    float fz = fwidth(i.paint.z) + 1e-4;
    float fuzz = 0.42 * smoothstep(0.10 - fz, 0.10 + fz, i.paint.z) + 0.34 * smoothstep(0.52 - fz, 0.52 + fz, i.paint.z);
    base = lerp(base, _Stubble.rgb, fuzz * _Stubble.a);
#endif
    float w = fwidth(d) + 0.004;
    float lit = smoothstep(wrap - w, wrap + w, d);
#if PAINT
    // 暗部不是一块死色：靠近明暗交界的一道更艳，最背光的地方再沉一层
#if FLESH
    float rimBand = smoothstep(wrap - 0.05 - w, wrap - 0.05 + w, d);
    float3 dark = base * lerp(_Shade.rgb, float3(0.86, 0.50, 0.44), rimBand * 0.75);
#else
    float rimBand = smoothstep(wrap - 0.03 - w, wrap - 0.03 + w, d);
    float3 dark = base * lerp(_Shade.rgb, float3(1, 0.92, 0.86) * 0.84, rimBand * 0.45);
#endif
    dark *= lerp(0.84, 1, smoothstep(wrap - 0.27 - w, wrap - 0.27 + w, d));
    float3 c = lerp(dark, base, lit);
#if !defined(CLOTH)
    float cw = max(fwidth(i.paint.x), 0.02);
    c = lerp(c, base * _Shade.rgb * 0.62, smoothstep(0.5 - cw, 0.5 + cw, i.paint.x) * 0.85);
#endif
#if defined(_SKIN)
    float2 q0 = float2(abs(r.x), r.y - _Collar.y) / 0.24;
    float k0 = _Lines.Sample(sampler_linear_clamp, float2(0.5 + q0.x, 0.5 - q0.y)).r * (r.y > 1.36 && abs(r.x) < 0.12 && r.z > _Collar.z - 0.02);
    float kw = max(fwidth(k0), 0.02);
    c = lerp(c, base * _Shade.rgb * 0.80, smoothstep(0.42 - kw, 0.42 + kw, k0) * 0.9);
#endif
#if defined(_SHIRT) || defined(_SHORTS)
    // 褶：宽的一片是暗面，中间一道是墨线。暗面往下错开一点，看着是鼓起来的
    float lod = log2(max(length(float2(ddx(r.y), ddy(r.y))), length(float2(ddx(r.x), ddy(r.x)))) * 780 + 1e-6);
    float h0 = FoldAt(r, i.paint.w, lod), h1 = FoldAt(r + float3(0, 0.0045, 0), i.paint.w, lod);
    float fw = max(fwidth(h0), 0.02);
    c = lerp(c, min(c, dark), smoothstep(0.30 - fw, 0.30 + fw, h1));
    c = lerp(c, base * _Shade.rgb * 0.52, smoothstep(0.60 - fw, 0.60 + fw, h0) * 0.92);
#endif
#if defined(CLOTH)
    // 缝线：离得近才看得见，远了淡掉
    float far = fwidth(r.y) + fwidth(r.x) + 1e-6, seam = abs(i.paint.z - 0.5) * 0.12, sw = fwidth(seam) + 1e-6;
    c = lerp(c, c * 0.72, (1 - smoothstep(0.0007, 0.0007 + sw, seam)) * (1 - smoothstep(0.0012, 0.004, far)));
#endif
#else
    float3 c = lerp(base * _Shade.rgb, base, lit);
#endif
    // 逆光的一道亮边：把人从场地里托出来
    float3 v = normalize(_WorldSpaceCameraPos - i.p);
    float rim = 1 - max(0, dot(n, v)), rw = fwidth(rim) + 0.01;
    c += base * 0.35 * smoothstep(0.72 - rw, 0.72 + rw, rim) * step(0, n.y + 0.15) * lit;
    c += _Gloss * smoothstep(0.955, 0.965, max(0, dot(n, normalize(v + _Sun)))) * lit;
#if defined(_HAIR)
    // 头发：每束深浅略有不同；一圈高光顺着头顶绕过去，断成一截一截
    c *= 0.90 + 0.20 * step(0.5, frac(i.paint.z * 6.7 + 0.01));
    float3 hd = normalize(r - float3(0, 1.66, -0.02));
    float ring = abs(hd.y - 0.80 - 0.05 * sin(i.paint.z * 40)), rg = fwidth(ring) + 1e-4;
    c = lerp(c, base * 1.9 + 0.07, (1 - smoothstep(0.045 - rg, 0.045 + rg, ring)) * step(0.35, i.paint.z) * lit * step(0.22, i.paint.w) * 0.8);
#endif
    return float4(Fog(c, i.z), 1);
}
