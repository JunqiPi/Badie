// 字：只写盖住几分，颜色在别处上
Shader "Badie/Glyph" {
    Properties { _MainTex ("Font", 2D) = "white" {} }
    SubShader {
        Pass {
            Cull Off ZWrite Off ZTest Always Blend One One
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            float4x4 unity_ObjectToWorld;
            float4x4 unity_MatrixVP;
            Texture2D _MainTex; SamplerState sampler_linear_clamp;
            struct Mid { float4 at : SV_POSITION; float2 u : TEXCOORD0; };
            Mid vert(float3 p : POSITION, float2 u : TEXCOORD0) { Mid o; o.at = mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(p, 1))); o.u = u; return o; }
            float4 frag(Mid i) : SV_Target { return _MainTex.Sample(sampler_linear_clamp, i.u).a; }
            ENDHLSL
        }
    }
}
