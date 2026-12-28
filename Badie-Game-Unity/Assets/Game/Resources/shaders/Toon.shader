Shader "Badie/Toon" {
    Properties {
        _Color ("Color", Color) = (1,1,1,1)
        _Dye ("Dye", Color) = (1,1,1,1)
        _Shade ("Shade", Color) = (0.6,0.56,0.72,1)
        [HideInInspector] _Cull ("Cull", Float) = 0
        [HideInInspector] _CullInk ("Ink cull", Float) = 1
        [HideInInspector] _Flip ("Flip", Float) = 1
        [HideInInspector] _Width ("Ink width", Float) = 2.6
    }
    HLSLINCLUDE
    #pragma target 4.5
    #pragma multi_compile_local _PLAIN _SKIN _HEAD _SHIRT _TRIM _SHORTS _SOCK _SHOE _SOLE _HAIR
    #include "Toon.hlsl"
    ENDHLSL
    SubShader {
        Pass {
            Tags { "LightMode" = "Court" }
            Cull [_Cull]
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "ToonPaint.hlsl"
            ENDHLSL
        }
        Pass {
            // 墨线：背面往外推几个像素。粗细按屏幕算，近了略粗、远了略细，永远看得清轮廓
            Tags { "LightMode" = "Ink" }
            Cull [_CullInk]
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            struct Mid { float4 at : SV_POSITION; float z : TEXCOORD0; float3 r : TEXCOORD1; };
            Mid vert(In i) {
                Mid o;
                float3 n = normalize(mul((float3x3)unity_ObjectToWorld, i.n));
                float3 p = mul(unity_ObjectToWorld, float4(i.p, 1)).xyz + Loose(i, n);
                o.at = mul(unity_MatrixVP, float4(p, 1));
                o.z = o.at.w;
                o.r = i.r.xyz;
                float px = _Width * i.r.w * clamp(3.2 / o.at.w, 0.42, 1.7) * _HazeRange.z;
                float2 dir = normalize(mul((float3x3)unity_MatrixVP, n).xy * _Paper.xy + 1e-6);
                o.at.xy += dir * px * 2 * _Paper.zw * o.at.w;
                #if UNITY_REVERSED_Z
                o.at.z -= 0.0002 * o.at.w;
                #else
                o.at.z += 0.0004 * o.at.w;
                #endif
                return o;
            }
            float4 frag(Mid i) : SV_Target {
                if (_Arms > 0) {
                    float side = i.r.x < 0 ? -1 : 1;
                    float3 a = float3(_Shoulder.x * side, _Shoulder.yz), ax = float3(_Elbow.x * side, _Elbow.yz) - a;
                    clip(dot(i.r - a, ax) / dot(ax, ax) - 0.5);
                }
                return float4(Fog(float3(0.0086, 0.0070, 0.0048), i.z), 1);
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
            float4 vert(In i) : SV_POSITION { return mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(i.p, 1))); }
            void frag() {}
            ENDHLSL
        }
    }
}
