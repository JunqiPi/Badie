// 上色：盖住几分 × 遮罩 × 颜色，按混合方式落到像素上

using System;
using System.Runtime.InteropServices;

namespace Badie.Draw
{
    public sealed partial class Canvas
    {
        // 每多套一层 Clip 用一张遮罩，用到才建，建了就留着
        byte[][] masks = new byte[2][];
        bool masking;
        byte[] mask;

        Blend blend;
        uint solid;
        Gradient ramp;
        /// <summary>渐变这一行的颜色</summary>
        readonly uint[] row;
        // 渐变：屏幕上的点换回渐变自己的坐标
        double ua, ub, uc, va, vb, vc;

        bool Begin(in Paint paint, Blend how)
        {
            masking = false;
            blend = how;
            mask = now.Clip > 0 ? masks[now.Clip] : null;
            ramp = paint.Ramp;
            var box = now.Inside.And(scissor);
            if (ramp == null)
            {
                solid = paint.Color.Packed(now.Alpha);
                if (how == Blend.Clear) solid = 0xff000000;
                return Start(box) && solid != 0;
            }
            ramp.Prepare(now.Alpha);
            if (ramp.Fades && how != Blend.Clear)
            {
                // 圈外全透明，只看圈里
                double r = ramp.R1, x = now.A * ramp.X0 + now.C * ramp.Y0 + now.E, y = now.B * ramp.X0 + now.D * ramp.Y0 + now.F;
                double w = r * Length(now.A, now.C), h = r * Length(now.B, now.D);
                box = box.And(new Box((int)Math.Floor(x - w), (int)Math.Floor(y - h), (int)Math.Ceiling(x + w), (int)Math.Ceiling(y + h)));
            }
            var det = 1 / (now.A * now.D - now.B * now.C);
            double ia = now.D * det, ic = -now.C * det, ib = -now.B * det, id = now.A * det;
            double e = -(ia * now.E + ic * now.F), f = -(ib * now.E + id * now.F);
            if (ramp.Round)
            {
                ua = ia;
                ub = ic;
                uc = e - ramp.X0;
                va = ib;
                vb = id;
                vc = f - ramp.Y0;
            }
            else
            {
                double dx = ramp.X1 - ramp.X0, dy = ramp.Y1 - ramp.Y0, l = dx * dx + dy * dy;
                dx /= l;
                dy /= l;
                ua = ia * dx + ib * dy;
                ub = ic * dx + id * dy;
                uc = (e - ramp.X0) * dx + (f - ramp.Y0) * dy;
            }
            return Start(box);
        }

        void Mask()
        {
            masking = true;
            var old = now.Clip;
            mask = old > 0 ? masks[old] : null;
            if (old + 1 >= masks.Length) Array.Resize(ref masks, masks.Length * 2);
            masks[old + 1] ??= new byte[Width * Height];
            Start(now.Inside.And(scissor));
        }

        static uint Dim(uint c, uint k)
        {
            var a = (c & 0xff00ff) * k + 0x800080;
            var b = ((c >> 8) & 0xff00ff) * k + 0x800080;
            a = (a + ((a >> 8) & 0xff00ff)) >> 8 & 0xff00ff;
            b = b + ((b >> 8) & 0xff00ff) & 0xff00ff00;
            return a | b;
        }

        static uint Plus(uint a, uint b)
        {
            uint lo = (a & 0xff00ff) + (b & 0xff00ff), hi = ((a >> 8) & 0xff00ff) + ((b >> 8) & 0xff00ff);
            lo |= 0x1000100 - ((lo >> 8) & 0xff00ff);
            hi |= 0x1000100 - ((hi >> 8) & 0xff00ff);
            return lo & 0xff00ff | (hi & 0xff00ff) << 8;
        }

        static uint One(uint d, uint s, Blend how)
        {
            switch (how)
            {
                case Blend.SourceOver: return s + Dim(d, 255 - (s >> 24));
                case Blend.DestinationOver: return d + Dim(s, 255 - (d >> 24));
                case Blend.Lighter: return Plus(s, d);
                default: return Dim(d, 255 - (s >> 24));
            }
        }

