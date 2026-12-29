// 灯光穿过馆里的薄尘：两排灯各垂下一道很淡的光幕
Shader "Badie/Haze" {
    SubShader {
        Tags { "Queue" = "Transparent+300" }
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Off ZWrite Off Blend One One
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Court.hlsl"
            struct In { float3 p : POSITION; float3 n : NORMAL; float2 u : TEXCOORD0; };
            struct Mid { float4 at : SV_POSITION; float2 u : TEXCOORD0; float3 v : TEXCOORD1; float3 n : TEXCOORD2; };
            Mid vert(In i) { Mid o; float3 p = mul(unity_ObjectToWorld, float4(i.p, 1)).xyz; o.at = mul(unity_MatrixVP, float4(p, 1)); o.u = i.u; o.v = _WorldSpaceCameraPos - p; o.n = i.n; return o; }
            float4 frag(Mid i) : SV_Target {
                float ends = smoothstep(0, 0.22, i.u.x) * (1 - smoothstep(0.78, 1, i.u.x));
                float lamps = 0.72 + 0.28 * cos((i.u.x * 14 - 0.5) * 6.2832);
                float k = ends * lerp(1, lamps, i.u.y) * pow(abs(i.u.y), 1.9) * abs(dot(normalize(i.n), normalize(i.v))) * 0.13;
                return float4(lerp(float3(1, 0.95, 0.84), float3(0.62, 0.20, 0.95), _Neon) * k * 0.55 * _House, 0);
            }
            ENDHLSL
        }
    }
}
