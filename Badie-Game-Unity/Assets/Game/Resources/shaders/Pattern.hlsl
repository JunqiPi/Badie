// 球衣上的花纹，两种画法共用。要先有 float _Print，按标准站姿的坐标画
float Edge(float d) { float w = fwidth(d) + 1e-4; return smoothstep(-w, w, d); }
float Strip(float v, float half_) { return Edge(half_ - abs(v)); }
float Tri(float v) { return abs(frac(v) - 0.5) * 2; }

#if defined(_SHIRT) || defined(_WEAR)
/// 球衣上的花。y：下摆 0.9，胸口 1.3，领口 1.5；x 是左右，袖子在 0.19 以外
float Print(float3 r) {
    float ax = abs(r.x);
    int print = (int)(_Print + 0.5);
    [branch] switch (print) {
    case 1: { // 网点从下往上越来越小
        float2 g = float2(0.707 * r.x + 0.707 * r.y + (r.z > -0.05 ? 0 : 0.0092), -0.707 * r.x + 0.707 * r.y - (r.z > -0.05 ? 0 : 0.0092)) / 0.026;
        float big = 1.06 * saturate((1.36 - r.y) / 0.40);
        return max(Edge(big * 0.72 - length(frac(g) - 0.5)), Edge(0.965 - r.y));
    }
    case 2: return Strip(r.x * (r.z > -0.05 ? 1 : -1) * 0.78 + (r.y - 1.2) * 0.63, 0.046) * step(ax, 0.215);
    case 3: { float v = r.y - 1.20 - ax * 0.55; return max(max(Strip(v, 0.016), Strip(v - 0.062, 0.016)), Strip(v + 0.062, 0.016)); }
    case 4: return Edge(r.x);
    case 5: return Edge(0.5 - Tri(r.x / 0.082 + 0.25));
    case 6: { float v = r.y - 1.19 - Tri(r.x / 0.125) * 0.055; return max(Strip(v, 0.017), Strip(v + 0.062, 0.009)); }
    case 7: return Edge(0.5 - Tri(r.y / 0.112 + 0.1)) * step(r.y, 1.33);
    case 8: return Edge(ax - 0.118 - 0.05 * smoothstep(1.0, 1.4, r.y) + 0.03 * (1 - smoothstep(0.95, 1.1, r.y)));
    case 9: { float v = r.y / 0.058 + Noise(float2(r.x * 14, r.y * 9)) * 1.5; return Edge(0.40 - Tri(v) - 0.55 * (1 - smoothstep(0, 0.13, ax + 0.03 * Noise(r.xy * 30)))); }
    case 10: return Edge(Noise(r.xy * float2(9, 8) + (r.z > -0.05 ? 3.7 : 11)) - 0.60);
    case 11: { float2 g = r.xy / 0.05 + (r.z > -0.05 ? 0 : 7), c = floor(g), q = frac(g) - 0.5 - (float2(Hash(c), Hash(c + 9)) - 0.5) * 0.45; float s = Hash(c + 3); return Edge(0.05 + 0.13 * s * s - (abs(q.x) + abs(q.y)) * 0.62) * step(0.35, s); }
    default: return 0;
    }
}
#endif
