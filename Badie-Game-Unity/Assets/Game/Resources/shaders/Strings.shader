// 拍线：22 竖 23 横，在着色器里算。近看是一根一根的线，远看自然变成一层薄纱，不闪
Shader "Badie/Strings" {
    Properties { _Color ("Color", Vector) = (0.97,0.96,0.91,1) _Grid ("几竖、几横、多粗", Vector) = (22,23,0.0046,0) _Fill ("底", Vector) = (0,0,0,0) }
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
            float4 _Color, _Grid, _Fill;
            CBUFFER_END
            struct Mid { float4 at : SV_POSITION; float2 u : TEXCOORD0; };
            Mid vert(float3 p : POSITION, float2 u : TEXCOORD0) { Mid o; o.at = mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(p, 1))); o.u = u; return o; }
            float Grid(float2 u, float wide) {
                float2 many = _Grid.xy, g = u * many, w = fwidth(g), half_ = max(wide * many, w) * 0.5;
                float2 d = abs(frac(g) - 0.5);
                float2 on = saturate((half_ - d) / max(w, 1e-5) + 0.5) * saturate(wide * many / (half_ * 2));
                on = lerp(on, wide * many, saturate(w * 2 - 1));
                return 1 - (1 - on.x) * (1 - on.y);
            }
            float4 frag(Mid i) : SV_Target {
                clip(0.25 - dot(i.u - 0.5, i.u - 0.5));
                float a = Grid(i.u, _Grid.z), b = Grid(i.u + 0.0016, _Grid.z + 0.0004) * 0.35;
                float all = a + b * (1 - a);
                float3 c = lerp(float3(0.0086, 0.0070, 0.0048), _Color.rgb, a / max(all, 1e-3));
                // 画像里拍面是实的：后面垫一块深色
                return float4(lerp(_Fill.rgb, c, lerp(1, all, _Fill.a)), max(all, _Fill.a));
            }
            ENDHLSL
        }
    }
}
