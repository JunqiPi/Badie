// 场馆里不动的东西：颜色、粗糙、灯池都写在点上，一次画完。_Line = 1：贴图坐标 1 是描边多粗（裁判），不然是自己发多少光
Shader "Badie/Hall" {
    Properties { [HideInInspector] _Line ("Line", Float) = 0 }
    SubShader {
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Off
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 4.5
            #include "Court.hlsl"
            CBUFFER_START(UnityPerMaterial)
            float _Line;
            CBUFFER_END
            struct In { float3 p : POSITION; float3 n : NORMAL; float4 c : COLOR; float2 u : TEXCOORD0; };
            struct Mid { float4 at : SV_POSITION; float3 p : TEXCOORD0; float3 n : TEXCOORD1; nointerpolation float4 c : COLOR; nointerpolation float2 u : TEXCOORD2; float z : TEXCOORD3; };
            Mid vert(In i) {
                Mid o;
                o.p = mul(unity_ObjectToWorld, float4(i.p, 1)).xyz;
                o.n = i.n;
                o.c = float4(ToLinear(i.c.rgb), i.c.a);
                o.u = i.u;
                o.at = mul(unity_MatrixVP, float4(o.p, 1));
                o.z = o.at.w;
                return o;
            }
            float4 frag(Mid i) : SV_Target {
                float3 c = i.c.rgb;
                if (i.u.x < 0) c *= -i.u.x;             // 灯、墙、屋顶：自己多亮就多亮
                else {
                    float3 n = normalize(i.n), v = normalize(_WorldSpaceCameraPos - i.p);
                    float sun = Lit(i.p, n);
                    c = Matte(c, n, sun) + SUN * Shine(n, v, max(0.3, i.c.a)) * sun + c * (i.u.y * _Neon * (1 - _Line));
                    if (i.u.x > 0) c *= Pool(i.p, i.u.x);
                }
                return float4(Fog(Neutral(c), i.z), 1);
            }
            ENDHLSL
        }
        Pass {
            Tags { "LightMode" = "Ink" }
            Cull Front
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Court.hlsl"
            CBUFFER_START(UnityPerMaterial)
            float _Line;
            CBUFFER_END
            struct In { float3 p : POSITION; float3 n : NORMAL; float2 u : TEXCOORD0; };
            struct Mid { float4 at : SV_POSITION; float z : TEXCOORD0; };
            Mid vert(In i) {
                Mid o;
                o.at = mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(i.p, 1)));
                o.z = o.at.w;
                o.at = Inked(o.at, i.n, i.u.y, 0.5);
                return o;
            }
            float4 frag(Mid i) : SV_Target { return float4(Fog(BLACK, i.z), 1); }
            ENDHLSL
        }
        Pass {
            Tags { "LightMode" = "Cast" }
            ColorMask 0
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Court.hlsl"
            CBUFFER_START(UnityPerMaterial)
            float _Line;
            CBUFFER_END
            float4 vert(float3 p : POSITION) : SV_POSITION { return mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(p, 1))); }
            void frag() {}
            ENDHLSL
        }
    }
}
