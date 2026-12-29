// 看台上的人和充气棒：一个网格画一千多遍，起伏在这儿算。压暗、偏紫，退到后面去，让人和球跳出来
Shader "Badie/Crowd" {
    Properties { [HideInInspector] _Stick ("Stick", Float) = 0 _Ours ("Ours", Vector) = (0,0,0,0) _Yours ("Theirs", Vector) = (0,0,0,0) }
    SubShader {
        Pass {
            Tags { "LightMode" = "Court" }
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 4.5
            #include "Court.hlsl"
            #if defined(SHADER_API_GLES3) || defined(SHADER_API_GLCORE)
            // 走 GLES 的安卓手机，不少显卡在顶点里读不了缓冲：同样的数放在一张图里，一个人一列
            #define SHEET 1
            Texture2D<float4> _SeatSheet;
            struct Seat { float3 p; float turn; float size; };
            #else
            struct Seat { float3 p; float turn; float size; uint wear; uint skin; uint hair; };
            StructuredBuffer<Seat> _Seats;
            #endif
            CBUFFER_START(UnityPerMaterial)
            float _Stick;
            float4 _Ours, _Yours; // w = 1：两边球迷的颜色定死，不跟对手换
            CBUFFER_END
            float4 _Cheer;      // 几秒、多兴奋、跟着音乐的那一下、跟不跟音乐
            float4 _Lime, _Theirs;
            struct In { float3 p : POSITION; float3 n : NORMAL; float2 u : TEXCOORD0; uint id : SV_InstanceID; };
            struct Mid { float4 at : SV_POSITION; float3 c : TEXCOORD0; float3 p : TEXCOORD1; float z : TEXCOORD2; };
            float4 Four(uint x) { return float4(x & 255, (x >> 8) & 255, (x >> 16) & 255, x >> 24) / 255; }
            Mid vert(In i) {
                uint who = _Stick > 0 ? i.id / 2 : i.id;
                #ifdef SHEET
                Seat s;
                float4 spot = _SeatSheet.Load(int3(who, 0, 0));
                s.p = spot.xyz; s.turn = spot.w; s.size = _SeatSheet.Load(int3(who, 1, 0)).x;
                float4 wear = _SeatSheet.Load(int3(who, 2, 0)), skin = _SeatSheet.Load(int3(who, 3, 0)), hair = _SeatSheet.Load(int3(who, 4, 0));
                #else
                Seat s = _Seats[who];
                float4 wear = Four(s.wear), skin = Four(s.skin), hair = Four(s.hair);
                #endif
                float side = round(wear.a * 255), phase = skin.a, time = _Cheer.x, excite = _Cheer.y;
                float3 cloth = side < 0.5 ? ToLinear(wear.rgb) : side < 1.5 ? lerp(_Lime.rgb, _Ours.rgb, _Ours.w) : lerp(_Theirs.rgb, _Yours.rgb, _Yours.w);
                // 镜头退进自己这头的看台时，这头的观众不画：方一点的屏幕上后脑勺会挡住底线
                bool gone = _WorldSpaceCameraPos.z < -10.5 && s.p.z < -11;
                float3 p = i.p, n = i.n, c;
                if (_Stick > 0) {
                    float hand = (i.id & 1) ? 1 : -1;
                    float beat = lerp(sin(time * (5 + 3 * phase) + phase * 40), _Cheer.z, _Cheer.w), up = min(1, excite * 1.4);
                    float lie = lerp(1.3, 0, up), cs = cos(lie), sn = sin(lie);
                    p.z = -p.z;
                    p.yz = float2(cs * p.y - sn * p.z, sn * p.y + cs * p.z);
                    float lean = hand * lerp(0.1, 0.22 - 0.3 * beat, up);
                    cs = cos(lean); sn = sin(lean);
                    p.xy = float2(cs * p.x - sn * p.y, sn * p.x + cs * p.y);
                    p += float3(hand * lerp(0.1, 0.15, up), 0.22 + up * 0.53 + excite * max(0, beat) * 0.16, 0.3);
                    p.z = -p.z;
                    c = cloth;
                } else {
                    float k = i.u.x;
                    c = k < 0.5 ? float3(0.055, 0.05, 0.10) : k < 1.5 ? cloth : k < 2.5 ? ToLinear(skin.rgb) : ToLinear(hair.rgb);
                    c = lerp(c * 0.27, float3(0.034, 0.024, 0.085), 0.38);
                    float beat = lerp(sin(time * (5 + 3 * phase) + phase * 40), _Cheer.z, _Cheer.w * step(0.3, frac(phase * 7)));
                    // 三种发型，每个人只留一种
                    if (i.u.y > 0.5 && abs(i.u.y - 1 - floor(frac(phase * 13.7) * 3)) > 0.5) gone = true;
                    float y0 = p.y;
                    p.y += excite * max(0, beat) * 0.16 * step(0.35, phase) + 0.006 * sin(time * 1.4 + phase * 30);
                    // 兴奋时手举起来
                    float hand = smoothstep(0.2, 0.34, -p.z) * step(1.5, k) * step(k, 2.5) * step(y0, 0.45);
                    p.y += hand * excite * (0.45 + 0.2 * beat) * step(0.5, phase);
                    p.x += y0 * 0.04 * sin(time * 0.7 + phase * 20);
                }
                float cs = cos(s.turn), sn = sin(s.turn);
                p *= s.size;
                p = float3(cs * p.x + sn * p.z, p.y, -sn * p.x + cs * p.z) + s.p;
                n = float3(cs * n.x + sn * n.z, n.y, -sn * n.x + cs * n.z);
                Mid o;
                // 离得远，明暗按点算就够了
                o.c = Matte(c, n, 1) * Pool(p, _Stick > 0 ? 1.25 : 1);
                if (gone || _Stick > 0 && hair.a * 255 < 0.5) { o.at = 0; o.p = 0; o.z = 0; return o; }
                o.p = p;
                o.at = mul(unity_MatrixVP, float4(p, 1));
                o.z = o.at.w;
                return o;
            }
            float4 frag(Mid i) : SV_Target { return float4(Fog(Neutral(i.c), i.z), 1); }
            ENDHLSL
        }
    }
}