        /// <summary>一段盖得一样多的：形状的里面</summary>
        void Even(int y, int x0, int x1, int level)
        {
            if (x0 < area.X0) x0 = area.X0;
            if (x1 > area.X1) x1 = area.X1;
            var n = x1 - x0;
            if (n <= 0) return;
            if (!masking && level == 255 && mask != null)
            {
                // 遮罩本身就是盖住几分
                Lay(y, x0, mask.AsSpan(y * Width + x0, n));
                return;
            }
            if (masking || mask != null || ramp != null)
            {
                Array.Fill(cover, (byte)level, x0, n);
                Mixed(y, x0, x1);
                return;
            }
            var to = MemoryMarshal.Cast<byte, uint>(Pixels.AsSpan((Line(y) + x0) * 4, n * 4));
            var s = level == 255 ? solid : Dim(solid, (uint)level);
            if (blend == Blend.SourceOver)
            {
                var k = 255 - (s >> 24);
                if (k == 0) to.Fill(s);
                else for (var i = 0; i < to.Length; i++) to[i] = to[i] == 0 ? s : s + Dim(to[i], k);
            }
            else if (blend == Blend.DestinationOver)
            {
                for (var i = 0; i < to.Length; i++)
                {
                    var d = to[i];
                    if (d == 0) to[i] = s;
                    else if (d >> 24 != 255) to[i] = d + Dim(s, 255 - (d >> 24));
                }
            }
            else for (var i = 0; i < to.Length; i++) to[i] = One(to[i], s, blend);
        }

        /// <summary>一段每格盖得不一样的（cover 里）</summary>
        void Mixed(int y, int x0, int x1)
        {
            if (x0 < area.X0) x0 = area.X0;
            if (x1 > area.X1) x1 = area.X1;
            var n = x1 - x0;
            if (n <= 0) return;
            var c = cover.AsSpan(x0, n);
            if (mask != null)
            {
                var m = mask.AsSpan(y * Width + x0, n);
                for (var i = 0; i < c.Length; i++)
                {
                    var v = c[i] * m[i] + 128;
                    c[i] = (byte)((v + (v >> 8)) >> 8);
                }
            }
            if (masking)
            {
                c.CopyTo(masks[now.Clip + 1].AsSpan(y * Width + x0, n));
                return;
            }
            Lay(y, x0, c);
        }

        void Lay(int y, int x0, ReadOnlySpan<byte> c)
        {
            var n = c.Length;
            var to = MemoryMarshal.Cast<byte, uint>(Pixels.AsSpan((Line(y) + x0) * 4, n * 4));
            if (ramp != null)
            {
                Shade(y, x0, n);
                var src = row.AsSpan(0, to.Length);
                for (var i = 0; i < src.Length; i++)
                {
                    var s = src[i];
                    if (s == 0) continue;
                    uint k = c[i], d = to[i];
                    if (k != 255) s = Dim(s, k);
                    if (blend != Blend.SourceOver) to[i] = One(d, s, blend);
                    else to[i] = d == 0 ? s : s + Dim(d, 255 - (s >> 24));
                }
                return;
            }
            if (blend != Blend.SourceOver)
            {
                for (var i = 0; i < to.Length; i++)
                    if (c[i] != 0) to[i] = One(to[i], c[i] == 255 ? solid : Dim(solid, c[i]), blend);
                return;
            }
            var ink = solid;
            var full = ink >> 24 == 255 ? 255u : 256u;
            for (var i = 0; i < to.Length; i++)
            {
                uint k = c[i];
                if (k == full) to[i] = ink;
                else if (k != 0)
                {
                    var s = k == 255 ? ink : Dim(ink, k);
                    to[i] = s + Dim(to[i], 255 - (s >> 24));
                }
            }
        }

        void Shade(int y, int x, int n)
        {
            var table = ramp.Table;
            const int end = Gradient.Steps - 1;
            var u = (float)(ua * (x + 0.5) + ub * (y + 0.5) + uc);
            var du = (float)ua;
            if (!ramp.Round)
            {
                if (du == 0)
                {
                    Array.Fill(row, table[Slot(u * end)], 0, n);
                    return;
                }
                for (var i = 0; i < n; i++) row[i] = table[Slot((u + du * i) * end)];
                return;
            }
            var v = (float)(va * (x + 0.5) + vb * (y + 0.5) + vc);
            var dv = (float)va;
            float k = (float)(end / (ramp.R1 - ramp.R0)), from = (float)ramp.R0;
            var line = row.AsSpan(0, n);
            if (dv == 0 && from == 0 && table[end] == 0)
            {
                // 脸蛋上的两团红：没转没斜，圈外是空的，走这条快一倍
                var bb = v * v;
                const float edge = (float)end * end;
                var kk = k * k;
                for (var i = 0; i < line.Length; i++)
                {
                    var a = u + du * i;
                    var q = (a * a + bb) * kk;
                    line[i] = q < edge ? table[(int)(MathF.Sqrt(q) + 0.5f)] : 0;
                }
                return;
            }
            for (var i = 0; i < n; i++)
            {
                float a = u + du * i, b = v + dv * i;
                row[i] = table[Slot((MathF.Sqrt(a * a + b * b) - from) * k)];
            }
        }

        static int Slot(float t) => t <= 0 ? 0 : t >= Gradient.Steps - 1 ? Gradient.Steps - 1 : (int)(t + 0.5f);
    }
}
