// 读网页版的 .bin 文件：开头四个字母、四个字节的长度、一段 JSON 目录，后面是数据。整个文件可能又用 gzip 压过。
//
// JSON 自己读：Unity 里没有不靠引擎的 JSON 库；这里只用得到最简单的那些

using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Text;

namespace Badie.Motion
{
    /// <summary>JSON 里的一个值：数、字、是非、列表、一格一格的表</summary>
    internal sealed class Json
    {
        double number;
        string text;
        bool yes;
        List<Json> list;
        Dictionary<string, Json> table;

        public double Number => number;
        public int Int => (int)number;
        public string Text => text;
        public bool Yes => yes;
        public int Count => list == null ? 0 : list.Count;
        public Json this[int i] => list[i];
        /// <summary>没有这一格就是 null</summary>
        public Json this[string key] => table != null && table.TryGetValue(key, out var v) ? v : null;

        public V3 V3 => new V3(list[0].number, list[1].number, list[2].number);
        public Quat Quat => new Quat(list[0].number, list[1].number, list[2].number, list[3].number);

        public static Json Read(string s)
        {
            var at = 0;
            return Value(s, ref at);
        }

        static void Skip(string s, ref int at)
        {
            while (at < s.Length && (s[at] <= ' ' || s[at] == ',' || s[at] == ':')) at++;
        }

        static Json Value(string s, ref int at)
        {
            Skip(s, ref at);
            var v = new Json();
            switch (s[at])
            {
                case '{':
                    v.table = new Dictionary<string, Json>();
                    at++;
                    for (Skip(s, ref at); s[at] != '}'; Skip(s, ref at))
                    {
                        var key = Quoted(s, ref at);
                        v.table[key] = Value(s, ref at);
                    }
                    at++;
                    return v;
                case '[':
                    v.list = new List<Json>();
                    at++;
                    for (Skip(s, ref at); s[at] != ']'; Skip(s, ref at)) v.list.Add(Value(s, ref at));
                    at++;
                    return v;
                case '"': v.text = Quoted(s, ref at); return v;
                case 't': at += 4; v.yes = true; return v;
                case 'f': at += 5; return v;
                case 'n': at += 4; return v;
                default: v.number = Digits(s, ref at); return v;
            }
        }

        static string Quoted(string s, ref int at)
        {
            var b = new StringBuilder();
            for (at++; s[at] != '"'; at++)
            {
                if (s[at] != '\\')
                {
                    b.Append(s[at]);
                    continue;
                }
                at++;
                if (s[at] == 'u')
                {
                    b.Append((char)Convert.ToInt32(s.Substring(at + 1, 4), 16));
                    at += 4;
                }
                else b.Append(s[at] == 'n' ? '\n' : s[at] == 't' ? '\t' : s[at]);
            }
            at++;
            return b.ToString();
        }

        /// <summary>
        /// 不用 double.Parse：它随系统语言变，Unity 里的那份末位也不保证。
        /// 十五位以内的数，整数除以十的几次方就是最准的那个
        /// </summary>
        static double Digits(string s, ref int at)
        {
            var minus = s[at] == '-';
            if (minus) at++;
            long n = 0;
            int after = 0, power = 0;
            var point = false;
            for (; at < s.Length; at++)
            {
                var c = s[at];
                if (c == '.') point = true;
                else if (c >= '0' && c <= '9')
                {
                    n = n * 10 + (c - '0');
                    if (point) after++;
                }
                else break;
            }
            if (at < s.Length && (s[at] == 'e' || s[at] == 'E'))
            {
                at++;
                var down = s[at] == '-';
                if (down || s[at] == '+') at++;
                for (; at < s.Length && s[at] >= '0' && s[at] <= '9'; at++) power = power * 10 + (s[at] - '0');
                if (down) power = -power;
            }
            power -= after;
            double ten = 1;
            for (var i = Math.Abs(power); i > 0; i--) ten *= 10;
            var x = power < 0 ? n / ten : n * ten;
            return minus ? -x : x;
        }
    }

    /// <summary>打开了的文件</summary>
    internal sealed class Packed
    {
        public readonly byte[] Bytes;
        public readonly Json Head;
        /// <summary>数据从第几个字节开始</summary>
        public readonly int Start;

        public Packed(byte[] file)
        {
            // 1f 8b = gzip 的开头。已经解开的也收
            if (file.Length > 2 && file[0] == 0x1f && file[1] == 0x8b)
            {
                using (var zip = new GZipStream(new MemoryStream(file), CompressionMode.Decompress))
                using (var all = new MemoryStream(file.Length * 4))
                {
                    zip.CopyTo(all);
                    file = all.ToArray();
                }
            }
            Bytes = file;
            var length = BitConverter.ToInt32(file, 4);
            Head = Json.Read(Encoding.UTF8.GetString(file, 8, length));
            Start = 8 + length;
        }
    }
}
