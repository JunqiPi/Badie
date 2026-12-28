// 画布：名字和用法照浏览器的 canvas 2D，画图代码可以一行对一行搬过来。
//
// 像素是预乘过的 RGBA，一个字节一格。边缘按真正盖住的面积算，不是撒几个点估。
// 所有缓冲都反复用：第一次画完以后，再画不产生垃圾

using System;

namespace Badie.Draw
{
    public enum Cap : byte { Butt, Round, Square }
    public enum Join : byte { Miter, Round, Bevel }
    /// <summary>网页里用到的三种；Clear 是给 ClearRect 用的</summary>
    public enum Blend : byte { SourceOver, DestinationOver, Lighter, Clear }

    /// <summary>一块整数像素的范围，右下不含</summary>
    public struct Box
    {
        public int X0, Y0, X1, Y1;
        public Box(int x0, int y0, int x1, int y1)
        {
            X0 = x0;
            Y0 = y0;
            X1 = x1;
            Y1 = y1;
        }
        public bool Empty => X1 <= X0 || Y1 <= Y0;
        public int Width => X1 - X0;
        public int Height => Y1 - Y0;
        public Box And(in Box o) => new Box(Math.Max(X0, o.X0), Math.Max(Y0, o.Y0), Math.Min(X1, o.X1), Math.Min(Y1, o.Y1));
        public Box Or(in Box o) => Empty ? o : o.Empty ? this : new Box(Math.Min(X0, o.X0), Math.Min(Y0, o.Y0), Math.Max(X1, o.X1), Math.Max(Y1, o.Y1));
    }

    public sealed partial class Canvas
    {
        public readonly int Width, Height;
        /// <summary>预乘的 RGBA。upward 时第一行是图的最下面一行，和 Unity 贴图的顺序一样，可以直接传</summary>
        public readonly byte[] Pixels;
        readonly bool upward;
        /// <summary>谁来画字；没有就跳过</summary>
        public ITextPainter Text;

        struct State
        {
            public double A, B, C, D, E, F;
            public double LineWidth, MiterLimit, Alpha;
            public Cap Cap;
            public Join Join;
            public Blend Blend;
            public Paint Fill, Stroke;
            /// <summary>用到第几层遮罩，0 是没有</summary>
            public int Clip;
            public Box Inside;
            public double Size, Spacing;
            public int Weight;
            public TextAlign Align;
        }

        State now;
        State[] saved = new State[8];
        int depth;
        Box scissor;
        /// <summary>有东西的范围：清空时只清这一块</summary>
        Box painted;
        /// <summary>从上次取走以后改过的范围</summary>
        Box dirty;

        public Canvas(int width, int height, bool upward = false)
        {
            Width = width;
            Height = height;
            this.upward = upward;
            Pixels = new byte[width * height * 4];
            scissor = Whole;
            sum = new float[width + 2];
            touched = new ulong[(width + 2 + 63) / 64];
            cover = new byte[width + 2];
            row = new uint[width];
            first = new int[height];
            Reset();
        }

        public Box Whole => new Box(0, 0, Width, Height);

        /// <summary>回到刚建好的样子（不动像素）</summary>
        public void Reset()
        {
            depth = 0;
            now = new State { A = 1, D = 1, LineWidth = 1, MiterLimit = 10, Alpha = 1, Inside = Whole, Size = 10, Weight = 400, Fill = new Rgba(0, 0, 0), Stroke = new Rgba(0, 0, 0) };
            verbs = numbers = 0;
        }

        /// <summary>只准动这一块。里面的像素和整张重画的一样，外面的不碰</summary>
        public void Limit(in Box box) => scissor = box.And(Whole);
        public void Unlimit() => scissor = Whole;

        /// <summary>取走改过的范围（图的坐标，y 朝下），传显卡时只传这一块就行</summary>
        public Box TakeDirty()
        {
            var d = dirty;
            dirty = default;
            return d;
        }

        /// <summary>整张清成透明；只清画过的地方</summary>
        public void Clear()
        {
            var b = painted.And(scissor);
            if (!b.Empty)
            {
                for (var y = b.Y0; y < b.Y1; y++) Array.Clear(Pixels, (Line(y) + b.X0) * 4, b.Width * 4);
                dirty = dirty.Or(b);
            }
            if (scissor.Width == Width && scissor.Height == Height) painted = default;
        }

        int Line(int y) => (upward ? Height - 1 - y : y) * Width;

