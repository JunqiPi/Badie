// 印出来的平面：横幅、锦旗、大屏、窗外的夜景。_Lit：吃不吃场上的灯；_Clear：再远也不沉进雾里
Shader "Badie/Print" {
    Properties { _Map ("Picture", 2D) = "black" {} _Color ("Tint", Color) = (1,1,1,1) _Lit ("Lit", Float) = 0 _Reach ("Reach", Float) = 0 _On ("Lit flag", Float) = -1 _Clear ("No haze", Float) = 0 }
    SubShader {
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Off
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Court.hlsl"
            Texture2D _Map; SamplerState sampler_trilinear_clamp_aniso8;
            CBUFFER_START(UnityPerMaterial)
            float4 _Color;
            float _Lit, _Reach, _On, _Clear;
            CBUFFER_END
            struct In { float3 p : POSITION; float3 n : NORMAL; float4 c : COLOR; float2 u : TEXCOORD0; };
            struct Mid { float4 at : SV_POSITION; float3 p : TEXCOORD0; float3 n : TEXCOORD1; float2 u : TEXCOORD2; nointerpolation float row : TEXCOORD3; float z : TEXCOORD4; };
            Mid vert(In i) { Mid o; o.p = mul(unity_ObjectToWorld, float4(i.p, 1)).xyz; o.n = i.n; o.u = i.u; o.row = round(i.c.a * 255); o.at = mul(unity_MatrixVP, float4(o.p, 1)); o.z = o.at.w; return o; }
            float4 frag(Mid i, bool front : SV_IsFrontFace) : SV_Target {
                float4 t = _Map.Sample(sampler_trilinear_clamp_aniso8, i.u);
                clip(t.a - 0.5);
                float3 c = t.rgb * (_On >= 0 ? (abs(i.row - _On) < 0.5 ? float3(0.6867, 0.6584, 0.7605) : float3(0.0685, 0.0545, 0.1620)) : _Color.rgb);
                if (_Lit > 0) { float3 n = normalize(i.n) * (front ? 1 : -1); c = Matte(c, n, Lit(i.p, n)); }
                if (_Reach > 0) c *= Pool(i.p, _Reach);
                return float4(Fog(Neutral(c), _Clear > 0 ? 0 : i.z), 1);
            }
            ENDHLSL
        }
    }
}
