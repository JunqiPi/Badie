// 带火的球拍：喷出去的火、挥拍的火弧、火星、闪光、映在周围的光。网格在 Fire.cs 里铺，这里只管染色。
// 颜色都是网页上看到的数（显示器的亮度），这里在线性亮度上叠：先换算颜色，再乘浓淡，和 Fx.shader 一样
Shader "Badie/Fire" {
    Properties { _Bias ("Depth bias", Float) = 0 }
    SubShader {
        Tags { "Queue" = "Transparent" }
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Off ZWrite Off ZTest LEqual Blend One OneMinusSrcAlpha
            Offset [_Bias], 0
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 4.5
            #include "Court.hlsl"
            Texture2D _FireFilm; SamplerState sampler_trilinear_clamp;
            Texture2D _FireNoise; SamplerState sampler_FireNoise; // 四面接着的，用贴图自己的设置
            float _FireTime;
            struct In { float3 p : POSITION; float4 a : TEXCOORD0; float2 b : TEXCOORD1; };
            // k.x 是哪一种：0 喷出去的火，1 挥拍的火弧，2 火星，3 碰球那一下的闪光，4 映在周围的光
            struct Mid { float4 at : SV_POSITION; float4 c : TEXCOORD0; nointerpolation float2 k : TEXCOORD1; };
            Mid vert(In i) { Mid o; o.at = mul(unity_MatrixVP, float4(i.p, 1)); o.c = i.a; o.k = i.b; return o; }

            /// 五档颜色，档和档之间只软一点点：平涂的，又不死板。最热的地方再多加一层亮，像在发光
            float4 Burn(float h, float px) {
                float e = px * 0.75 + 0.012;
                float3 t = float3(0.66, 0.05, 0.25);
                t = lerp(t, float3(0.95, 0.2, 0.1), smoothstep(0.2 - e, 0.2 + e, h));
                t = lerp(t, float3(1, 0.53, 0.08), smoothstep(0.38 - e, 0.38 + e, h));
                t = lerp(t, float3(1, 0.84, 0.25), smoothstep(0.62 - e, 0.62 + e, h));
                t = lerp(t, float3(1, 0.98, 0.86), smoothstep(0.84 - e, 0.84 + e, h));
                float body = smoothstep(0.1 - e, 0.1 + e, h);
                // 这层亮叠在火自己身上，不是叠在背景上：先加好再换算，才和网页一个颜色
                t += float3(0.5, 0.2, 0.06) * (h * h * 0.35);
                return float4(ToLinear(saturate(t)) * body, body * 0.97);
            }

            float4 frag(Mid i) : SV_Target {
                float4 c = i.c;
                float2 k = i.k;
                if (k.x < 0.5) {
                    float n = floor(k.y + 0.5), row = floor(n / 8);
                    float2 at = (float2(n - row * 8, 3 - row) + clamp(c.xy, 0.004, 0.996)) / float2(8, 4);
                    float h = _FireFilm.SampleLevel(sampler_trilinear_clamp, at, 0).r - c.z;
                    return Burn(h, fwidth(h));
                }
                if (k.x < 1.5) {
                    // c：x 多久以前扫过的（0 刚扫过，1 烧完），y 横着（0 拍头下沿，1 顶端，两边各多出一截），z 沿着弧走了几米，w 多旺
                    float s = c.x, e = c.y;
                    float n = _FireNoise.Sample(sampler_FireNoise, float2(c.z * 0.16 + k.y - _FireTime * 0.35, e * 0.34 + k.y * 3)).r;
                    float f = _FireNoise.Sample(sampler_FireNoise, float2(c.z * 0.42 - _FireTime * 0.9, e * 0.85 + k.y * 7)).r;
                    float away = abs(e - lerp(0.78, 0.7, s)) / lerp(0.42, 0.72, s);
                    float h = 1.25 - s * 1.3 - away * away * 1.1 + (n - 0.5) * (1 + 2.4 * s) + (f - 0.5) * (0.7 + 1.2 * s);
                    h = saturate(h) * c.w;
                    return Burn(h, fwidth(h));
                }
                if (k.x < 2.5) {
                    float h = saturate(1 - length(c.xy)) * c.w;
                    float3 t = lerp(float3(0.95, 0.22, 0.06), float3(1, 0.9, 0.5), saturate(k.y)) * (0.7 + 0.6 * k.y);
                    return float4(ToLinear(saturate(t)) * smoothstep(0, 0.45, h), smoothstep(0.1, 0.5, h) * 0.5);
                }
                if (k.x < 3.5) {
                    // 顺着球路长、横着短的一道光，中间白透
                    float2 p = abs(c.xy), q = saturate(1 - p);
                    float beam = q.x * q.x * saturate(1 - p.y / (0.035 + 0.1 * (1 - p.x) * (1 - p.x)));
                    float slash = q.y * q.y * saturate(1 - p.x / (0.03 + 0.05 * (1 - p.y)));
                    float core = saturate(1 - length(p * float2(1.5, 2.6)));
                    float h = saturate(beam + slash * 0.8 + core * core * 1.6) * c.w;
                    return float4(ToLinear(lerp(float3(1, 0.62, 0.2), float3(1, 0.98, 0.9), saturate(h * 1.4))) * h, h * 0.6);
                }
                // 只加亮，不盖东西
                float r = saturate(1 - length(c.xy));
                return float4(ToLinear(float3(1, 0.4, 0.12)) * (r * r * c.w), 0);
            }
            ENDHLSL
        }
    }
}
