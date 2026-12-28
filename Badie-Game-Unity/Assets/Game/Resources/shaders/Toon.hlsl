// 人：两档明暗的平涂 + 墨线。贴图坐标 0 = 站姿时的位置（网页版的坐标，脸朝 +z）和描边粗细，花纹、褶皱都按它画，跟着布走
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
#if defined(_SKIN) || defined(_HEAD) || defined(_SHIRT) || defined(_TRIM) || defined(_SHORTS)
#define BULK 1
#endif

CBUFFER_START(UnityPerMaterial)
float4 _Color;
float4 _Dye;
float4 _Shade;
float4 _PlateColor;
float4 _Stubble;   // a = 两鬓推不推短
float4 _Sway[6];   // 场地坐标，米：下摆、左袖、右袖、左裤腿、右裤腿、头发
float4 _Shoulder, _Elbow, _Collar;
float4 _Pull;      // 转身、左手、右手、抬腿
float _Gloss, _Print, _Eye, _Bulk, _Wrist, _Flip, _Width, _Arms;
float _Cull, _CullInk;
CBUFFER_END

struct In { float3 p : POSITION; float3 n : NORMAL; float4 paint : COLOR; float4 r : TEXCOORD0; };

/// 布和头发慢半拍跟上：离身体越远的地方晃得越多。往身体里去的那一半收掉，不会穿进去
float3 Loose(In i, float3 n) {
    float3 r = i.r.xyz, add = 0;
#if defined(CLOTH)
    n *= 1 - 2 * i.paint.x;      // 布的里层法线朝里，搬动时按外层的方向算
#endif
#if BULK
    float w = (1 - smoothstep(1.50, 1.565, r.y)) * (1 - smoothstep(_Wrist - 0.07, _Wrist, abs(r.x))) * smoothstep(0.17, 0.34, r.y);
    add += n * _Bulk * w;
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
    s = _Sway[5].xyz * i.paint.w * i.paint.w * (r.y < 1.60 ? 2.2 : 1);
#endif
    return add + s - n * min(0, dot(s, n)) * 0.92;
}
