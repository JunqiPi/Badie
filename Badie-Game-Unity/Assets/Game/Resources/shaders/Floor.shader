// 地胶：线条按真实尺寸算，离多近都清楚，远了也不闪
Shader "Badie/Floor" {
    Properties { _Word ("badie", 2D) = "black" {} }
    SubShader {
        Pass {
            Tags { "LightMode" = "Court" }
            // 不记深度：鞋底那一圈描边是往外推出去的，记了会被地板吃掉。所以要排在别的后面画（Hall.cs）
            ZWrite Off
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 4.5
            #include "Court.hlsl"
            Texture2D _Word; SamplerState sampler_linear_clamp;
            Texture2D _Mirror;
            float _Glass;
            float _Flip; // 直接画到屏幕上时，画布和屏幕上下是反的
            // 换场地（Hall.cs 的 Lay）。_CourtMat.a 是 0 就是原来的霓虹馆，走原来的颜色
            float4 _CourtMat, _CourtApron, _CourtGround, _CourtLine, _CourtLamp;
            float _CourtFloor; // 0 地胶，1 木地板，2 带碎点的塑胶
            float4 _CourtRoom; // 房子：半宽、半长、灯多高、旁边那片场隔多远（0 = 只有一片）
            struct Mid { float4 at : SV_POSITION; float3 p : TEXCOORD0; float z : TEXCOORD1; };
            Mid vert(float3 p : POSITION) {
                Mid o;
                o.p = mul(unity_ObjectToWorld, float4(p, 1)).xyz;
                o.at = mul(unity_MatrixVP, float4(o.p, 1));
                o.z = o.at.w;
                return o;
            }
            float Band(float c, float a, float b, float w) { return saturate((min(b, c + w * 0.5) - max(a, c - w * 0.5)) / w); }
            float RoundBox(float2 p, float2 b, float r) { float2 q = abs(p) - b + r; return length(max(q, 0)) + min(max(q.x, q.y), 0) - r; }
            /// 灯带在地上的倒影：把视线照镜子一样弹出去，看打到四面挡板的哪个高度。和网页一样按 z 朝自己算
            float3 Strips(float3 p, float3 seen, float scuff, float onHall) {
                p.z = -p.z; seen.z = -seen.z;
                float3 pink = float3(1, 0.10, 0.62), cyan = float3(0.06, 0.80, 1), off = float3(-seen.x, seen.y, -seen.z), a = abs(p), shine = 0;
                float rough = 0.75 + 0.5 * Noise(p.xz * float2(9, 2.5)) + 0.4 * scuff;
                float run = (off.z < 0 ? -9.7 - p.z : 9.7 - p.z) / (abs(off.z) < 0.001 ? 0.001 : off.z);
                float3 at = p + off * run;
                float strip = exp(-pow(abs((at.y - 0.86) / (0.16 + 0.055 * run) / rough), 2)) / (1 + run * 0.22);
                shine += lerp(pink, cyan, smoothstep(4.6, 5.6, abs(at.x))) * strip * (1 - smoothstep(5.8, 8.2, abs(at.x))) * step(0, run);
                run = (off.x < 0 ? -6.1 - p.x : 6.1 - p.x) / (abs(off.x) < 0.001 ? 0.001 : off.x);
                at = p + off * run;
                strip = exp(-pow(abs((at.y - 0.86) / (0.16 + 0.07 * run) / rough), 2)) / (1 + run * 0.5);
                shine += lerp(pink, cyan, smoothstep(-0.4, 0.4, sin(at.z * 0.62 + 1))) * strip * (1 - smoothstep(8.6, 10.4, abs(at.z))) * step(0, run);
                shine *= (0.10 + 0.9 * pow(1 - seen.y, 3)) * lerp(0.22, 1.6, onHall);
                // 场边两团灯光落在地上：品红在左右，青在底线外
                float2 q = float2((a.x - 4.5) / 0.85, (abs(a.z - 4.9) - 1.7) / 1.9), r = float2((a.z - 8.2) / 0.8, (a.x - 2.5) / 1.2);
                return shine + (pink * exp(-dot(q, q)) + lerp(float3(0.22, 0.10, 1), pink, 0.7) * exp(-dot(r, r))) * 0.16 * rough;
            }
            float4 frag(Mid i) : SV_Target {
                float2 g = i.p.xz;
                // 一排几片场：把旁边的折回来，画同样的线
                if (_CourtMat.a > 0 && _CourtRoom.w > 0) g.x -= _CourtRoom.w * round(g.x / _CourtRoom.w);
                float2 a = abs(g);
                float wx = max(fwidth(i.p.x), 1e-4), wz = max(fwidth(g.y), 1e-4);
                float3 court = float3(0.030, 0.335, 0.190), apron = float3(0.016, 0.195, 0.125), hall = float3(0.034, 0.028, 0.085);
                if (_Neon > 0) {
                    court = lerp(float3(0.0035, 0.225, 0.330), float3(0.020, 0.085, 0.300), smoothstep(3.2, 7.4, length(g * float2(1.35, 0.92))) * 0.75);
                    apron = hall = float3(0.036, 0.017, 0.178);
                }
                bool plain = _CourtMat.a > 0;
                float wood = step(0.5, _CourtFloor) * step(_CourtFloor, 1.5), speck = step(1.5, _CourtFloor);
                float tile = plain ? 0.15 * (1 - wood) : 0.55;
                if (plain) {
                    court = _CourtMat.rgb;
                    apron = _CourtApron.rgb;
                    hall = _CourtGround.rgb;
                }
                float e = RoundBox(g, float2(4.35, 8.3), 0.12);
                float we = max(fwidth(e), 1e-4);
                bool side = abs(g.x - i.p.x) > 0.1;
                float inX = Band(a.x, -1, 3.05, wx), inZ = Band(a.y, -1, 6.7, wz);
                float3 c = lerp(apron, court, inX * inZ);
                // 外圈一道墨线、一道奶白边，像贴纸的边
                if (_Neon < 1) {
                    c = lerp(float3(0.88, 0.84, 0.76), c, saturate(0.5 - (e + 0.07) / we));
                    c = lerp(float3(0.010, 0.008, 0.006), c, saturate(0.5 - e / we));
                }
                float3 far = lerp(hall, hall * 1.5, step(0.5, frac(floor(g.x / 0.9) * 0.5 + floor(g.y / 0.9) * 0.5)) * tile);
                c = lerp(far, c, saturate(0.5 - (e - 0.055) / we));
                // 场地线：全部 4 厘米宽
                float ink = max(Band(a.x, 3.01, 3.05, wx), Band(a.x, 2.55, 2.59, wx)) * inZ;
                ink = max(ink, Band(a.x, -0.02, 0.02, wx) * Band(a.y, 1.98, 6.7, wz));
                ink = max(ink, max(max(Band(a.y, 6.66, 6.7, wz), Band(a.y, 5.90, 5.94, wz)), Band(a.y, 1.98, 2.02, wz)) * inX);
                // 每边两处字，都朝着镜头这一头
                float2 uv = float2((a.x - 1.3) / 1.5 * sign(g.x) + 0.5, 0.5 + (g.y - 4.6 * sign(g.y)) / 0.47);
                float mark = all(uv > 0) && all(uv < 1) ? _Word.SampleGrad(sampler_linear_clamp, uv, ddx(g) / float2(1.5, 0.47), ddy(g) / float2(1.5, 0.47)).r : 0;
                float rub = Noise(g * 3.1) * 0.6 + Noise(g * 11) * 0.4;
                float scuff = Noise(float2(g.x * 90 + Noise(g * 4) * 6, g.y * 5)) * Noise(g * 2.3);
                c *= 0.95 + 0.1 * rub;
                // 地胶一卷一卷铺的，接缝很淡
                float seam = Band(abs(frac(g.x / 1.45 + 0.5) - 0.5) * 1.45, -1, 0.004, wx);
                c *= 1 - 0.1 * seam * saturate(0.012 / wx) * (1 - wood);
                // 木地板：顺着长边一条一条铺，深浅不一。远了缝和木纹一起淡掉，不闪
                if (wood > 0) {
                    float row = floor(g.x / 0.14), cut = g.y / 2.2 + frac(row * 0.37), fine = saturate(1.6 - wx / 0.05);
                    float tone = frac(sin(dot(float2(row, floor(cut)), float2(12.99, 78.23))) * 43758.5);
                    float gap = max(Band(abs(frac(g.x / 0.14 + 0.5) - 0.5) * 0.14, -1, 0.002, wx), Band(abs(frac(cut + 0.5) - 0.5) * 2.2, -1, 0.002, wz));
                    float vein = Noise(float2(g.x * 60, g.y * 2.5 + tone * 9)) - 0.5;
                    c *= 1 + (tone - 0.5) * 0.22 * fine + vein * 0.14 * saturate(0.006 / wx);
                    c *= 1 - 0.35 * gap * fine;
                }
                // 塑胶地面：细碎的点，远了也淡掉
                if (speck > 0) c *= 1 + (Noise(g * 70) - 0.5) * 0.3 * saturate(0.008 / max(wx, wz));
                // 灯最亮的地方在中场，四角自然暗下去
                c *= 1.1 - 0.26 * smoothstep(1.5, 9.5, length(g * float2(1.5, 1)));
                // 挡板、网柱脚压在地上的暗影
                float wall = min(abs(a.x - 6.1), abs(a.y - 9.7));
                if (!plain) c *= 1 - 0.55 * exp(-wall * wall * 7) * step(a.x, 6.6) * step(a.y, 10.2);
                if (!side) c *= 1 - 0.5 * exp(-dot(max(abs(float2(a.x - 3.34, g.y)) - float2(0.31, 0.17), 0), 9));
                // 体育馆的地上还画着篮球的线：圆圈、三分线、罚球区，淡一点，进了场内更淡
                if (wood > 0) {
                    float2 q = float2(g.x, a.y - 11.4);
                    float ww = max(wx, wz), r = length(q), ball = Band(abs(length(g) - 1.8), -1, 0.03, ww);
                    ball = max(ball, Band(abs(r - 6.2), -1, 0.03, ww));
                    float2 key = abs(q) - float2(2.45, 5.8);
                    ball = max(ball, Band(abs(max(key.x, key.y)), -1, 0.03, ww));
                    c = lerp(c, float3(0.80, 0.12, 0.05), ball * lerp(0.75, 0.22, inX * inZ));
                }
                // 普通场地换线的颜色，地上不印字
                float3 chalk = float3(0.92, 0.92, 0.92);
                if (plain) chalk *= _CourtLine.rgb;
                c = lerp(c, chalk, max(ink * (0.95 - 0.1 * rub), mark * (plain ? 0 : 0.88)));

                float3 n = float3(0, 1, 0), v = normalize(_WorldSpaceCameraPos - i.p);
                float sun = Lit(i.p, n);
                // 木地板上过漆，亮一点；普通地胶比霓虹馆的哑
                float coarse = plain ? (wood > 0 ? -0.1 : 0.12) : 0;
                float rough = saturate(0.36 + 0.16 * Noise(g * 6) + 0.2 * scuff + smoothstep(8, 11, length(g)) * 0.3 + coarse);
                float3 o = Matte(c, n, sun) + SUN * Shine(n, v, rough) * sun;
                // 地胶上的灯影：顺着反射方向找到屋顶那两排灯，边缘被地胶的纹理揉开
                float2 up = g - v.xz * (12.2 / max(v.y, 0.02));
                float grain = 0.75 + 0.5 * Noise(g * 26) + 0.8 * scuff;
                float spread = 0.85 + 0.6 * grain;
                float dx = abs(up.x) - 6.6;
                float glow = exp(-dx * dx / (spread * spread)) * smoothstep(13.6, 11.4, abs(up.y));
                float dz = (frac(up.y / 1.75) - 0.5) * 1.75;
                glow *= 0.55 + 0.45 * exp(-dz * dz / 0.4);
                float graze = 0.045 + 0.955 * pow(1 - v.y, 5);
                float3 lamp = lerp(float3(1, 0.96, 0.86) * 1.15, float3(1, 0.16, 0.70) * 0.9, _Neon);
                if (plain) lamp = _CourtLamp.rgb * (wood > 0 ? 1.15 : 0.6);
                o += lamp * glow * graze * (1 - 0.35 * rub);
                if (_Neon > 0 && !plain) o += Strips(i.p, v, scuff, 1 - inX * inZ);
                // 人和球在地上的倒影：越贴地越清楚，被地胶的纹理揉开一点
                if (_Glass > 0) {
                    float2 q = i.at.xy * _Paper.zw;
                    q.y = lerp(q.y, 1 - q.y, _Flip);
                    q += (float2(scuff, Noise(g * 40)) - 0.4) * 0.006;
                    float4 m = _Mirror.SampleLevel(sampler_linear_clamp, q, 0);
                    o = lerp(o, m.rgb / max(m.a, 1e-3), m.a * _Glass * (0.10 + 0.9 * graze) * (1 - 0.5 * scuff));
                }
                o *= Pool(float3(g.x, i.p.yz), 0.6);
                return float4(Fog(Neutral(o), i.z), 1);
            }
            ENDHLSL
        }
    }
}
