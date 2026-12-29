// 灯带：中间一条亮芯（_Halo = 0），外面一圈光晕（_Halo = 1，叠加上去）
Shader "Badie/Glow" {
    Properties { [HideInInspector] _Halo ("Halo", Float) = 0 [HideInInspector] _Dst ("", Float) = 0 [HideInInspector] _Z ("", Float) = 1 }
    SubShader {
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Off ZWrite [_Z] Blend One [_Dst]
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Court.hlsl"
            CBUFFER_START(UnityPerMaterial)
            float _Halo, _Dst, _Z;
            CBUFFER_END
            struct In { float3 p : POSITION; float4 c : COLOR; float2 u : TEXCOORD0; };
            struct Mid { float4 at : SV_POSITION; nointerpolation float3 c : COLOR; float v : TEXCOORD0; float z : TEXCOORD1; };
            Mid vert(In i) { Mid o; o.at = mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(i.p, 1))); o.c = ToLinear(i.c.rgb); o.v = i.u.y; o.z = o.at.w; return o; }
            float4 frag(Mid i) : SV_Target {
                if (_Halo > 0) return float4(i.c * pow(saturate(1 - abs(2 * i.v - 1)), 2.6), 0);
                return float4(Fog(i.c, i.z), 1);
            }
            ENDHLSL
        }
    }
}
