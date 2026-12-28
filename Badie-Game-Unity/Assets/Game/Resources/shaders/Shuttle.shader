// 羽毛球
Shader "Badie/Shuttle" {
    SubShader {
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Off
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Court.hlsl"
            struct In { float3 p : POSITION; float3 n : NORMAL; float4 c : COLOR; };
            struct Mid { float4 at : SV_POSITION; float3 p : TEXCOORD0; float3 n : TEXCOORD1; float4 c : COLOR; float z : TEXCOORD2; };
            Mid vert(In i) { Mid o; o.p = mul(unity_ObjectToWorld, float4(i.p, 1)).xyz; o.n = mul((float3x3)unity_ObjectToWorld, i.n); o.c = float4(ToLinear(i.c.rgb), i.c.a); o.at = mul(unity_MatrixVP, float4(o.p, 1)); o.z = o.at.w; return o; }
            float4 frag(Mid i, bool front : SV_IsFrontFace) : SV_Target {
                float3 n = normalize(i.n) * (front ? 1 : -1);
                return float4(Fog(Neutral(Matte(i.c.rgb, n, 1) + i.c.a), i.z), 1);
            }
            ENDHLSL
        }
        Pass {
            Tags { "LightMode" = "Cast" }
            ColorMask 0
            Cull Off
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Court.hlsl"
            float4 vert(float3 p : POSITION) : SV_POSITION { return mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(p, 1))); }
            void frag() {}
            ENDHLSL
        }
    }
}
