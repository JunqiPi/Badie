#if !BADIE_CN
using System;
using System.Collections.Generic;
using Badie.App;

namespace Badie.Editor
{
    /// <summary>
    /// 截图、自动测试用的假服务器：不上网，按路径里的函数名自己答。Shell.Drive 加 -fake 就用它。
    /// 每条线在自己的 Fakes.*.cs 里登记：static partial void 那几个，或者直接 Fakes.On["game_open"] = body => …
    /// </summary>
    public static partial class Fakes
    {
        /// <summary>函数名（路径最后一段，问号前面）→ 怎么答。body 是发过来的对象</summary>
        public static readonly Dictionary<string, Func<object, object>> On = new();
        /// <summary>要出错的：函数名 → 错误代码</summary>
        public static readonly Dictionary<string, string> Wrong = new();

        public static void Use()
        {
            Account();
            Online();
            Points();
            Daily();
            Cloud.Fake = (path, body) =>
            {
                var name = path.Split('?')[0];
                name = name.Substring(name.LastIndexOf('/') + 1);
                if (Wrong.TryGetValue(name, out var code)) return new Answer { Status = 400, Code = code };
                if (name == "verify" && (body.Text("type") != "signup" || body.Text("token") != "123456"))
                    return new Answer { Status = 403, Code = "otp_expired" };
                return On.TryGetValue(name, out var f) ? new Answer { Ok = true, Status = 200, Data = Json.Read(Json.Write(f(body))) } : new Answer { Status = 404, Code = "failed" };
            };
        }
        static partial void Account();
        static partial void Online();
        static partial void Points();
        static partial void Daily();
    }
}
#endif
