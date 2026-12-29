// 训练：对面亮着的那一块。柠檬绿的框，里面的斜纹慢慢走；打进去闪一下白的
Shader "Badie/Lane" {
    SubShader {
        Tags { "Queue" = "Transparent" }
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Off ZWrite Off Blend One OneMinusSrcAlpha
            Offset -1, -1
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Court.hlsl"
            CBUFFER_START(UnityPerMaterial)
            float4 _Size;   // 宽、深（米）、斜纹走到哪、闪多亮
            float _Seen;
            CBUFFER_END
            struct Mid { float4 at : SV_POSITION; float2 p : TEXCOORD0; };
            Mid vert(float3 p : POSITION) { Mid o; o.at = mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(p, 1))); o.p = p.xz * _Size.xy; return o; }
            float4 frag(Mid i) : SV_Target {
                float2 q = abs(i.p) - _Size.xy * 0.5 + 0.2;
                float d = length(max(q, 0)) + min(max(q.x, q.y), 0) - 0.2, e = fwidth(d) + 0.002, flash = _Size.w;
                float all = 1 - smoothstep(-e, e, d + 0.01);
                float edge = smoothstep(-0.17 - e, -0.17 + e, d) * (1 - smoothstep(-0.065 - e, -0.065 + e, d));
                float ink = smoothstep(-0.215 - e, -0.215 + e, d);
                float s = i.p.x * 0.7 - i.p.y * 0.7 - _Size.z * 0.35, w = fwidth(s);
                float stripe = 1 - smoothstep(0.14 - w, 0.14 + w, abs(frac(s / 0.56) - 0.5) * 0.56);
                float3 c = lerp(float3(0.009, 0.007, 0.005), lerp(float3(0.655, 0.905, 0.048), 1, 0.06 + flash), max(edge, 1 - ink));
                float a = lerp(lerp(0.36 + 0.3 * stripe, 1, ink), 0.92, flash * (1 - ink)) * all * _Seen;
                return float4(c * a, a);
            }
            ENDHLSL
        }
    }
}
