// 字不在这一层画：这里只管写什么、多大、放哪；字形由画面层按自己的字体来

namespace Badie.Draw
{
    public enum TextAlign { Left, Center, Right }

    public struct TextCall
    {
        public string Text;
        /// <summary>对齐点。竖直方向一律对着字的正中（textBaseline = middle）</summary>
        public double X, Y;
        /// <summary>最宽多少，超过就横着压扁；没有限制是正无穷</summary>
        public double MaxWidth;
        /// <summary>字号（像素）和粗细（900 最粗）</summary>
        public double Size;
        public int Weight;
        public TextAlign Align;
        /// <summary>字和字之间多空几像素</summary>
        public double Spacing;
        public Rgba Color;
        /// <summary>画布上的位置 = (A·x + C·y + E, B·x + D·y + F)，y 朝下</summary>
        public double A, B, C, D, E, F;
    }

    public interface ITextPainter
    {
        /// <summary>按顺序叫：有的字上面还要再盖东西（广告板的拼缝），最好当场画进 canvas（可以拿字形的轮廓走 MoveTo / LineTo / Fill）</summary>
        void Paint(Canvas canvas, in TextCall call);
    }
}
