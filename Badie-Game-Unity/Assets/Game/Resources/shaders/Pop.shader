// 潮玩人物的画法：平涂，一块底色一块影子，粗黑描边。衣服和鞋是一整块，每个点记着用调色板第几格。
// 贴图坐标 0 = 标准站姿时的位置（网页版的坐标，脸朝 +z）和描边粗细；贴图坐标 1：头 = 点在脸上的哪儿。
// 点上画的四样：y 遮蔽，z 只有头上用（是不是脸），w 泛红，衣服上是调色板第几格。对应网页版的 pop.ts
Shader "Badie/Pop" {
    Properties {
        _Color ("Color", Vector) = (1,1,1,1)
        _Shade ("Shade", Vector) = (0.62,0.37,0.55,1)
        [HideInInspector] _Flip ("Flip", Float) = 1
        _Gloss ("Hair", Float) = 0
        _Rim ("Line inside dark hair", Vector) = (0,0,0,0)
        _Cut ("Where the shadow starts", Float) = 0.42
        [HideInInspector] _Width ("Ink width", Float) = 7.2
    }
    HLSLINCLUDE
    #pragma target 4.5
    #pragma multi_compile_local _PLAIN _SKIN _HEAD _WEAR _HAIR
    #include "Court.hlsl"
    CBUFFER_START(UnityPerMaterial)
    float4 _Color;
    float4 _Shade;
    float4 _PlateColor;
    float4 _Dye;
    float4 _Rim;       // 黑头发里边那道品红；a = 有没有
    float4 _Colours[14];
    float4 _Eye;       // 脸那张图的中心在头上多高、一边多少米
    float _Print, _Flip, _Width, _Gloss, _Cut;
    float4 _LegAt[12];  // 裙子里的两条大腿、两条小腿、两道横着的胯：上头、下头各在哪、多粗
    CBUFFER_END
    struct In { float3 p : POSITION; float3 n : NORMAL; float4 paint : COLOR; float4 r : TEXCOORD0; float2 more : TEXCOORD1; };
    // 球在自己身后的时候，近处那个人淡掉多少。隔几个像素挖掉一个，不用排前后
    float _Ghost;
    void Ghost(float2 px, float z) {
        static const float4x4 B = float4x4(0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5) / 16;
        if (_Ghost > 0 && z < 0) clip(B[(uint)px.x % 4][(uint)px.y % 4] - _Ghost + 0.01);
    }
    // 裙子上的每个点最后都查一次：在腿里就推到腿外面。骨头带着走的布，褶子凹进去的地方免不了插进腿里
    float3 Outside(float3 p, float cloth) {
    #if defined(_WEAR)
        if (cloth > 0.3) for (int k = 0; k < 6; k++) {
            float4 a = _LegAt[k * 2], b = _LegAt[k * 2 + 1];
            float3 l = b.xyz - a.xyz;
            float u = saturate(dot(p - a.xyz, l) / max(dot(l, l), 1e-6));
            float3 d = p - a.xyz - l * u;
            float far = max(length(d), 1e-5);
            p += d / far * max(0, lerp(a.w, b.w, u) + (cloth > 0.8 ? 0.0050 : 0.0015) - far);
        }
    #endif
        return p;
    }
    ENDHLSL
    SubShader {
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Back
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Pattern.hlsl"
            Texture2D _Face, _Plate;
            SamplerState sampler_trilinear_clamp_aniso8;

            struct Mid {
                float4 at : SV_POSITION;
                float3 p : TEXCOORD0;
                float3 n : TEXCOORD1;
                float4 paint : COLOR;
                float z : TEXCOORD2;
            #if defined(_WEAR)
                float3 base : TEXCOORD3;
                float4 r : TEXCOORD4;
            #elif defined(_HEAD)
                float2 face : TEXCOORD3;
                float3 rest : TEXCOORD4;
            #elif defined(_HAIR)
                float3 face : TEXCOORD3;
            #endif
            };
            Mid vert(In i) {
                Mid o;
                o.n = normalize(mul((float3x3)unity_ObjectToWorld, i.n));
                o.p = Outside(mul(unity_ObjectToWorld, float4(i.p, 1)).xyz, i.paint.x);
                o.paint = i.paint;
            #if defined(_WEAR)
                float kind = floor(i.paint.w * 255 + 0.5);
                o.base = _Colours[(int)kind].rgb;
                // 花纹和号码照标准体型的坐标画，换算成旧球衣的尺寸
                o.r = float4(i.r.x * 1.35, (i.r.y - 1.05) * 1.45 + 0.93, i.r.z, kind);
            #elif defined(_HEAD)
                o.face = 0.5 + (i.more - float2(0, _Eye.x)) / _Eye.y;
                o.rest = i.r.xyz;
            #elif defined(_HAIR)
                o.face = float3(0.5 + (i.r.xy - float2(0, _Eye.x)) / _Eye.y, i.r.z);
            #endif
                o.at = mul(unity_MatrixVP, float4(o.p, 1));
                o.z = o.at.w;
            #if defined(_HAIR) || defined(_PLAIN)
                // 发缝那条带子往镜头这边挪 7 毫米，不会被头发的面吃掉一截一截
                if (_Gloss > 0 && i.paint.y < 0.03) {
                    float4 front = mul(unity_MatrixVP, float4(o.p + normalize(_WorldSpaceCameraPos - o.p) * 0.007, 1));
                    o.at.z = front.z / front.w * o.at.w;
                }
            #endif
                return o;
            }

            // 一条干净的边：不管远近都只有一个像素多宽，soft 是最宽能多宽
            float Edge(float x, float soft) { return smoothstep(-0.5, 0.5, x / max(fwidth(x) * 1.4, soft)); }

            float4 frag(Mid i) : SV_Target {
                Ghost(i.at.xy, i.p.z);
                float3 n = normalize(i.n), v = normalize(_WorldSpaceCameraPos - i.p);
            #if defined(_WEAR)
                float3 base = i.base;
                float2 pq = float2(0.25 - _Flip * i.r.x / 0.76, (i.r.y - 1) / 0.38);
                float cloth = i.r.w < 0.5;
                base = lerp(base, _Dye.rgb, Print(i.r.xyz) * cloth);
                float word = _Plate.Sample(sampler_trilinear_clamp_aniso8, pq).r;
                if (cloth > 0 && i.r.z < -0.05 && abs(i.r.x) < 0.185 && pq.y > 0 && pq.y < 1) base = lerp(base, _PlateColor.rgb, word);
            #else
                float3 base = _Color.rgb;
            #endif
                float3 shade = _Shade.rgb;
                // 平涂：一块底色、一块影子，交界是一刀切的一条线。没有渐变，没有高光，没有边缘的光
                float light = dot(n, _Sun) * 0.5 + 0.5;
                float lit = Edge(light - _Cut, 0.006);
                // 挨得很紧的缝里也算影子（领口、腋下、裤裆），同一个颜色，边一样齐
                lit *= Edge(i.paint.y - 0.16, 0.02);
            #if defined(_HAIR) || defined(_PLAIN)
                // 发缝：带子上的遮蔽写的是 0，就是一笔墨线
                float seam = _Gloss > 0 && i.paint.y < 0.03 ? 1 : 0;
                if (_Gloss > 0) lit = Edge(light - _Cut, 0.006);
            #endif
                // 影子：同一个颜色更浓更深一档，往品红里偏一点，不发灰
                float3 c = lerp(pow(max(base, 0), 1.3) * shade, base, lit);
            #if defined(_HAIR) || defined(_PLAIN)
                // 黑头发贴着墨线里边一道品红，也是齐边的：不然一整团黑，看不出是几块
                float2 s = mul((float3x3)unity_MatrixV, n).xy;
                c = lerp(c, _Rim.rgb, Edge(0.42 - dot(n, normalize(_WorldSpaceCameraPos - i.p)), 0.01) * Edge(s.y - 0.12, 0.02) * _Rim.a * (1 - seam));
                c = lerp(c, BLACK, seam);
            #endif
            #if defined(_HEAD)
                // 五官自己不分明暗，在暗处也看得清
                float4 f = _Face.Sample(sampler_trilinear_clamp_aniso8, i.face);
                // 眼皮、下唇：拿五官那张图错开几毫米再取一次，眨眼、张嘴都跟着走。先画在皮肤上，五官再盖上去
                float2 spot = (i.face - 0.5) * _Eye.y + float2(0, _Eye.x);
                float below = _Face.Sample(sampler_trilinear_clamp_aniso8, i.face - float2(0, 0.0075 / _Eye.y)).a;
                float above = _Face.Sample(sampler_trilinear_clamp_aniso8, i.face + float2(0, 0.0055 / _Eye.y)).a;
                float lid = smoothstep(0.35, 0.75, below) * (1 - smoothstep(0.058, 0.074, abs(abs(spot.x) - 0.089)));
                lid *= smoothstep(1.610, 1.620, spot.y) * (1 - smoothstep(1.662, 1.674, spot.y));
                float lip = smoothstep(0.35, 0.75, above) * (1 - smoothstep(0.012, 0.024, abs(spot.x)));
                lip *= smoothstep(1.500, 1.512, spot.y) * (1 - smoothstep(1.552, 1.558, spot.y));
                // 鼻底：鼻头下面一弯影子，远了自己淡掉
                float low = length((i.rest.xy - float2(0, 1.5655)) / float2(0.0105, 0.0056));
                float tip = length((i.rest.xy - float2(0, 1.5745)) / float2(0.0140, 0.0100));
                float soft = max(fwidth(low), 0.08);
                float nose = (1 - smoothstep(1 - soft, 1 + soft, low)) * smoothstep(1 - soft, 1 + soft, tip) * saturate(1.6 - soft);
                if (i.paint.z > 0.5) c *= lerp(1, shade * 0.55 + 0.45, max(nose, max(lid * 0.85, lip * 0.7)));
                // 耳朵里面：一道卷边的线、一块耳窝的影子，都是画上去的，边是齐的。坐标和 pop.py 里的耳朵一样：x 往脸，y 往上
                float3 q = float3(0, 1.448, -0.010) + (float3(abs(i.rest.x), i.rest.yz) - float3(0, 1.448, -0.056)) / 1.06 - float3(0.192, 1.542, 0);
                if (dot(q, float3(0.90, 0, 0.43)) > -0.004 && q.x > 0.002) {
                    float2 e = float2(dot(q, float3(-0.43, 0, 0.90)), q.y);
                    float2 pit = (e - float2(0.006, -0.002)) / float2(0.0165, 0.0235);
                    // 耳屏从脸那边顶进来一块，耳窝就成了一弯
                    float bowl = min(1 - length(pit), length((e - float2(0.026, -0.004)) / float2(0.0155, 0.0135)) - 1);
                    float ring = abs(length((e - float2(0.000, 0.004)) / float2(0.0270, 0.0350)) - 1) * 0.030;
                    float turn = atan2(e.y - 0.004, e.x);
                    // 线两头细、中间粗：从脸那边的上沿绕过头顶，到后面往下收
                    float along = saturate((turn < -1.6 ? turn + 6.2832 : turn) / 4.1 + 0.03);
                    float fold = 0.0021 * sin(3.1416 * along) - ring;
                    float inner = max(Edge(bowl, 0.04), Edge(fold, 0.0004));
                    c *= lerp(1, shade * 0.62 + 0.24, inner);
                }
                // 图是在屏幕亮度里预乘的：先还原再换算，不然半透明的腮红会发灰
                f.rgb = ToLinear(saturate(ToScreen(f.rgb) / max(f.a, 0.004))) * f.a;
                if (i.paint.z > 0.5) c = c * (1 - f.a) + f.rgb * lerp(shade * 0.5 + 0.5, 1, lit);
            #endif
            #if defined(_HAIR)
                // 睫毛盖在头发上面：只取图里最深的那部分
                float4 f = _Face.Sample(sampler_trilinear_clamp_aniso8, i.face.xy);
                float3 lash = f.rgb / max(f.a, 0.01);
                if (i.face.z > 0.03) c = lerp(c, lash, smoothstep(0.6, 0.95, f.a) * (1 - smoothstep(0.02, 0.05, dot(lash, float3(0.3, 0.6, 0.1)))));
            #endif
                return float4(Fog(c, i.z), 1);
            }
            ENDHLSL
        }
        // 黑线分两层。外轮廓：粗，往后推到整个人后面，只剩最外面一圈。里面的线：细，只退一两厘米，
        // 贴着的两块（袖口和手臂、裙边和腿、衣领和脖子）中间不画，隔开了的（手臂挡在身前）才画。
        // 以前每一块都描一样粗的一圈，叠在一起就成了一团黑，看着像穿模
        Pass {
            Tags { "LightMode" = "Rim" }
            Cull Front
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #define THICK 1.0
            #define SHOE 0.25
            #define BACK 0.25
            #include "PopInk.hlsl"
            ENDHLSL
        }
        Pass {
            Tags { "LightMode" = "Ink" }
            Cull Front
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #define THICK 0.52
            #define SHOE 0.06
            #if defined(_HAIR) || defined(_PLAIN)
            #define BACK 0.012
            #elif defined(_HEAD)
            #define BACK 0.006
            #else
            #define BACK 0.018
            #endif
            #include "PopInk.hlsl"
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
