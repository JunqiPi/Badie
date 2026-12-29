// 球拍：点上写着是第几号颜色（拍框、第二色、深色、亮银、手胶），换拍子只换颜色表
Shader "Badie/Racket" {
    HLSLINCLUDE
    #pragma target 4.5
    #include "Court.hlsl"
    CBUFFER_START(UnityPerMaterial)
    float4 _Colors[5];
    float4 _Shade; // 0、1 号颜色的暗面乘多少；a 是 0 就和别的一样
    CBUFFER_END
    struct In { float3 p : POSITION; float3 n : NORMAL; float2 u : TEXCOORD0; float3 r : TEXCOORD1; }; // r：黑边往哪推，没有就照法线
    ENDHLSL
    SubShader {
        Pass {
            Tags { "LightMode" = "Court" }
            Cull Back
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            struct Mid { float4 at : SV_POSITION; float3 p : TEXCOORD0; float3 n : TEXCOORD1; nointerpolation float4 c : COLOR; nointerpolation float3 s : TEXCOORD3; float z : TEXCOORD2; };
            Mid vert(In i) {
                Mid o;
                o.p = mul(unity_ObjectToWorld, float4(i.p, 1)).xyz;
                o.n = normalize(mul((float3x3)unity_ObjectToWorld, i.n));
                o.c = _Colors[(int)(i.u.x + 0.5)];
                o.s = _Shade.a > 0 && i.u.x < 1.5 ? _Shade.rgb : float3(0.3231, 0.2747, 0.4793);
                o.at = mul(unity_MatrixVP, float4(o.p, 1));
                o.z = o.at.w;
                return o;
            }
            float4 frag(Mid i) : SV_Target {
                float3 n = normalize(i.n), v = normalize(_WorldSpaceCameraPos - i.p), base = i.c.rgb;
                float d = dot(n, _Sun) * 0.5 + 0.5, w = fwidth(d) + 0.004, lit = smoothstep(0.52 - w, 0.52 + w, d);
                float3 c = lerp(base * i.s, base, lit);
                float rim = 1 - max(0, dot(n, v)), rw = fwidth(rim) + 0.01;
                c += base * 0.35 * smoothstep(0.72 - rw, 0.72 + rw, rim) * step(0, n.y + 0.15) * lit;
                c += i.c.a * smoothstep(0.955, 0.965, max(0, dot(n, normalize(v + _Sun)))) * lit;
                return float4(Fog(c, i.z), 1);
            }
            ENDHLSL
        }
        Pass {
            Tags { "LightMode" = "Ink" }
            Cull Front
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            struct Mid { float4 at : SV_POSITION; float z : TEXCOORD0; };
            Mid vert(In i) {
                Mid o;
                float3 n = normalize(mul((float3x3)unity_ObjectToWorld, dot(i.r, i.r) > 0 ? i.r : i.n));
                o.at = mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(i.p, 1)));
                o.z = o.at.w;
                if (i.u.y <= 0) { o.at = 0; return o; }
                float px = i.u.y * clamp(3.2 / o.at.w, 0.42, 1.7) * _HazeRange.z;
                o.at.xy += normalize(mul((float3x3)unity_MatrixVP, n).xy * _Paper.xy + 1e-6) * px * 2 * _Paper.zw * o.at.w;
                #if UNITY_REVERSED_Z
                o.at.z -= 0.0002 * o.at.w;
                #else
                o.at.z += 0.0004 * o.at.w;
                #endif
                return o;
            }
            float4 frag(Mid i) : SV_Target { return float4(Fog(float3(0.0086, 0.0070, 0.0048), i.z), 1); }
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
