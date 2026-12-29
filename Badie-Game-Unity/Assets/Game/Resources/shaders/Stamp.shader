// 自己的头像：主色底、网点、人。对应网页版 cutin.ts 的 stamp
Shader "Badie/Stamp" {
    Properties { _MainTex ("", 2D) = "white" {} }
    SubShader {
        Pass {
            Cull Off ZWrite Off ZTest Always
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 4.5
            #include "Court.hlsl"
            Texture2D _MainTex; SamplerState sampler_linear_clamp;
            float4 _Tint;
            struct Mid { float4 at : SV_POSITION; float2 u : TEXCOORD0; };
            Mid vert(float3 p : POSITION, float2 u : TEXCOORD0) { Mid o; o.at = mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(p, 1))); o.u = u; return o; }
            float4 frag(Mid i) : SV_Target {
                float2 cell = i.u * 13;
                cell.x += step(1, fmod(cell.y, 2)) * 0.5;
                float away = i.u.x * 0.55 + (1 - i.u.y) * 0.55;
                float3 c = lerp(_Tint.rgb, lerp(_Tint.rgb, 1, 0.34), 1 - smoothstep(-0.05, 0.05, length(frac(cell) - 0.5) - 0.46 + away * 0.5));
                // 人往下挪一点，头顶不顶边
                float4 s = _MainTex.Sample(sampler_linear_clamp, (i.u - float2(0.5, 0.46)) * 0.92 + 0.5);
                return float4(ToLinear(lerp(c, ToScreen(Neutral(s.a > 0.001 ? s.rgb / s.a : 0)), s.a)), 1);
            }
            ENDHLSL
        }
    }
}
