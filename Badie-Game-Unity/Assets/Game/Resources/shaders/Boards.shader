// 四周的挡板：字和边的位置在贴图里，颜色在这儿给，对面那条才能换成对手的颜色
Shader "Badie/Boards" {
    Properties { _Map ("Words", 2D) = "black" {} _Rival ("Rival", Vector) = (1,0.44,0.36,1) _Glow ("Glow", Float) = 0.34 _Bare ("Bare", Float) = 0 }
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
            float4 _Rival;
            float _Glow, _Bare; // _Bare = 1：badie.rsvp 只留 badie
            CBUFFER_END
            struct In { float3 p : POSITION; float3 n : NORMAL; float4 c : COLOR; float2 u : TEXCOORD0; };
            struct Mid { float4 at : SV_POSITION; float3 p : TEXCOORD0; float3 n : TEXCOORD1; float2 u : TEXCOORD2; nointerpolation float row : TEXCOORD3; float z : TEXCOORD4; };
            Mid vert(In i) {
                Mid o;
                o.p = mul(unity_ObjectToWorld, float4(i.p, 1)).xyz;
                o.n = i.n; o.u = i.u; o.row = round(i.c.a * 255);
                o.at = mul(unity_MatrixVP, float4(o.p, 1));
                o.z = o.at.w;
                return o;
            }
            float4 frag(Mid i) : SV_Target {
                float ink = _Map.Sample(sampler_trilinear_clamp_aniso8, float2(i.u.x, 1 - (i.row + clamp(1 - i.u.y, 0.004, 0.996)) / 4)).r;
                if (_Bare > 0 && abs(i.u.y - 0.5) < 0.4) {
                    // 四条板子上“.rsvp”从哪到哪
                    float2 a = i.row < 1.5 ? float2(0.1322, 0.2230) : i.row < 2.5 ? float2(0.2446, 0.3020) : float2(0.5217, 0.5795);
                    float2 b = i.row < 0.5 && _Neon <= 0 ? float2(0.8612, 0.9520) : i.row < 1.5 ? float2(0.8793, 0.9705) : i.row < 2.5 ? float2(0.8664, 0.9240) : a;
                    if ((i.u.x > a.x && i.u.x < a.y) || (i.u.x > b.x && i.u.x < b.y)) ink = 0;
                }
                float3 lime = float3(0.6584, 0.9047, 0.0497), dark = float3(0.0086, 0.0070, 0.0048), lavender = float3(0.5776, 0.5149, 1), sky = float3(0.3916, 0.6867, 1);
                float3 fill = i.row < 1.5 ? dark : i.row < 2.5 ? lavender : sky;
                float3 type = i.row < 0.5 ? _Rival.rgb : i.row < 1.5 ? lime : dark;
                if (_Neon > 0) { fill = float3(0.0356, 0.0060, 0.1144); type = float3(0.5583, 0.2623, 1); } // #35125f、#c58cff，四面一样
                float3 base = lerp(fill, type, ink), n = normalize(i.n);
                float3 c = Matte(base, n, Lit(i.p, n)) + base * _Glow;
                return float4(Fog(Neutral(c * Pool(i.p, 2)), i.z), 1);
            }
            ENDHLSL
        }
    }
}
