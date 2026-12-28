// 球网。网眼在着色器里算；球撞上去鼓一下
Shader "Badie/Net" {
    Properties { [HideInInspector] _Tape ("Tape", Float) = 0 [HideInInspector] _Src ("", Float) = 5 [HideInInspector] _Dst ("", Float) = 10 [HideInInspector] _Z ("", Float) = 0 }
    HLSLINCLUDE
    #include "Court.hlsl"
    CBUFFER_START(UnityPerMaterial)
    float _Tape, _Src, _Dst, _Z;
    CBUFFER_END
    float4 _Bulge;  // x y 在哪，z 鼓多少
    struct In { float3 p : POSITION; float3 n : NORMAL; float2 u : TEXCOORD0; };
    float3 Pushed(float3 p) {
        float2 d = p.xy - _Bulge.xy;
        p.z += _Bulge.z * exp(-dot(d, d) * 7) * (1 - smoothstep(2.5, 3.05, abs(p.x)));
        return p;
    }
    ENDHLSL
    SubShader {
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Off ZWrite [_Z] Blend [_Src] [_Dst]
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            struct Mid { float4 at : SV_POSITION; float3 p : TEXCOORD0; float3 n : TEXCOORD1; float2 u : TEXCOORD2; float z : TEXCOORD3; };
            Mid vert(In i) {
                Mid o;
                o.p = Pushed(mul(unity_ObjectToWorld, float4(i.p, 1)).xyz);
                o.n = i.n; o.u = i.u;
                o.at = mul(unity_MatrixVP, float4(o.p, 1));
                o.z = o.at.w;
                return o;
            }
            float4 frag(Mid i, bool front : SV_IsFrontFace) : SV_Target {
                float3 n = normalize(i.n) * (front ? 1 : -1), base;
                float a = 1;
                float3 c;
                if (_Tape > 0) { base = 1; c = Matte(base, n, Lit(i.p, n)) + 0.3; }
                else {
                    // 2 厘米一格，线 1.7 毫米。远了按盖住的面积变成一层纱
                    float2 g = float2(i.p.x, i.p.y) / 0.02, w = fwidth(g), wide = 0.086, h = max(wide, w) * 0.5;
                    float2 on = saturate((h - abs(frac(g) - 0.5)) / max(w, 1e-5) + 0.5) * saturate(wide / (h * 2));
                    on = lerp(on, wide, saturate(w * 2 - 1));
                    a = 1 - (1 - on.x) * (1 - on.y);
                    base = float3(0.0116, 0.0080, 0.0060);
                    c = Matte(base, n, 1);
                }
                return float4(Fog(Neutral(c), i.z), a);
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
            float4 vert(In i) : SV_POSITION { return mul(unity_MatrixVP, float4(Pushed(mul(unity_ObjectToWorld, float4(i.p, 1)).xyz), 1)); }
            void frag() {}
            ENDHLSL
        }
    }
}
