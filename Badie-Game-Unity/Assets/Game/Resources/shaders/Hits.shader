// 雷、樱花、冰、星星、泼墨和普通杀球。网格在 Hits.cs 里铺，这里只管每一片的剪影和颜色。
// 同一片会画好几遍，一遍一层颜色，从外到里。颜色都是网页上看到的数（显示器的亮度），先换算再叠，和 Fire.shader 一样
Shader "Badie/Hits" {
    SubShader {
        Tags { "Queue" = "Transparent" }
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Off ZWrite Off ZTest LEqual Blend One OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 4.5
            #include "Court.hlsl"
            float4 _HitBall; // 球在哪、周围空出多少米
            // 每套四个颜色，从外到里。最外一层是深色，当轮廓用，不另外勾黑线
            static const float3 HitTones[28] = {
                float3(0.950, 0.180, 0.470), float3(1.000, 0.790, 0.130), float3(1.000, 0.950, 0.640), float3(1, 1, 1),             // 普通：品红的边、黄
                float3(0.300, 0.110, 0.850), float3(1.000, 0.780, 0.050), float3(1.000, 0.930, 0.300), float3(1, 1, 0.86),           // 雷：紫、明黄
                float3(0.788, 0.145, 0.420), float3(1.000, 0.525, 0.706), float3(1.000, 0.812, 0.878), float3(1.000, 0.953, 0.690), // 樱花：玫红、粉
                float3(0.122, 0.337, 0.741), float3(0.384, 0.769, 1.000), float3(0.824, 0.957, 1.000), float3(1, 1, 1),             // 冰：深蓝、天蓝
                float3(0.227, 0.110, 0.549), float3(1.000, 0.310, 0.690), float3(1.000, 0.890, 0.431), float3(1, 1, 1),             // 星星：紫、品红、黄
                float3(0.020, 0.180, 0.200), float3(0.060, 0.800, 0.610), float3(0.480, 0.970, 0.780), float3(1, 1, 1),             // 墨：玉色的，深青的边
                float3(1, 0.98, 0.9), float3(1, 0.98, 0.9), float3(1, 0.98, 0.9), float3(1, 0.98, 0.9)                              // 定住那一下
            };
            // a：x 顺着多远、y 横着（−1 到 1）、多长（都拿半宽当 1）、什么形状；b：第几个颜色、各形状自己要的一个数、烂掉多少、每片不一样的数
            struct In { float3 p : POSITION; float4 a : TEXCOORD0; float4 b : TEXCOORD1; };
            struct Mid {
                float4 at : SV_POSITION;
                float2 p : TEXCOORD0;
                float3 q : TEXCOORD1;
                nointerpolation float4 k : TEXCOORD2; // 多长、什么形状、第几层、各形状自己要的一个数
                nointerpolation float2 g : TEXCOORD3; // 烂掉多少、每片不一样的数
                nointerpolation float3 tone : TEXCOORD4;
                nointerpolation float3 ball : TEXCOORD5;
            };
            Mid vert(In i) {
                Mid o;
                o.at = mul(unity_MatrixVP, float4(i.p, 1));
                o.p = i.a.xy;
                o.q = o.at.xyw;
                int n = (int)(i.b.x + 0.5);
                o.k = float4(i.a.z, i.a.w, (float)(n & 3), i.b.y);
                o.g = i.b.zw;
                // 映光用第二个颜色
                o.tone = ToLinear(HitTones[i.a.w > 7.5 && i.a.w < 8.5 ? n + 1 : n]);
                float4 b = mul(unity_MatrixVP, float4(_HitBall.xyz, 1));
                o.ball = _HitBall.w > 0 && b.w > 0.05 ? float3(b.xy / b.w, _HitBall.w * abs(glstate_matrix_projection[1][1]) / b.w * 0.5 * _Paper.y) : float3(9, 9, -1e4);
                return o;
            }

            /// 离球周围那个洞的边还有几个像素
            float HitClear(Mid i) { return length((i.q.xy / i.q.z - i.ball.xy) * 0.5 * _Paper.xy) - i.ball.z; }
            float HitHash(float n) { return frac(sin(n * 127.1) * 43758.5453); }
            float HitWave(float x) { float k = floor(x), f = x - k; f = f * f * (3 - 2 * f); return lerp(HitHash(k), HitHash(k + 1), f); }

            // 下面每个形状都给四个数：离四层颜色各自的边多远，里面是正的

            /// 一笔：两头尖，肚子靠根上，一边厚一边薄。more：0 是往里收的尖刺，1 是鼓的
            float4 HitKite(float2 p, float len, float more, float salt) {
                float u = p.x / len, c = 0.24 + 0.14 * salt;
                float w = saturate(min(u / c, (1 - u) / (1 - c)));
                w = lerp(w * w, w * (2 - w), more);
                return min(w - p.y, 0.62 * w + p.y) - float4(0, 0.15, 0.38, 0.6);
            }

            /// 冰：直边，上面一面受光。more：0 整根，1 只剩前半截，2 只剩后半截，断口正好对得上
            float4 HitShard(float2 p, float len, float more) {
                float u = p.x / len;
                float top = saturate(min(u / 0.34, (1 - u) / 0.66)), low = 0.78 * saturate(min(u / 0.62, (1 - u) / 0.38));
                float d = min(top - p.y, low + p.y);
                float cut = (p.x - 0.5 * len - 0.6 * p.y) * 0.857;
                if (more > 0.5) d = min(d, more > 1.5 ? -cut : cut);
                return float4(d, d - 0.13, min(d - 0.2, p.y), min(d - 0.24, 0.08 - abs(p.y - 0.5 * top)));
            }

            /// 花瓣：根上窄，头上有个缺口，下面一条是暗的，中间一道筋
            float4 HitLeaf(float2 p, float len) {
                float u = saturate(p.x / len), a = abs(p.y);
                float w = pow(max(sin(3.1416 * pow(u, 1.45)), 1e-4), 0.75);
                float d = min(w - a, (0.84 * len + 0.9 * a - p.x) * 0.74);
                return float4(d, d - 0.1, min(d - 0.2, p.y + 0.3), min(d - 0.16, 0.1 * (1 - u / 0.62) - a));
            }

            /// 星星的一个角：空心的，more 是边有多厚；一半亮一半暗，尖上最亮
            float4 HitFang(float2 p, float len, float more) {
                float edge = (1 - p.x / len - abs(p.y)) * len / sqrt(1 + len * len);
                float d = min(min(edge, more - edge), p.x), k = min(more, 0.9) * 0.5;
                return float4(d, d - 0.24 * k, min(d - 0.42 * k, p.y), min(d - 0.5 * k, (p.x - 0.6 * len) * 0.3));
            }

            /// 小五角星，一个角朝前
            float4 HitPip(float2 p) {
                float2 q = p - float2(1, 0);
                float lit = q.y;
                const float2 k1 = float2(0.809017, -0.587785), k2 = float2(-0.809017, -0.587785);
                q = float2(abs(q.y), q.x);
                q -= 2 * max(dot(k1, q), 0) * k1;
                q -= 2 * max(dot(k2, q), 0) * k2;
                q.x = abs(q.x);
                q.y -= 1;
                float2 way = 0.46 * float2(0.587785, 0.809017) - float2(0, 1);
                float h = saturate(dot(q, way) / dot(way, way));
                float d = -length(q - way * h) * sign(q.y * way.x - q.x * way.y);
                return float4(d, d - 0.08, min(d - 0.14, lit), d - 0.3);
            }

            /// 墨点：头圆尾尖，下面一道反光，头上一点亮
            float4 HitDrop(float2 p, float len) {
                float u = saturate(p.x / (len - 1));
                float d = p.x > len - 1 ? 1 - length(p - float2(len - 1, 0)) : lerp(0.34, 1, u * u * u) * saturate(u * 6) - abs(p.y);
                return float4(d, d - 0.17, min(d - 0.3, -p.y - 0.15), min(d - 0.2, 0.2 - length(p - float2(len - 0.9, 0.38))));
            }

            /// 一摊墨：边上鼓几个包；烂的时候从里面偏一点的地方往外空
            float4 HitSplat(float2 p, float gone, float salt) {
                float2 q = p - float2(1, 0);
                float a = atan2(q.y, q.x + 1e-5);
                float edge = 0.72 + 0.13 * sin(a * 3 + salt) + 0.1 * sin(a * 5 - salt * 2.3) + 0.05 * sin(a * 9 + salt * 4);
                float d = edge - length(q);
                if (gone > 0.001) d = min(d, length(q - 0.12 * float2(cos(salt), sin(salt))) - gone * (0.98 + 0.12 * sin(a * 4 + salt)));
                return float4(d, d - 0.13, min(d - 0.24, -q.y - 0.22), min(d - 0.2, 0.09 - length((q - float2(-0.1, 0.36)) * float2(0.5, 1))));
            }

            /// 一条带子：x 是 0 到 1，从起笔到收笔。more：收笔有多干；烂的时候整条裂成细丝
            float4 HitBrush(float2 p, float more, float gone, float salt) {
                float dry = HitWave(p.y * 4.2 + salt) + 1 - saturate(p.x * 1.2 - 0.3) * more - gone * 2;
                return min(1 - abs(p.y), dry * 0.9) - float4(0, 0.26, 0.55, 0.78);
            }

            float2 HitWay(float a) { return float2(cos(a), sin(a)); }
            /// 一整块炸开的尖角，第一个角正对着球飞的方向。more：整数是几个角，小数是长短多乱（0 是端正的一颗）；
            /// 烂的时候从中间往外空，空出来的那块也是尖的，剩一圈再断成一截一截
            float4 HitNova(float2 p, float more, float gone, float salt) {
                float2 q = p - float2(1, 0);
                float n = floor(more), wild = frac(more) * 1.02, wedge = 6.28319 / n;
                float a = atan2(q.y, q.x) / wedge, k = round(a), side = a > k ? 1 : -1;
                float tip = k - n * floor(k / n), dip = side > 0 ? k : k - 1;
                dip -= n * floor(dip / n);
                float ta = (k + wild * (HitHash(tip + salt) - 0.5) * 0.7) * wedge, da = (k + side * 0.5) * wedge;
                float lean = saturate(wild * 3);
                float h = (1 - wild * 0.7 * HitHash(tip + salt + 7) * (tip < 0.5 ? 0 : 1)) * lerp(1, 0.76 + 0.24 * cos(ta), lean);
                float v = lerp(0.5, 0.56 - 0.12 * HitHash(dip + salt + 19), lean) * lerp(1, 0.85 + 0.15 * cos(da), lean);
                float2 T = HitWay(ta) * h, V = HitWay(da) * v, e = normalize(T - V);
                float turn = V.x * e.y - V.y * e.x > 0 ? 1 : -1;
                float d = turn * ((q.x - V.x) * e.y - (q.y - V.y) * e.x) * -1;
                float m = gone * (1 + lean * 0.35 * (HitHash(tip + salt + 31) - 0.3));
                float hole = turn * ((q.x - m * V.x) * e.y - (q.y - m * V.y) * e.x);
                if (gone > 0.001) d = min(d, hole);
                // 端正的那种：每个角一半亮一半暗，像折出来的
                float fold = lean > 0.5 ? 1 : (q.y * cos(k * wedge) - q.x * sin(k * wedge));
                return float4(d, d - 0.045, lean > 0.5 ? d - 0.12 : min(d - 0.1, fold), lean > 0.5 ? d - 0.2 : min(d - 0.19, fold));
            }

            float4 frag(Mid i) : SV_Target {
                float2 p = i.p;
                float len = i.k.x, what = i.k.y, layer = i.k.z, more = i.k.w;
                float px = max(length(float2(ddx(p.x), ddy(p.x))), length(float2(ddx(p.y), ddy(p.y)))) + 1e-5;
                if (what > 7.5 && what < 8.5) {
                    // 只加亮，不盖东西
                    float r = saturate(1 - length(p - float2(1, 0)));
                    return float4(i.tone * (r * r * more), 0);
                }
                float4 s;
                if (what < 0.5) s = HitKite(p, len, more, i.g.y);
                else if (what < 1.5) s = HitShard(p, len, more);
                else if (what < 2.5) s = HitLeaf(p, len);
                else if (what < 3.5) s = HitFang(p, len, more);
                else if (what < 4.5) s = HitPip(p);
                else if (what < 5.5) s = HitDrop(p, len);
                else if (what < 6.5) s = HitSplat(p, i.g.x, i.g.y);
                else if (what > 8.5) s = HitNova(p, more, i.g.x, i.g.y);
                else s = HitBrush(p, more, i.g.x, i.g.y);
                float d = layer < 0.5 ? s.x : layer < 1.5 ? s.y : layer < 2.5 ? s.z : s.w;
                // 换成离边几个像素：边是硬的，只软一个像素
                float g = clamp(length(float2(ddx(d), ddy(d))), px, px * 4);
                // 球周围空一个洞，越里面的颜色退得越多，洞边也有一圈深色
                float a = saturate(min(d / g, HitClear(i) - layer * 1.5 * _HazeRange.z));
                return float4(i.tone * a, a);
            }
            ENDHLSL
        }
    }
}
