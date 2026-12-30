// 拖尾、影子、爆花、时机圈、地上的圈、体力弧、彩纸、追光：全在一个网格里，一次画完。
// 贴图坐标 z 说这一片是什么：0–15 是第几张小图；16 纯色；17 挥拍的弧光；18 体力弧；19 地上炸开的一圈；20–37 杀球特效的形状；40 杀球的带子。w 是各自要的一个数
Shader "Badie/Fx" {
    Properties { _Test ("Depth", Float) = 4 }
    SubShader {
        Tags { "Queue" = "Transparent" }
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Off ZWrite Off ZTest [_Test] Blend One OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 4.5
            #include "Court.hlsl"
            Texture2DArray _Sheet; SamplerState sampler_trilinear_clamp;
            Texture2DArray _Shapes; // 离边多远，见 Blasts.cs
            float4 _Tones[32];      // 每套特效四个颜色：墨线、外、中、芯
            float4 _Ball;           // 球在哪、多大
            float _Pulse;
            struct In { float3 p : POSITION; float4 c : COLOR; float4 u : TEXCOORD0; };
            struct Mid { float4 at : SV_POSITION; float4 c : COLOR; float2 u : TEXCOORD0; nointerpolation float2 k : TEXCOORD1; float3 q : TEXCOORD2; nointerpolation float3 ball : TEXCOORD3; };
            Mid vert(In i) { Mid o; o.at = mul(unity_MatrixVP, float4(i.p, 1)); o.c = i.c; o.u = i.u.xy; o.k = i.u.zw;
                o.q = o.at.xyw;
                float4 b = mul(unity_MatrixVP, float4(_Ball.xyz, 1));
                o.ball = _Ball.w > 0 && b.w > 0.05 ? float3(b.xy / b.w, _Ball.w * abs(glstate_matrix_projection[1][1]) / b.w * 0.5 * _Paper.y) : float3(9, 9, -1e4);
                return o; }

            /// 离球的边还有几个像素
            float Clear(Mid i) { return length((i.q.xy / i.q.z - i.ball.xy) * 0.5 * _Paper.xy) - i.ball.z; }
            float Hash(float n) { return frac(sin(n * 127.1) * 43758.5453); }
            float Wave(float x) { float k = floor(x), f = x - k; f = f * f * (3 - 2 * f); return lerp(Hash(k), Hash(k + 1), f); }

            /// 手画的形状。c：x 烂掉多少，y 白不白，z 墨线粗细，w 透明
            float4 Shape(Mid i) {
                float4 c = i.c;
                float4 t = _Shapes.Sample(sampler_trilinear_clamp, float3(i.u, i.k.x - 20));
                float2 g = fwidth(i.u);
                float px = max(g.x, g.y) * 0.8 + 1e-5;
                float3 far = (t.rgb - 0.5) * 0.25;
                float s = min(min(far.x, (t.a - c.x) * 0.5), Clear(i) * px);
                float ink = min(_HazeRange.z * 2.1 * px, 0.036 * c.z);
                float body = saturate(s / px + 0.5), fill = saturate((s - ink) / px + 0.5);
                int k = (int)(i.k.y + 0.5) * 4;
                // 外层和中层之间用网点过渡
                float grid = max(0.036, 7 * px);
                float2 d = float2(i.u.x * 0.8 + i.u.y * 0.6, i.u.y * 0.8 - i.u.x * 0.6) / grid;
                float dots = saturate((saturate(1 + far.y / 0.05) * 0.62 - length(d - round(d))) * grid / px + 0.5);
                float3 tone = lerp(_Tones[k + 1].rgb, _Tones[k + 2].rgb, max(dots, saturate(far.y / px + 0.5)));
                tone = lerp(tone, _Tones[k + 3].rgb, saturate(far.z / px + 0.5));
                // 墨那一套是黑的，白的一闪换成品红
                tone = lerp(tone, k == 20 ? _Tones[k + 2].rgb : float3(1, 0.93, 0.81), c.y);
                tone = lerp(_Tones[k].rgb, tone, fill);
                // 外面一圈霓虹的光：只加亮，不盖东西
                float halo = saturate(1 + s / 0.07);
                float3 glow = _Tones[k + (k == 20 ? 2 : 1)].rgb * (halo * halo * 0.2 * (1 - body));
                return float4((tone * body + glow) * c.w, body * c.w);
            }

            /// 球后面的带子。u.x：横着 −1 到 1；c：x 离球多远（0 是球，1 是尾巴尖），y 飞了多少米，z 每一球不一样的数
            float4 Ribbon(Mid i) {
                float v = i.u.x, s = saturate(i.c.x), m = i.c.y, seed = round(i.c.z), a = abs(v), side = v > 0 ? 0.5 : 0;
                float px = fwidth(v) + 1e-5;
                float rise = sqrt(saturate(s / 0.07)), d = -1, mid, core;
                int k = (int)(i.k.y + 0.5) * 4;
                float3 lead = _Tones[k + 1].rgb;
                if (k == 0) {
                    // 普通：一笔飞白。中间一道实的，两边甩出细条，尾巴分叉
                    float w = 0.6 * rise * pow(1 - s, 0.7) * (0.86 + 0.28 * Wave(m * 1.7 + seed));
                    d = min(w - a, (0.45 + 0.6 * Wave(v * 5 + seed * 3) - s) * 3);
                    d = max(d, 0.09 * sin(3.14 * saturate((s - 0.05 - side * 0.1) / 0.42)) - abs(a - 0.8));
                    mid = 0.5 * w - a; core = 0.24 * w * saturate(1.6 - s * 2.4) - a;
                } else if (k == 4) {
                    // 火：两边的火舌往后卷，一直在跑
                    float x = -m * 0.46 - _Pulse * 4.4 + side * 1.1 + seed + a * 0.55, q = frac(x);
                    float w = (0.28 + (0.3 + 0.45 * Hash(floor(x) + side)) * q * q * (1.5 - 0.5 * q)) * rise * pow(1 - s, 0.5);
                    d = w - a - 0.5 * saturate(s * 1.5 - 0.5) * Wave(m * 3 + _Pulse * 11 + v * 2);
                    mid = 0.62 * w - a - 0.02; core = 0.32 * w * saturate(1.7 - s * 2) - a;
                } else if (k == 8) {
                    // 雷：折线，一秒换二十几个样子；旁边断断续续一根细的
                    float step = floor(frac(_Pulse * 0.375) * 64) * 3 + seed, x = m / 0.62, n = floor(x), f = x - n, open = smoothstep(0, 0.12, s);
                    float c1 = lerp(Hash(n + step) - 0.5, Hash(n + 1 + step) - 0.5, f) * 1.15 * open;
                    float c2 = lerp(Hash(n + step + 41) - 0.5, Hash(n + 1 + step + 41) - 0.5, f) * 1.7 * open;
                    float d1 = 0.34 * (1 - s * 0.6) * rise - abs(v - c1) * 0.85;
                    float d2 = Hash(n + step + 80) > 0.4 ? 0.17 * (1 - s * 0.6) - abs(v - c2) * 0.85 : -1;
                    d = max(d1, d2);
                    d = min(d, (1 - s) * 0.6);
                    mid = d - 0.06; core = d1 - 0.2;
                } else if (k == 12) {
                    // 樱花：两条细的绕着球路拧
                    float w = 0.52 * smoothstep(0, 0.16, s), turn = m * 2.1 + seed;
                    float d1 = 0.25 * rise * pow(1 - s, 0.4) - abs(v - sin(turn) * w), d2 = 0.25 * rise * pow(1 - s, 0.4) - abs(v + sin(turn) * w);
                    d = max(d1, d2);
                    mid = cos(turn) > 0 ? d1 - 0.02 : (d1 > d2 ? -1 : d2 - 0.02); core = -1;
                } else if (k == 16) {
                    // 冰：一节一节的棱，尖朝后；尾巴碎成一块一块
                    float x = m / 1.25 + side - a * 0.4, q = 1 - frac(x), n = Hash(floor(x) + seed);
                    float w = (0.24 + (0.35 + 0.4 * n) * q) * rise * pow(1 - s, 0.3);
                    d = min(w - a, (abs(frac(m / 0.7 + v * 0.35) - 0.5) + 0.05 - max(0, s - 0.4) * 0.95) * 0.9);
                    mid = v > 0.1 * w ? 0.9 * w - a : -1; core = 0.13 * w - abs(v - 0.34 * w);
                } else if (k == 20) {
                    // 墨：粗细不匀的一笔，后面断成墨点
                    float w = (0.3 + 0.55 * Wave(m * 1.5 + side * 7 + seed)) * rise * pow(1 - s, 0.3);
                    d = w - a - 0.85 * smoothstep(0.3, 1, s) * Wave(m * 3.4 + seed);
                    mid = 0.11 * w - abs(v - 0.34 * w); core = -1;
                    lead = _Tones[k + 1].rgb;
                } else {
                    // 星星：三条颜色，长短不一
                    float q = v + 0.1 * sin(m * 2.4 - _Pulse * 9), b = floor((q + 0.63) / 0.42), wide = 0.63 * rise;
                    float end = b < 0.5 ? 0.66 : b < 1.5 ? 1 : 0.8;
                    d = min(wide - abs(q), (end - s) * 9);
                    d = min(d, max(abs(abs(q) - 0.21), 0.0) + _HazeRange.z * 1.2 * px);
                    lead = b < 0.5 ? _Tones[k + 1].rgb : b < 1.5 ? _Tones[k + 2].rgb : _Tones[28].rgb;
                    mid = -1; core = 0.05 - abs(q) - s * 0.08;
                }
                d = min(d, Clear(i) * px);
                float ink = min(_HazeRange.z * 1.9 * px, 0.2) * (1 - 0.6 * s);
                float body = saturate(d / px + 0.5), fill = saturate((d - ink) / px + 0.5);
                float3 tone = lerp(lead, _Tones[k + 2].rgb, saturate(mid / px + 0.5));
                tone = lerp(tone, _Tones[k + 3].rgb, saturate(core / px + 0.5));
                tone = lerp(_Tones[k].rgb, tone, fill);
                return float4(tone, 1) * body;
            }
            float4 frag(Mid i) : SV_Target {
                if (i.k.x > 39.5) return Ribbon(i);
                if (i.k.x > 19.5) return Shape(i);
                float4 c = i.c;
                float2 p = i.u * 2 - 1;
                float r = length(p), e = fwidth(r) * 1.2 + 0.001;
                float4 t = _Sheet.Sample(sampler_trilinear_clamp, float3(i.u, min(i.k.x, 15)));
                if (i.k.x < 15.5) {
                    // 贴图是预乘的（sRGB 里乘的），先还原
                    float3 rgb = ToLinear(saturate(t.rgb / max(t.a, 1e-3)));
                    c = float4(Neutral(rgb * c.rgb), t.a * c.a);
                    // w = 1：叠加着画
                    return float4(c.rgb * c.a, c.a * (1 - i.k.y));
                }
                if (i.k.x < 16.5) return float4(c.rgb * c.a, c.a * (1 - i.k.y));
                if (i.k.x < 17.5) { float a = smoothstep(0.86, 0.9, i.u.y) * 0.9 + i.u.y * i.u.y * 0.34; return float4(c.rgb, 1) * a * c.a; }
                if (i.k.x < 18.5) {
                    const float H = 1.95;
                    float full = floor(i.k.y) / 1000, ghost = frac(i.k.y);
                    float a = atan2(p.x, -p.y);
                    float ink = smoothstep(0.70 - e, 0.70 + e, r) * (1 - smoothstep(0.985 - e, 0.985 + e, r)) * (1 - smoothstep(H - 0.01, H + 0.02, abs(a)));
                    float bar = smoothstep(0.765 - e, 0.765 + e, r) * (1 - smoothstep(0.92 - e, 0.92 + e, r)) * (1 - smoothstep(H - 0.10, H - 0.07, abs(a)));
                    float at = (a + H - 0.08) / (2 * H - 0.16);
                    float3 tone = at < full ? c.rgb : at < ghost ? 1 : float3(0.16, 0.14, 0.12);
                    return float4(lerp(float3(0.009, 0.007, 0.005), tone, bar), 1) * ink * c.a;
                }
                return float4(Neutral(c.rgb), 1) * smoothstep(0.8 - e, 0.8 + e, r) * (1 - smoothstep(1 - 2 * e, 1, r)) * c.a;
            }
            ENDHLSL
        }
    }
}