        /// <summary>抄出来。straight：换成不预乘的（网页里除了脸，别的贴图都是这样传给显卡的）</summary>
        public void CopyTo(byte[] to, bool straight, bool upward)
        {
            for (var y = 0; y < Height; y++)
            {
                var from = Line(y) * 4;
                var at = (upward ? Height - 1 - y : y) * Width * 4;
                if (!straight)
                {
                    Buffer.BlockCopy(Pixels, from, to, at, Width * 4);
                    continue;
                }
                for (var x = 0; x < Width; x++, from += 4, at += 4)
                {
                    int a = Pixels[from + 3];
                    if (a == 255 || a == 0)
                    {
                        to[at] = Pixels[from];
                        to[at + 1] = Pixels[from + 1];
                        to[at + 2] = Pixels[from + 2];
                    }
                    else for (var k = 0; k < 3; k++) to[at + k] = (byte)Math.Min(255, (Pixels[from + k] * 255 + a / 2) / a);
                    to[at + 3] = (byte)a;
                }
            }
        }

        // ———— 状态

        public double LineWidth { get => now.LineWidth; set => now.LineWidth = value; }
        public double MiterLimit { get => now.MiterLimit; set => now.MiterLimit = value; }
        public Cap LineCap { get => now.Cap; set => now.Cap = value; }
        public Join LineJoin { get => now.Join; set => now.Join = value; }
        public double GlobalAlpha { get => now.Alpha; set => now.Alpha = value; }
        public Blend CompositeOperation { get => now.Blend; set => now.Blend = value; }
        public Paint FillStyle { get => now.Fill; set => now.Fill = value; }
        public Paint StrokeStyle { get => now.Stroke; set => now.Stroke = value; }
        public TextAlign TextAlign { get => now.Align; set => now.Align = value; }
        public double LetterSpacing { get => now.Spacing; set => now.Spacing = value; }

        public void Font(int weight, double size)
        {
            now.Weight = weight;
            now.Size = size;
        }

        public void Save()
        {
            if (depth == saved.Length) Array.Resize(ref saved, depth * 2);
            saved[depth++] = now;
        }

        public void Restore()
        {
            if (depth > 0) now = saved[--depth];
        }

        // ———— 坐标

        public void SetTransform(double a, double b, double c, double d, double e, double f)
        {
            now.A = a;
            now.B = b;
            now.C = c;
            now.D = d;
            now.E = e;
            now.F = f;
        }

        public void Transform(double a, double b, double c, double d, double e, double f) => SetTransform(
            now.A * a + now.C * b, now.B * a + now.D * b, now.A * c + now.C * d, now.B * c + now.D * d,
            now.A * e + now.C * f + now.E, now.B * e + now.D * f + now.F);

        public void Translate(double x, double y) => Transform(1, 0, 0, 1, x, y);
        public void Scale(double x, double y) => Transform(x, 0, 0, y, 0, 0);
        public void Rotate(double a)
        {
            var c = Math.Cos(a);
            var s = Math.Sin(a);
            Transform(c, s, -s, c, 0, 0);
        }

        // ———— 画

        public void Fill()
        {
            if (!Begin(now.Fill, now.Blend)) return;
            Outline();
            Sweep();
        }

        public void Stroke()
        {
            if (!(now.LineWidth > 0) || !Begin(now.Stroke, now.Blend)) return;
            Pen();
            Sweep();
        }

        /// <summary>以后只画在这个形状里面，直到 Restore</summary>
        public void Clip()
        {
            Mask();
            Outline();
            Sweep();
            // 以后只看形状那么大一块；遮罩里那以外的旧数据用不到
            now.Inside = area;
            now.Clip++;
        }

        // 直接画方块不动当前的路径（canvas 的规矩），所以不走 Rect + Fill
        void Quad(double x, double y, double w, double h)
        {
            double x0 = now.A * x + now.C * y + now.E, y0 = now.B * x + now.D * y + now.F;
            double ax = now.A * w, ay = now.B * w, bx = now.C * h, by = now.D * h;
            Edge(x0, y0, x0 + ax, y0 + ay);
            Edge(x0 + ax, y0 + ay, x0 + ax + bx, y0 + ay + by);
            Edge(x0 + ax + bx, y0 + ay + by, x0 + bx, y0 + by);
            Edge(x0 + bx, y0 + by, x0, y0);
        }

        public void FillRect(double x, double y, double w, double h)
        {
            if (!Begin(now.Fill, now.Blend)) return;
            Quad(x, y, w, h);
            Sweep();
        }

        public void ClearRect(double x, double y, double w, double h)
        {
            if (!Begin(new Rgba(0, 0, 0), Blend.Clear)) return;
            Quad(x, y, w, h);
            Sweep();
        }

        public void StrokeRect(double x, double y, double w, double h)
        {
            BeginPath();
            Rect(x, y, w, h);
            Stroke();
        }

        public void FillText(string text, double x, double y, double maxWidth = double.PositiveInfinity)
        {
            if (Text == null) return;
            var color = now.Fill.Color;
            color.A *= now.Alpha;
            Text.Paint(this, new TextCall
            {
                Text = text, X = x, Y = y, MaxWidth = maxWidth, Size = now.Size, Weight = now.Weight, Align = now.Align, Spacing = now.Spacing, Color = color,
                A = now.A, B = now.B, C = now.C, D = now.D, E = now.E, F = now.F,
            });
        }
    }
}
