using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace Badie.App
{
    /// <summary>
    /// JSON 读写。JsonUtility 不认字典和不定形状的东西，服务器回来的又都是这些。
    /// 读出来：对象 = Dictionary，数组 = List，数 = double，还有 string、bool、null。坏的 JSON 返回 null，不抛错
    /// </summary>
    public static class Json
    {
        public static object Read(string text)
        {
            if (string.IsNullOrEmpty(text)) return null;
            try
            {
                var at = 0;
                var v = Value(text, ref at, 0);
                Space(text, ref at);
                return at == text.Length ? v : null;
            }
            catch (FormatException) { return null; }
            catch (IndexOutOfRangeException) { return null; }
        }
        public static string Write(object v)
        {
            var b = new StringBuilder();
            Write(b, v);
            return b.ToString();
        }
        /// <summary>拼一个对象：Json.Of(("a", 1), ("b", "x"))</summary>
        public static Dictionary<string, object> Of(params (string Key, object Value)[] all)
        {
            var o = new Dictionary<string, object>(all.Length);
            foreach (var (k, v) in all) o[k] = v;
            return o;
        }

        // ———— 取值：没有、类型不对就给默认的，一个一个判断太啰嗦

        /// <summary>一层一层往里走：data.At("clone", "outfit", "player")</summary>
        public static object At(this object o, params string[] path)
        {
            foreach (var k in path) o = o is Dictionary<string, object> d && d.TryGetValue(k, out var v) ? v : null;
            return o;
        }
        public static string Text(this object o, string key, string or = "") => o.At(key) as string ?? or;
        public static double Num(this object o, string key, double or = 0) => o.At(key) is double d ? d : or;
        public static int Int(this object o, string key, int or = 0) => o.At(key) is double d && Math.Abs(d) < int.MaxValue ? (int)Math.Round(d) : or;
        public static bool Flag(this object o, string key) => o.At(key) is true;
        public static bool Has(this object o, string key) => o.At(key) != null;
        public static List<object> List(this object o, string key) => o.At(key) as List<object> ?? new List<object>();
        public static Dictionary<string, object> Map(this object o, string key) => o.At(key) as Dictionary<string, object> ?? new Dictionary<string, object>();

        static void Space(string s, ref int at)
        {
            while (at < s.Length && (s[at] == ' ' || s[at] == '\n' || s[at] == '\r' || s[at] == '\t')) at++;
        }
        static object Value(string s, ref int at, int deep)
        {
            if (deep > 64) throw new FormatException();
            Space(s, ref at);
            switch (s[at])
            {
                case '{':
                {
                    var o = new Dictionary<string, object>();
                    at++;
                    Space(s, ref at);
                    if (s[at] == '}') { at++; return o; }
                    while (true)
                    {
                        Space(s, ref at);
                        var k = Words(s, ref at);
                        Space(s, ref at);
                        if (s[at++] != ':') throw new FormatException();
                        o[k] = Value(s, ref at, deep + 1);
                        Space(s, ref at);
                        var c = s[at++];
                        if (c == '}') return o;
                        if (c != ',') throw new FormatException();
                    }
                }
                case '[':
                {
                    var a = new List<object>();
                    at++;
                    Space(s, ref at);
                    if (s[at] == ']') { at++; return a; }
                    while (true)
                    {
                        a.Add(Value(s, ref at, deep + 1));
                        Space(s, ref at);
                        var c = s[at++];
                        if (c == ']') return a;
                        if (c != ',') throw new FormatException();
                    }
                }
                case '"': return Words(s, ref at);
                case 't': return Name(s, ref at, "true", true);
                case 'f': return Name(s, ref at, "false", false);
                case 'n': return Name(s, ref at, "null", null);
            }
            var from = at;
            while (at < s.Length && "+-0123456789.eE".IndexOf(s[at]) >= 0) at++;
            return double.Parse(s.Substring(from, at - from), NumberStyles.Float, CultureInfo.InvariantCulture);
        }
        static object Name(string s, ref int at, string name, object v)
        {
            if (string.CompareOrdinal(s, at, name, 0, name.Length) != 0) throw new FormatException();
            at += name.Length;
            return v;
        }
        static string Words(string s, ref int at)
        {
            if (s[at++] != '"') throw new FormatException();
            var b = new StringBuilder();
            while (true)
            {
                var c = s[at++];
                if (c == '"') return b.ToString();
                if (c != '\\') { b.Append(c); continue; }
                c = s[at++];
                switch (c)
                {
                    case 'n': b.Append('\n'); break;
                    case 't': b.Append('\t'); break;
                    case 'r': b.Append('\r'); break;
                    case 'b': b.Append('\b'); break;
                    case 'f': b.Append('\f'); break;
                    case 'u':
                        if (at + 4 > s.Length) throw new FormatException();
                        b.Append((char)ushort.Parse(s.Substring(at, 4), NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture));
                        at += 4;
                        break;
                    default: b.Append(c); break;
                }
            }
        }
        static void Write(StringBuilder b, object v)
        {
            switch (v)
            {
                case null: b.Append("null"); break;
                case bool t: b.Append(t ? "true" : "false"); break;
                case string s:
                    b.Append('"');
                    foreach (var c in s)
                    {
                        if (c == '"' || c == '\\') b.Append('\\').Append(c);
                        else if (c < ' ') b.Append("\\u").Append(((int)c).ToString("x4"));
                        else b.Append(c);
                    }
                    b.Append('"');
                    break;
                case double d: b.Append(double.IsNaN(d) || double.IsInfinity(d) ? "null" : d.ToString("R", CultureInfo.InvariantCulture)); break;
                case float f: b.Append(float.IsNaN(f) || float.IsInfinity(f) ? "null" : f.ToString("R", CultureInfo.InvariantCulture)); break;
                case System.Collections.IDictionary o:
                {
                    b.Append('{');
                    var first = true;
                    foreach (System.Collections.DictionaryEntry e in o)
                    {
                        if (!first) b.Append(',');
                        first = false;
                        Write(b, (string)e.Key);
                        b.Append(':');
                        Write(b, e.Value);
                    }
                    b.Append('}');
                    break;
                }
                case System.Collections.IEnumerable a:
                {
                    b.Append('[');
                    var first = true;
                    foreach (var x in a)
                    {
                        if (!first) b.Append(',');
                        first = false;
                        Write(b, x);
                    }
                    b.Append(']');
                    break;
                }
                case IFormattable n: b.Append(n.ToString(null, CultureInfo.InvariantCulture)); break;
                default: throw new ArgumentException("写不成 JSON：" + v.GetType());
            }
        }
    }
}
