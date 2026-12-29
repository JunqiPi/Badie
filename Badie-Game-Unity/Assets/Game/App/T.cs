using System.Collections.Generic;
using System.Text;
using UnityEngine;

namespace Badie.App
{
    /// <summary>界面文字：英文原文就是 key，和网页版共用译文（Make.Setup 从网页的 locales 里只挑用得到的抄过来）</summary>
    public static class T
    {
        static readonly Dictionary<string, string> words = new();
        public static string Language { get; private set; } = "en";

#if BADIE_CN
        /// <summary>国内版只说简体中文</summary>
        public static string Phone() => "zh-Hans";
#else
        public static string Phone() => Application.systemLanguage switch
        {
            SystemLanguage.ChineseSimplified or SystemLanguage.Chinese => "zh-Hans",
            SystemLanguage.ChineseTraditional => "zh-Hant",
            SystemLanguage.Japanese => "ja",
            SystemLanguage.Korean => "ko",
            SystemLanguage.Indonesian => "id",
            SystemLanguage.Thai => "th",
            SystemLanguage.Vietnamese => "vi",
            SystemLanguage.Hindi => "hi",
            // Unity 不认识马来语，问系统
#if UNITY_ANDROID && !UNITY_EDITOR
            _ => Droid.Language == "ms" ? "ms" : "en",
#else
            _ => System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "ms" ? "ms" : "en",
#endif
        };
#endif

        public static void Load(string language)
        {
            Language = language;
            words.Clear();
            var file = language == "en" ? null : Resources.Load<TextAsset>("words/" + language);
            if (file) Read(file.text);
        }

        public static string Say(string key, params (string name, object value)[] with)
        {
            var text = words.TryGetValue(key, out var w) ? w : key;
            if (text.IndexOf('|') >= 0)
            {
                var forms = text.Split('|');
                var one = with.Length > 0 && with[0].value is int n && n == 1;
                text = forms[one ? 0 : forms.Length - 1];
            }
            foreach (var (name, value) in with) text = text.Replace("{" + name + "}", value.ToString());
            return text;
        }

        /// <summary>只有一层、全是字的 JSON</summary>
        static void Read(string s)
        {
            var at = 0;
            string key = null;
            var b = new StringBuilder();
            while (at < s.Length)
            {
                if (s[at++] != '"') continue;
                b.Clear();
                for (; s[at] != '"'; at++)
                {
                    if (s[at] != '\\') b.Append(s[at]);
                    else if (s[++at] == 'u')
                    {
                        b.Append((char)System.Convert.ToInt32(s.Substring(at + 1, 4), 16));
                        at += 4;
                    }
                    else b.Append(s[at] == 'n' ? '\n' : s[at]);
                }
                at++;
                if (key == null) key = b.ToString();
                else
                {
                    words[key] = b.ToString();
                    key = null;
                }
            }
        }
    }
}
