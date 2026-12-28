// 特写：屏幕边上切进来一小块斜的色带，里面是这个人的脸。对应网页版的 cutin.ts
Shader "Badie/CutIn" {
    SubShader {
        Tags { "Queue" = "Transparent+900" }
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Off ZWrite Off ZTest Always Blend SrcAlpha OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 4.5
            #include "Court.hlsl"
            Texture2D _Shot; SamplerState sampler_linear_clamp;
            float4 _When;   // 过了几秒、切进来多少、退出去多少、随机
            float4 _Where;  // 哪一边、多高、半个带子多宽、往里伸多少（屏幕高 = 1）
            float4 _Who;    // 人像中心离边多远、多大、头冲出上沿没有
            float4 _Tint, _Deep;
            #define T _When.x
            #define SIDE _Where.x
            static const float TILT = 0.14;
            static const float3 WHITE = float3(1, 0.985, 0.95), INK = float3(0.09, 0.078, 0.06);

            struct Mid { float4 at : SV_POSITION; float2 p : TEXCOORD0; };
            Mid vert(float3 p : POSITION, float2 u : TEXCOORD0) { Mid o; o.at = mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(p, 1))); o.p = u; return o; }

            float hash(float n) { return frac(sin(n * 91.345 + _When.w) * 47453.5453); }
            float shard(float x, float n) { float i = floor(x), f = x - i; return pow(abs(1 - f), 1.6) * (0.35 + 0.65 * hash(i + n)); }
            float2 place(float2 p) {
                float2 c = float2((_Paper.x / _Paper.y * 0.5 - _Who.x + 0.012 - 0.016 * T) * SIDE, 0);
                return (p - c) / (_Who.y * 2) + 0.5;
            }
            float4 look(float2 p) {
                float2 uv = place(p);
                return any(uv < 0) || any(uv > 1) ? 0 : _Shot.SampleLevel(sampler_linear_clamp, uv, 0);
            }

            float4 frag(Mid i) : SV_Target {
                float wide = _Paper.x / _Paper.y, px = 1 / _Paper.y;
                float girth = _Where.z, reach = _Where.w, open = _When.y;
                // 屏幕高 = 1；y 往上，色带中心在 0
                float2 p = float2(i.p.x, i.p.y - _Where.y);
                float a = TILT * SIDE;
                // 绕着屏幕边上那一头斜
                float2 r = p - float2((wide * 0.5 - reach * 0.5) * SIDE, 0);
                float2 q = float2(r.x * cos(a) + r.y * sin(a), r.y * cos(a) - r.x * sin(a));
                float along = q.x * SIDE, half_ = girth * open, run = T * 1.6;
                // 上下两条边是削尖的羽片，往前冲
                float top = half_ + girth * 0.24 * open * shard(along * 6.1 - run, 3) - girth * 0.06;
                float low = half_ + girth * 0.24 * open * shard(along * 5.2 - run * 1.3 + 0.4, 17) - girth * 0.06;
                float edge = q.y > 0 ? top - q.y : low + q.y;
                // 从屏幕边上切进来，再退回去；里面那一头是斜切的
                float cut = along + q.y * 0.55 * SIDE + reach * 0.5 - (1 - open + _When.z) * (reach + 0.08);
                float band = min(edge, cut), aa = px * 1.2, rim = girth * 0.085;

                // 三层：墨、白、色
                float4 o = lerp(0, float4(INK, 1), smoothstep(-aa, aa, band + rim * 2.2));
                o.rgb = lerp(o.rgb, WHITE, smoothstep(-aa, aa, band + rim));
                float fill = smoothstep(-aa, aa, band);
                float3 c = _Tint.rgb;
                // 网点：离脸越远越密
                float2 cell = float2(0.7071 * (q.x + q.y), 0.7071 * (q.y - q.x)) * 74;
                float dots = clamp((SIDE * (place(p).x - 0.5) * -1 - 0.3) * 0.6 + abs(q.y) / max(half_, 0.001) * 0.2, 0, 0.62);
                c = lerp(c, _Deep.rgb, 1 - smoothstep(-0.06, 0.06, length(frac(cell) - 0.5) - dots));
                // 速度线：一根一根，长短快慢都不一样
                float row = floor(q.y * 118);
                float x = along * (1.4 + 2 * hash(row)) - T * (5 + 7 * hash(row + 9));
                float speed = step(0.62, hash(row + 31)) * step(frac(x + hash(row + 5)), 0.34 + 0.3 * hash(row + 77));
                float thin = 1 - smoothstep(0.36, 0.5, abs(frac(q.y * 118) - 0.5));
                o.rgb = lerp(o.rgb, lerp(c, WHITE, speed * thin * 0.9), fill);

                // 人像：外面一圈白、一圈墨，像剪下来贴上去的
                float room = min(cut, q.y > 0 ? top + _Who.z - q.y : low + q.y);
                float keep = smoothstep(-aa, aa, room);
                if (keep > 0) {
                    float close = 0, far = 0;
                    for (int k = 0; k < 12; k++) {
                        float2 d;
                        sincos(k * 0.5236, d.y, d.x);
                        close = max(close, look(p + d * rim * 0.62).a);
                        far = max(far, look(p + d * rim * 1.05).a);
                    }
                    float4 s = look(p);
                    float3 lit = ToScreen(Neutral(s.a > 0.001 ? s.rgb / s.a : 0));
                    // 贴纸往后错一点的影子
                    float drop = max(look(p + float2(rim * 1.3 * SIDE, rim * 1.1)).a, far);
                    o.rgb = lerp(o.rgb, INK, drop * keep);
                    o.a = lerp(o.a, 1, drop * keep);
                    o.rgb = lerp(o.rgb, WHITE, close * keep);
                    o.rgb = lerp(o.rgb, lit, s.a * keep);
                }
                return float4(ToLinear(o.rgb), o.a);
            }
            ENDHLSL
        }
    }
}
