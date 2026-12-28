// 拍线：22 竖 23 横，在着色器里算。近看是一根一根的线，远看自然变成一层薄纱，不闪
Shader "Badie/Strings" {
    Properties { _Color ("Color", Vector) = (0.97,0.96,0.91,1) }
    SubShader {
        Tags { "Queue" = "Transparent" }
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Off ZWrite Off Blend SrcAlpha OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Court.hlsl"
            CBUFFER_START(UnityPerMaterial)
            float4 _Color;
            CBUFFER_END
            struct Mid { float4 at : SV_POSITION; float2 u : TEXCOORD0; };
            Mid vert(float3 p : POSITION, float2 u : TEXCOORD0) { Mid o; o.at = mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(p, 1))); o.u = u; return o; }
            float Grid(float2 u, float wide) {
                float2 g = u * float2(22, 23), w = fwidth(g), half_ = max(wide * float2(22, 23), w) * 0.5;
                float2 d = abs(frac(g) - 0.5);
                float2 on = saturate((half_ - d) / max(w, 1e-5) + 0.5) * saturate(wide * float2(22, 23) / (half_ * 2));
                on = lerp(on, wide * float2(22, 23), saturate(w * 2 - 1));
                return 1 - (1 - on.x) * (1 - on.y);
            }
            float4 frag(Mid i) : SV_Target {
                clip(0.25 - dot(i.u - 0.5, i.u - 0.5));
                float a = Grid(i.u, 0.0046), b = Grid(i.u + 0.0016, 0.0050) * 0.35;
                float all = a + b * (1 - a);
                return float4(lerp(float3(0.0086, 0.0070, 0.0048), _Color.rgb, a / max(all, 1e-3)), all);
            }
            ENDHLSL
        }
    }
}
