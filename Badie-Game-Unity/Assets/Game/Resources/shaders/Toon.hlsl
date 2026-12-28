// 人：两档明暗的平涂 + 墨线。贴图坐标 0 = 标准身材站姿时的位置（网页版的坐标，脸朝 +z）和描边粗细，花纹、褶皱都按它画，跟着布走，高矮胖瘦都对得上
// 贴图坐标 1：头 = 点在脸上的哪儿；头发 = 这个点有几成跟着头，剩下的跟着骨头链甩
#include "Court.hlsl"

#if defined(_SKIN) || defined(_HEAD)
#define FLESH 1
#endif
#if defined(_SHIRT) || defined(_TRIM) || defined(_SHORTS) || defined(_SOCK)
#define CLOTH 1
#endif
#if defined(FLESH) || defined(CLOTH) || defined(_HAIR)
#define PAINT 1
#endif
#if defined(_HEAD) || defined(_HAIR)
#define MORE 1
#endif

CBUFFER_START(UnityPerMaterial)
float4 _Color;
float4 _Dye;
float4 _Shade;
float4 _PlateColor;
float4 _Stubble;   // a = 两鬓推不推短
float4 _Streak;    // 挑染的颜色
float4 _Sway[6];   // 场地坐标，米：下摆、左袖、右袖、左裤腿、右裤腿、头发
float4 _Shoulder, _Elbow, _Collar;
float4 _Pull;      // 转身、左手、右手、抬腿
float _Gloss, _Print, _Eye, _Flip, _Width;
float _Streaks;    // 0 不染，1 挑几束，2 染发梢
CBUFFER_END

struct In { float3 p : POSITION; float3 n : NORMAL; float4 paint : COLOR; float4 r : TEXCOORD0;
#if MORE
    float2 more : TEXCOORD1;
#endif
};

/// 布和头发慢半拍跟上：离身体越远的地方晃得越多。往身体里去的那一半收掉，不会穿进去
float3 Loose(In i, float3 n) {
    float3 r = i.r.xyz;
#if defined(CLOTH)
    n *= 1 - 2 * i.paint.x;      // 布的里层法线朝里，搬动时按外层的方向算
#endif
    float3 s = 0;
#if defined(_SHIRT) || defined(_TRIM)
    float side = r.x < 0 ? -1 : 1;
    float3 a = float3(_Shoulder.x * side, _Shoulder.yz), ax = float3(_Elbow.x * side, _Elbow.yz) - a;
    float sleeve = smoothstep(0.165, 0.215, abs(r.x)) * smoothstep(1.02, 1.10, r.y);
    float hem = 1 - smoothstep(0.88, 1.17, r.y);
    float cuff = saturate(dot(r - a, ax) / dot(ax, ax) * 1.5);
    s = lerp(_Sway[0].xyz * hem * hem, (r.x > 0 ? _Sway[1].xyz : _Sway[2].xyz) * cuff * cuff, sleeve);
#elif defined(_SHORTS)
    float leg = 1 - smoothstep(0.62, 0.88, r.y);
    s = lerp(_Sway[4].xyz, _Sway[3].xyz, smoothstep(-0.03, 0.03, r.x)) * leg * leg;
#elif defined(_HAIR)
    // 跟着骨头链走的那部分已经在甩了，不再叠一遍
    s = _Sway[5].xyz * i.paint.w * i.paint.w * (r.y < 1.60 ? 2.2 : 1) * i.more.x;
#endif
    return s - n * min(0, dot(s, n)) * 0.92;
}
