// 普通场地里地上的影子（把底下的颜色压暗）和窗户照进来的光（_Dst = 1，提亮）。贴图坐标是 ±1 的往边上化开，0 是整块一样
Shader "Badie/Shade" {
    Properties { [HideInInspector] _Dst ("", Float) = 0 }
    SubShader {
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Off ZWrite Off Blend DstColor [_Dst]
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Court.hlsl"
            CBUFFER_START(UnityPerMaterial)
            float _Dst;
            CBUFFER_END
            struct In { float3 p : POSITION; float4 c : COLOR; float2 u : TEXCOORD0; };
            struct Mid { float4 at : SV_POSITION; nointerpolation float3 c : COLOR; float2 u : TEXCOORD0; };
            Mid vert(In i) { Mid o; o.at = mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(i.p, 1))); o.c = i.c.rgb; o.u = i.u; return o; }
            float4 frag(Mid i) : SV_Target {
                float2 q = 1 - i.u * i.u;
                float k = smoothstep(0, 0.9, saturate(q.x * q.y));
                return float4(_Dst > 0 ? i.c * k : lerp(1, i.c, k), 1);
            }
            ENDHLSL
        }
    }
}
