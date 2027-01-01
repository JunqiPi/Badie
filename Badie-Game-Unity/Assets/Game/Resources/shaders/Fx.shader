// 杀球特效在 Hits.shader 和 Fire.shader。拖尾、影子、爆花、时机圈、地上的圈、体力弧、彩纸、追光：全在一个网格里，一次画完。
// 贴图坐标 z 说这一片是什么：0–15 是第几张小图；16 纯色；17 挥拍的弧光；18 体力弧；19 地上炸开的一圈。w 是各自要的一个数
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
            struct In { float3 p : POSITION; float4 c : COLOR; float4 u : TEXCOORD0; };
            struct Mid { float4 at : SV_POSITION; float4 c : COLOR; float2 u : TEXCOORD0; nointerpolation float2 k : TEXCOORD1; };
            Mid vert(In i) { Mid o; o.at = mul(unity_MatrixVP, float4(i.p, 1)); o.c = i.c; o.u = i.u.xy; o.k = i.u.zw; return o; }
            float4 frag(Mid i) : SV_Target {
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
                    float whole = floor(i.k.y), tank = floor(whole / 251 + 0.001), full = (whole - tank * 251) / 250, ghost = frac(i.k.y);
                    float a = atan2(p.x, -p.y);
                    float ink = smoothstep(0.70 - e, 0.70 + e, r) * (1 - smoothstep(0.985 - e, 0.985 + e, r)) * (1 - smoothstep(H - 0.01, H + 0.02, abs(a)));
                    float bar = smoothstep(0.765 - e, 0.765 + e, r) * (1 - smoothstep(0.92 - e, 0.92 + e, r)) * (1 - smoothstep(H - 0.10, H - 0.07, abs(a)));
                    float at = (a + H - 0.08) / (2 * H - 0.16);
                    float3 tone = at < full ? c.rgb : at < ghost ? 1 : at < tank / 50 ? float3(0.2, 0.18, 0.155) : float3(0.009, 0.007, 0.005);
                    return float4(lerp(float3(0.009, 0.007, 0.005), tone, bar), 1) * ink * c.a;
                }
                return float4(Neutral(c.rgb), 1) * smoothstep(0.8 - e, 0.8 + e, r) * (1 - smoothstep(1 - 2 * e, 1, r)) * c.a;
            }
            ENDHLSL
        }
    }
}
