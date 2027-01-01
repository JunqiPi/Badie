// 潮玩人物的黑线：背面往外推几个像素，再沿着视线往后退 BACK 米。Pop.shader 里两层各用一次。
// 粗细按屏幕算，近了略粗、远了略细；远了也不细下去，比赛里人只有一百多像素高，黑边要看得见
struct Mid { float4 at : SV_POSITION; float z : TEXCOORD0; float deep : TEXCOORD1; };
Mid vert(In i) {
    Mid o;
    float3 p = Outside(mul(unity_ObjectToWorld, float4(i.p, 1)).xyz, i.paint.x), n = normalize(mul((float3x3)unity_ObjectToWorld, i.n)), way = normalize(p - _WorldSpaceCameraPos);
    o.at = mul(unity_MatrixVP, float4(p, 1));
    o.z = o.at.w;
    float width = _Width * i.r.w * THICK, far = BACK;
#if defined(_HEAD)
    // 鼻子正面看不描，免得鼻子上爬黑线；侧面看照描，鼻子才有轮廓
    float2 nose = (i.r.xy - float2(0, 1.573)) / float2(0.024, 0.022);
    if (i.r.z > 0.17) width *= lerp(1, smoothstep(0.75, 1.35, length(nose)), smoothstep(0.15, 0.45, -dot(n, way)));
#endif
#if defined(_WEAR)
    // 鞋是好几块叠起来的：里面的线多退一点，不从缝里戳出来
    float kind = floor(i.paint.w * 255 + 0.5);
    if ((kind > 5.5 && kind < 10.5) || (kind > 11.5 && kind < 12.5)) far = SHOE;
#endif
    o.at = Inked(o.at, n, width, 0.5);
    // 退到地板底下就看不见了：贴着地的那一截不退
    if (way.y < -0.01) far = clamp((p.y - 0.012) / -way.y, 0, far);
    float4 back = mul(unity_MatrixVP, float4(p + way * far, 1));
    o.at.z = back.z / back.w * o.at.w;
    o.deep = p.z;
    return o;
}
float4 frag(Mid i) : SV_Target { Ghost(i.at.xy, i.deep); return float4(Fog(BLACK, i.z), 1); }
