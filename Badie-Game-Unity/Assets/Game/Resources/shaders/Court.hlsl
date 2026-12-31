// 所有着色器共用：矩阵、太阳、影子、雾、灯池、压高光。没有用 Unity 自带的光照，画面上每一样都是自己算的
#ifndef COURT
#define COURT

// 没有引用 Unity 的渲染库，常量缓冲的写法、深度从哪头算起自己定
#define CBUFFER_START(name) cbuffer name {
#define CBUFFER_END };
#if !defined(SHADER_API_GLCORE) && !defined(SHADER_API_GLES3)
#define UNITY_REVERSED_Z 1
#endif

CBUFFER_START(UnityPerDraw)
float4x4 unity_ObjectToWorld;
float4x4 unity_WorldToObject;
float4 unity_LODFade;
float4 unity_WorldTransformParams;
CBUFFER_END
float4x4 unity_MatrixVP;
float4x4 unity_MatrixV;
float4x4 glstate_matrix_projection;
float3 _WorldSpaceCameraPos;

float3 _Sun;            // 指向太阳
float _House;           // 场馆的灯开了多少，0 = 只有追光
float3 _HazeColor;      // 远处沉进去的颜色（sRGB）
float4 _HazeRange;      // 近、远、墨线粗细的倍数、没用
float4 _Paper;          // 画面多少像素：宽、高、1/宽、1/高
float4 _SunLight, _SkyLight, _EarthLight, _Air; // 太阳、天光、地面反上来的光、四面八方的一点余光
float4 _Dusk;           // 灯照不到的地方沉成什么颜色
float _Neon;            // 1 = 霓虹场馆
float4x4 _ShadeMatrix;  // 场地坐标 → 影子贴图
float4 _ShadeSize;      // 一格多大、几格
Texture2D _ShadeMap;
SamplerComparisonState sampler_linear_clamp_compare;

float3 ToLinear(float3 c) { return c <= 0.04045 ? c / 12.92 : pow(abs((c + 0.055) / 1.055), 2.4); }
float3 ToScreen(float3 c) { c = max(c, 0); return c <= 0.0031308 ? c * 12.92 : 1.055 * pow(c, 1 / 2.4) - 0.055; }

/// 往远处沉。网页版是在 sRGB 里混的，这里照样
float3 Fog(float3 c, float depth) {
    float k = smoothstep(_HazeRange.x, _HazeRange.y, depth);
    return ToLinear(lerp(ToScreen(c), _HazeColor, k));
}

/// 灯只打在场上：离场地越远、越高，越沉进暗紫色里。reach 越大，亮的地方越远
float3 Pool(float3 p, float reach) {
    float away = length(max(abs(p.xz) - float2(4.3, 8.4), 0)) * (0.15 / reach) + max(p.y - 1.2, 0) * (0.17 / reach);
    return lerp(_Dusk.rgb, 1, exp(-away));
}

/// Khronos 的中性压高光：颜色不变灰，和网页版同一条曲线
float3 Neutral(float3 c) {
    c *= 1.16;
    float x = min(c.r, min(c.g, c.b));
    float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
    c -= offset;
    float peak = max(c.r, max(c.g, c.b));
    if (peak < 0.76) return c;
    float d = 1 - 0.76;
    float top = 1 - d * d / (peak + d - 0.76);
    c *= top / peak;
    float g = 1 - 1 / (0.15 * (peak - top) + 1);
    return lerp(c, top, g);
}

/// 太阳照得到几成：九次采样的软影子。边上化开几厘米，像体育馆的大灯
float Lit(float3 p, float3 n) {
    float4 s = mul(_ShadeMatrix, float4(p + n * 0.018, 1));
    if (any(s.xyz <= 0) || any(s.xyz >= 1)) return 1;
    float sum = 0;
    [unroll] for (int y = -1; y <= 1; y++)
        [unroll] for (int x = -1; x <= 1; x++)
            sum += _ShadeMap.SampleCmpLevelZero(sampler_linear_clamp_compare, s.xy + float2(x, y) * _ShadeSize.xy * 1.5, s.z);
    return sum / 9;
}

#define SUN _SunLight.rgb

/// 不发亮的东西：天光 + 太阳
float3 Matte(float3 base, float3 n, float sun) {
    return base / 3.14159265 * (lerp(_EarthLight.rgb, _SkyLight.rgb, n.y * 0.5 + 0.5) + SUN * max(0, dot(n, _Sun)) * sun) + base * _Air.rgb;
}
/// 太阳在光滑表面上的亮斑
float Shine(float3 n, float3 v, float rough) {
    float a = rough * rough, a2 = a * a;
    float3 h = normalize(v + _Sun);
    float nh = saturate(dot(n, h)), nl = saturate(dot(n, _Sun)), nv = saturate(dot(n, v)) + 1e-4, vh = saturate(dot(v, h));
    float d = nh * nh * (a2 - 1) + 1;
    float D = a2 / (3.14159265 * d * d);
    float V = 0.5 / max(1e-4, nl * sqrt(nv * nv * (1 - a2) + a2) + nv * sqrt(nl * nl * (1 - a2) + a2));
    return D * V * (0.04 + 0.96 * pow(1 - vh, 5)) * nl;
}

/// 黑描边：背面往外推 px 个像素（近了略粗、远了略细）。at 是裁剪空间的位置，n 是场地坐标的法线
float4 Inked(float4 at, float3 n, float px, float least) {
    float2 dir = normalize(mul((float3x3)unity_MatrixVP, n).xy * _Paper.xy + 1e-6);
    // 近了按真实尺寸算，9 毫米封顶：特写里也还是一条细而顺的线。远了留个底，比赛里的人只有一百多像素高，边不能没有
    float one = length(unity_MatrixVP[1].xyz) * _Paper.y * 0.5 / at.w, base = px * _HazeRange.z;
    float wide = clamp(0.009 * px / 6.08 * one, base * min(least, 0.72) * 0.72, base * 1.25);
    at.xy += dir * wide * 2 * _Paper.zw * at.w;
#if UNITY_REVERSED_Z
    at.z -= 0.0002 * at.w;
#else
    at.z += 0.0004 * at.w;
#endif
    return at;
}
static const float3 BLACK = float3(0.0040, 0.0018, 0.0060); // #0d0612

float Hash(float2 p) { return frac(sin(dot(p, float2(41.3, 289.1))) * 43758.5453); }
float Noise(float2 p) {
    float2 i = floor(p), f = frac(p);
    f = f * f * (3 - 2 * f);
    return lerp(lerp(Hash(i), Hash(i + float2(1, 0)), f.x), lerp(Hash(i + float2(0, 1)), Hash(i + 1), f.x), f.y);
}
#endif
