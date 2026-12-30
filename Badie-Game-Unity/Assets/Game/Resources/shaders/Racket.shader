// 球拍：点上写着是第几号颜色（拍框、第二色、深色、亮银、手胶、第三色、发亮的），换拍子换颜色表、花纹、漆面。
// 花纹全是在这里算的：h 从三通到拍头顶 0–1，v 从拍框里沿到外沿 0–1，q 是 h 换成“几个拍框那么宽”，铺出来的格子不会拉长。
// 穿线机的几样东西也用它：没有第三套坐标，走最后那条平涂
Shader "Badie/Racket" {
    HLSLINCLUDE
    #pragma target 4.5
    #include "Court.hlsl"
    CBUFFER_START(UnityPerMaterial)
    float4 _Colors[7];
    float4 _Shade; // 0、1 号颜色的暗面乘多少；a 是 0 就和别的一样
    float4 _Look;  // 第几种花纹，第几种漆面（0 亮 1 哑光 2 金属 3 珠光），会不会动（0 不动 1 会亮 2 还扫一道光），半圈有多少个拍框宽
    float4 _More;  // 中杆上印不印花纹，花纹流得多快
    CBUFFER_END
    float4 _Time; // Unity 自己填的钟，y 是秒
    struct In { float3 p : POSITION; float3 n : NORMAL; float2 u : TEXCOORD0; float3 r : TEXCOORD1; float4 k : TEXCOORD2; }; // r：黑边往哪推，没有就照法线
    ENDHLSL
    SubShader {
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Back
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #define A _Colors[0].rgb
            #define B _Colors[1].rgb
            #define C _Colors[5].rgb
            #define G _Colors[6].rgb
            struct Mid { float4 at : SV_POSITION; float3 p : TEXCOORD0; float3 n : TEXCOORD1; nointerpolation float4 c : COLOR; nointerpolation float3 s : TEXCOORD3; float z : TEXCOORD2; float2 k : TEXCOORD4; nointerpolation float3 part : TEXCOORD5; };
            Mid vert(In i) {
                Mid o;
                o.p = mul(unity_ObjectToWorld, float4(i.p, 1)).xyz;
                o.n = normalize(mul((float3x3)unity_ObjectToWorld, i.n));
                o.c = _Colors[(int)(i.u.x + 0.5)];
                o.s = _Shade.a > 0 && i.u.x < 1.5 ? _Shade.rgb : float3(0.3231, 0.2747, 0.4793);
                o.at = mul(unity_MatrixVP, float4(o.p, 1));
                o.z = o.at.w;
                o.k = i.k.xy;
                o.part = float3(i.k.zw, i.u.x);
                return o;
            }

            float On(float d) { return saturate(d / max(fwidth(d), 1e-5) + 0.5); }
            float Wave(float x) { return abs(frac(x) - 0.5) * 4 - 1; }
            /// 从 a 到 b 的一段
            float Span(float x, float a, float b) { return On(min(x - a, b - x)); }

            void Print(int kind, float h, float side, float v, inout float3 c, inout float lamp) {
                float q = h * _Look.w, t = _Time.y * _More.y;
                if (kind == 0) c = lerp(A, B, max(Span(h, 0.18, 0.38), On(h - 0.845)));
                else if (kind == 1) { // 长枪：从下往上越来越细，顶上迎着来一道
                    float x = h + (v - 0.5) * 0.03;
                    c = lerp(c, B, On(min(0.62 * (1 - saturate((x - 0.13) / 0.5)) - abs(v - 0.62), x - 0.13)));
                    c = lerp(c, C, On(min(0.5 * saturate((x - 0.62) / 0.3) - abs(v - 0.4), 1.2 - x)));
                }
                else if (kind == 2) { // 左右两色，接缝斜着切
                    float x = (h > 0.5 ? side * (1 - h) : side * h) + (v - 0.5) * 0.05;
                    c = lerp(A, lerp(C, B, On(side)), On(abs(x) - 0.05));
                    c = lerp(c, A, max(Span(h + side * (v - 0.5) * 0.05, 0.44, 0.47), Span(h + side * (v - 0.5) * 0.05, 0.5, 0.512)));
                }
                else if (kind == 3) { // 越来越短的斜杠
                    float x = h + (v - 0.5) * 0.05;
                    c = lerp(c, B, max(max(Span(x, 0.14, 0.3), Span(x, 0.34, 0.43)), max(Span(x, 0.465, 0.515), Span(x, 0.545, 0.57))));
                    c = lerp(c, C, max(On(x - 0.93), Span(x, 0.87, 0.9)));
                }
                else if (kind == 4) { // 糖果的斜条
                    float x = q * 0.42 + v * 0.55;
                    c = lerp(c, B, On(abs(frac(x) - 0.5) - 0.27));
                }
                else if (kind == 5) { // 砖
                    float row = floor(v * 2);
                    float2 f = float2(frac(q * 0.55 + row * 0.5), frac(v * 2));
                    c = lerp(lerp(A, C, step(0.55, Hash(float2(floor(q * 0.55 + row * 0.5), row + side)))), B, 1 - On(min(min(f.x, 1 - f.x) * 1.8, min(f.y, 1 - f.y)) - 0.09));
                }
                else if (kind == 6) { // 鳞：一片压一片，越往上越亮
                    float2 p = float2(q * 1.15, v * 2);
                    float row = floor(p.y);
                    p.x += row * 0.5;
                    float2 f = float2(frac(p.x), frac(p.y) - 0.5);
                    float d = length(float2(f.x * 1.05 - 0.12, f.y * 1.35));
                    float3 deep = lerp(A, C, smoothstep(0.35, 1.05, h + Hash(float2(floor(p.x), row)) * 0.25));
                    c = lerp(deep, B, On(d - 0.68));
                    float run = smoothstep(0.16, 0, abs(frac(h - t * 0.35) - 0.5));
                    c = lerp(c, G, run * On(0.6 - d) * 0.55 * step(1.5, _Look.z));
                    lamp += run * On(d - 0.6) * 0.6 * step(1.5, _Look.z);
                }
                else if (kind == 7) { // 裂纹、电光：一条折线跑到顶
                    float y = Wave(q * 0.17) * 0.2 + Wave(q * 0.43 + 0.3) * 0.12, d = abs(v - 0.52 - y);
                    float run = 0.45 + 0.55 * smoothstep(0.28, 0, abs(frac(h * 1.4 - t * 0.7) - 0.5));
                    c = lerp(c, C, _Look.z > 1.5 ? On(0.27 - d) : max(Span(h, 0.25, 0.41), Span(h, 0.65, 0.77)));
                    c = lerp(c, B, On(0.17 - d));
                    float e = On(0.085 - d);
                    c = lerp(c, G, e);
                    lamp += e * run;
                }
                else if (kind == 8) { // 火：往上窜
                    float n = Noise(float2(q * 0.55 - t * 1.7, v * 2.2 + side * 3)) * 0.75 + Noise(float2(q * 1.3 - t * 2.6, v * 3 + side)) * 0.35;
                    float x = n + (1 - h) * 0.95 - 0.98 - abs(v - 0.45) * 0.35;
                    c = lerp(c, B, On(x));
                    c = lerp(c, C, On(x - 0.2));
                    lamp += On(x - 0.2) * 0.35;
                }
                else if (kind == 9) { // 花瓣
                    float2 p = float2(q * 0.62 + side, v * 1.25);
                    float2 id = floor(p), f = frac(p) - 0.5;
                    float a = Hash(id) * 6.28 + t * 0.12;
                    f = mul(float2x2(cos(a), -sin(a), sin(a), cos(a)), f + (Hash(id + 7) - 0.5) * 0.2);
                    float d = 0.3 - length(float2(f.x, f.y * 1.75 + abs(f.x) * 0.5));
                    c = lerp(c, lerp(B, C, step(0.55, Hash(id + 3))), On(d));
                }
                else if (kind == 10) { // 飞白：一笔从底下刷上去
                    float n = Noise(float2(q * 0.35 + side * 5, v * 9)) * 0.7 + Noise(float2(q * 1.4, v * 16)) * 0.3;
                    c = lerp(c, B, On(n - h * 1.25 + 0.12));
                    c = lerp(c, C, max(Span(v + h * 0.1, 0.8, 0.9) * On(h - 0.42), On(h - 0.93)));
                }
                else if (kind == 11) { // 冰的切面
                    float2 p = float2(q * 0.55, v * 1.3 + 0.2);
                    p.x += p.y * 0.35;
                    float2 id = floor(p), f = frac(p);
                    float k = Hash(id + step(1, f.x + f.y) * 17 + side);
                    c = k < 0.4 ? A : k < 0.68 ? lerp(A, C, 0.75) : k < 0.88 ? lerp(A, B, 0.45) : B;
                    float spark = pow(saturate(sin(t * 1.6 + k * 40)), 12) * step(0.55, k);
                    c = lerp(c, G, spark);
                    lamp += spark * 0.5;
                }
                else if (kind == 12) { // 星云
                    float n = Noise(float2(q * 0.3 - t * 0.35, v * 1.4 + t * 0.12 + side * 4)) * 0.7 + Noise(float2(q * 0.9 + t * 0.2, v * 3)) * 0.35;
                    c = lerp(A, B, smoothstep(0.38, 0.62, n));
                    c = lerp(c, C, smoothstep(0.66, 0.84, n));
                    lamp += smoothstep(0.5, 0.9, n) * 0.25;
                    float2 p = float2(q * 1.1 + side, v * 2.4);
                    float2 id = floor(p), f = frac(p) - 0.5 + (Hash(id) - 0.5) * 0.4;
                    float star = On(0.17 * step(0.62, Hash(id + 5)) * (0.65 + 0.35 * sin(t * 3 + Hash(id) * 40)) - (abs(f.x) + abs(f.y)) * 0.8 - 0.001);
                    c = lerp(c, G, star);
                    lamp += star;
                }
                else if (kind == 13) { // 虎斑：一边一道，尖朝里
                    float x = q * 0.55 + (v - 0.5) * 0.25, w = step(1, frac(x * 0.5) * 2) > 0.5 ? v : 1 - v;
                    c = lerp(c, B, On(0.3 * (1 - w * 0.95) - abs(frac(x) - 0.5)));
                    c = lerp(c, C, On(h - 0.9));
                }
                else if (kind == 14) { // 竹节
                    float x = abs(frac(h * 5 + 0.5) - 0.5);
                    c = lerp(lerp(A, C, 0.35 * step(0.5, v)), A, On(0.4 - x));
                    c = lerp(c, C, On(0.085 - x));
                    c = lerp(c, B, On(0.04 - x));
                }
                else if (kind == 15) { // 镜面小方块，一闪一闪
                    float2 p = float2(q * 1.5, v * 3);
                    float2 id = floor(p), f = frac(p);
                    float k = Hash(id + side * 9), blink = sin(t * 2.2 + k * 60);
                    c = k < 0.45 ? A : k < 0.64 ? lerp(A, B, 0.8) : k < 0.83 ? lerp(A, C, 0.8) : lerp(A, G, 0.7);
                    c *= 0.72 + 0.38 * Hash(id + 11);
                    float hot = step(0.93, blink) * _Look.z;
                    c = lerp(c, 1, hot);
                    lamp += hot * 0.6;
                    c = lerp(c, float3(0.012, 0.009, 0.02), 1 - On(min(min(f.x, 1 - f.x), min(f.y, 1 - f.y)) - 0.07));
                }
                else if (kind == 16) { // 顺着拍框的三道条纹
                    float x = v + 0.03 * sin(h * 9);
                    float stop = On(0.86 - h - v * 0.05);
                    c = lerp(c, B, Span(x, 0.2, 0.42) * stop);
                    c = lerp(c, C, Span(x, 0.52, 0.74) * stop);
                }
            }

            float4 frag(Mid i) : SV_Target {
                float3 n = normalize(i.n), v = normalize(_WorldSpaceCameraPos - i.p), base = i.c.rgb;
                float lamp = 0, shine = i.c.a, nv = saturate(dot(n, v)), h = 0;
                int part = (int)(i.part.x + 0.5);
                bool painted = part == 1 || part == 2 && _More.x > 0.5;
                if (part == 1) {
                    h = 1 - abs(2 * i.k.x - 1);
                    base = A;
                    Print((int)(_Look.x + 0.5), h, i.k.x < 0.5 ? 1 : -1, i.k.y, base, lamp);
                }
                else if (part == 2) {
                    h = 1 - i.k.x;
                    if (_More.x > 0.5) { // 花纹顺着三通流下来，近锥帽那头收成深色
                        base = A;
                        Print((int)(_Look.x + 0.5), h * 0.62, i.k.y > 0.5 ? 1 : -1, i.k.y, base, lamp);
                        float x = i.k.x + (i.k.y - 0.5) * 0.02;
                        base = lerp(base, _Colors[2].rgb, On(x - 0.72));
                        base = lerp(base, B, max(Span(x, 0.72, 0.75), Span(x, 0.79, 0.805)));
                        lamp *= 1 - On(x - 0.72);
                    }
                    else {
                        base = lerp(base, A, Span(i.k.x, 0.3, 0.46));
                        base = lerp(base, _Colors[3].rgb, max(Span(i.k.x, 0.27, 0.292), Span(i.k.x, 0.468, 0.49)));
                    }
                }
                else if (part == 3) { // 装饰：尖上换一个颜色，斜着切
                    int tip = (int)(i.part.y + 0.5);
                    float on = On(i.k.x - 0.6 + (i.k.y - 0.5) * 0.16);
                    base = lerp(base, _Colors[tip].rgb, on);
                    if (tip == 6) lamp += on * (0.35 + 0.3 * sin(_Time.y * 3));
                    painted = true;
                    h = i.k.x;
                }
                else if (part == 4) base *= lerp(0.62, 1, On(abs(frac(i.k.x * 42.97 + i.k.y + 0.25) - 0.5) - 0.07));
                if (i.part.z > 5.5) lamp += 0.55;

                // 近锥帽那截深色的不上金属、珠光
                int skin = part == 2 && i.k.x > 0.71 ? 0 : painted || i.part.z < 1.5 ? (int)(_Look.y + 0.5) : 0;
                if (skin == 1) shine = 0;
                else if (skin == 2) { // 金属：几道硬的明暗带
                    float w = fwidth(nv) + 0.01;
                    base *= lerp(lerp(1.05, 0.5, smoothstep(0.3 - w, 0.3 + w, nv)), lerp(0.92, 1.5, smoothstep(0.9 - w, 0.9 + w, nv)), smoothstep(0.55 - w, 0.55 + w, nv));
                }
                else if (skin == 3) { // 珠光：转一点就换颜色
                    float3 sheen = 0.5 + 0.5 * cos(6.2832 * (nv * 0.8 + h * 0.9 + float3(0, 0.33, 0.67)));
                    base = lerp(base, base * 0.55 + sheen * 0.55, 0.42);
                }
                if (painted && _Look.z > 1.5) { // 一道光从三通扫到顶
                    float d = abs(h + (i.k.y - 0.5) * 0.06 + 0.35 - frac(_Time.y * 0.36) * 2.2);
                    base = lerp(base, 1, 0.75 * On(0.045 - d) + 0.35 * On(0.012 - abs(d - 0.07)));
                }

                float d = dot(n, _Sun) * 0.5 + 0.5, w = fwidth(d) + 0.004, lit = smoothstep(0.52 - w, 0.52 + w, d);
                float3 c = lerp(base * i.s, base, max(lit, saturate(lamp)));
                float rim = 1 - max(0, dot(n, v)), rw = fwidth(rim) + 0.01;
                c += base * 0.35 * smoothstep(0.72 - rw, 0.72 + rw, rim) * step(0, n.y + 0.15) * lit;
                c += shine * smoothstep(0.955, 0.965, max(0, dot(n, normalize(v + _Sun)))) * lit;
                c += base * lamp * 0.8;
                return float4(Fog(c, i.z), 1);
            }
            ENDHLSL
        }
        Pass {
            Tags { "LightMode" = "Ink" }
            Cull Front
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            struct Mid { float4 at : SV_POSITION; float z : TEXCOORD0; };
            Mid vert(In i) {
                Mid o;
                float3 n = normalize(mul((float3x3)unity_ObjectToWorld, dot(i.r, i.r) > 0 ? i.r : i.n));
                o.at = mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(i.p, 1)));
                o.z = o.at.w;
                if (i.u.y <= 0) { o.at = 0; return o; }
                float px = i.u.y * clamp(3.2 / o.at.w, 0.42, 1.7) * _HazeRange.z;
                o.at.xy += normalize(mul((float3x3)unity_MatrixVP, n).xy * _Paper.xy + 1e-6) * px * 2 * _Paper.zw * o.at.w;
                #if UNITY_REVERSED_Z
                o.at.z -= 0.0002 * o.at.w;
                #else
                o.at.z += 0.0004 * o.at.w;
                #endif
                return o;
            }
            float4 frag(Mid i) : SV_Target { return float4(Fog(float3(0.0086, 0.0070, 0.0048), i.z), 1); }
            ENDHLSL
        }
        Pass {
            Tags { "LightMode" = "Cast" }
            ColorMask 0
            Cull Off
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            float4 vert(In i) : SV_POSITION { return mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(i.p, 1))); }
            void frag() {}
            ENDHLSL
        }
    }
}
