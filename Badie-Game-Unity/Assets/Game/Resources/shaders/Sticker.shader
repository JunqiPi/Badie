// 把单独拍下来的人变成贴纸：外面一圈墨、一圈奶白；也能变成黑影、变成冷的单色
Shader "Badie/Sticker" {
    Properties { _MainTex ("", 2D) = "white" {} _Edge ("纸边", Vector) = (1,0.965,0.91,1) }
    SubShader {
        Pass {
            Cull Off ZWrite Off ZTest Always
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 4.5
            #include "Court.hlsl"
            Texture2D _MainTex; SamplerState sampler_linear_clamp;
            float4 _Rim, _Mood, _Edge;
            static const float3 INK = float3(0.09, 0.078, 0.06);
            struct Mid { float4 at : SV_POSITION; float2 u : TEXCOORD0; };
            Mid vert(float3 p : POSITION, float2 u : TEXCOORD0) { Mid o; o.at = mul(unity_MatrixVP, mul(unity_ObjectToWorld, float4(p, 1))); o.u = u; return o; }
            float body(float2 u) { return any(u < 0) || any(u > 1) ? 0 : _MainTex.SampleLevel(sampler_linear_clamp, u, 0).a; }
            float4 frag(Mid i) : SV_Target {
                float close = 0, far = 0;
                // _Mood.z：再多看一倍的方向。角、羽毛这种细尖，方向少了边上会起毛
                int many = _Mood.z > 0 ? 36 : 16;
                [loop] for (int k = 0; k < many; k++) {
                    float2 d;
                    sincos(k * 6.2832 / many, d.y, d.x);
                    close = max(close, body(i.u + d * _Rim.xy));
                    far = max(far, max(body(i.u + d * _Rim.zw), body(i.u + d * (_Rim.xy + _Rim.zw) * 0.5)));
                }
                float4 s = _MainTex.SampleLevel(sampler_linear_clamp, i.u, 0);
                far = max(far, max(close, s.a));
                close = max(close, s.a);
                float3 c = ToScreen(Neutral(s.a > 0.001 ? s.rgb / s.a : 0));
                float grey = dot(c, float3(0.3, 0.59, 0.11));
                float3 cold = lerp(float3(0.1, 0.1, 0.24), float3(0.62, 0.68, 1), smoothstep(0.05, 0.95, grey));
                c = lerp(c, cold, _Mood.y);
                c = lerp(c, INK, _Mood.x);
                return float4(ToLinear(lerp(lerp(_Edge.rgb, INK, close), c, s.a)), far);
            }
            ENDHLSL
        }
    }
}
