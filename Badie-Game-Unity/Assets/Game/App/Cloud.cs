#if !BADIE_CN
using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.Networking;
#if UNITY_IOS && !UNITY_EDITOR
using System.Runtime.InteropServices;
#endif

namespace Badie.App
{
    /// <summary>服务器的回答。Code：数据库函数抛的错（'invalid_cup' 这种），连不上是 "offline"</summary>
    public sealed class Answer
    {
        public bool Ok;
        public int Status;
        public object Data;
        public string Code = "";
        public bool Offline => Code == "offline";
        /// <summary>话已经发出去了，没等到回答：那边可能办了，也可能没办</summary>
        public bool Unsure;
    }

    /// <summary>
    /// 和 Badie 的 Supabase 说话：和网站同一个后端、同一个账号。令牌存在钥匙串里，快过期自己换。
    /// 都在主线程上调；等的时候画面照走
    /// </summary>
    public static class Cloud
    {
        /// <summary>都是公开的：网页里也写着。能做什么由数据库的权限管</summary>
        public static string Url = "https://yeffnjdpjejlplqryjfx.supabase.co";
        public static string Key = "sb_publishable_oTHxEWYt2Gg8omKs98IHoQ_jNM0Blig";
        /// <summary>测试用：不真的上网，按函数名自己答。返回 null 就当断网</summary>
        public static Func<string, object, Answer> Fake;

        static string access = "", refresh = "";
        static double until;
        static Task<bool> renewing;

        /// <summary>登录的是谁；空的 = 没登录</summary>
        public static string User { get; private set; } = "";
        public static string Email { get; private set; } = "";
        public static bool In => User != "";
        /// <summary>登录了、退出了、换了人</summary>
        public static event Action Changed;

        static double Clock => (DateTime.UtcNow - DateTime.UnixEpoch).TotalSeconds;

        /// <summary>打开 App 时叫一次：上次登录过就还登着</summary>
        public static void Wake()
        {
            if (Fake != null) return;
            var s = Json.Read(Vault.Read());
            if (s == null || s.Text("refresh") == "") return;
            (access, refresh, until, User, Email) = (s.Text("access"), s.Text("refresh"), s.Num("until"), s.Text("user"), s.Text("email"));
        }

        /// <summary>登录成功、换了新令牌：data 是 /auth/v1/token 的回答</summary>
        public static bool Enter(object data)
        {
            var who = data.At("user").Text("id");
            if (data.Text("access_token") == "" || who == "") return false;
            var was = User;
            (access, refresh, until, User, Email) = (data.Text("access_token"), data.Text("refresh_token"), Clock + data.Num("expires_in", 3600), who, data.At("user").Text("email"));
            if (Fake == null) Vault.Write(Json.Write(Json.Of(("access", access), ("refresh", refresh), ("until", until), ("user", User), ("email", Email))));
            if (was != who) Changed?.Invoke();
            return true;
        }
        /// <summary>退出。tell：告诉服务器这个令牌作废（账号已经删了就不用）</summary>
        public static void Leave(bool tell = true)
        {
            if (!In) return;
            if (tell && access != "") _ = Send("POST", "/auth/v1/logout?scope=local", null, access);
            (access, refresh, until, User, Email) = ("", "", 0, "", "");
            if (Fake == null) Vault.Write("");
            Changed?.Invoke();
        }

        /// <summary>现在能用的令牌；没登录是空的。快过期先换一个</summary>
        public static async Task<string> Token()
        {
            if (!In) return "";
            if (Clock > until - 60) await Renew();
            return access;
        }
        static Task<bool> Renew()
        {
            // 同时来几个请求，只换一次：旧的 refresh 用过一次就作废
            if (renewing is { IsCompleted: false }) return renewing;
            return renewing = Go();
            static async Task<bool> Go()
            {
                var a = await Send("POST", "/auth/v1/token?grant_type=refresh_token", Json.Of(("refresh_token", refresh)), "");
                if (a.Ok) return Enter(a.Data);
                // 断网、服务器忙都不算；明确说这个令牌不行了才退出
                if (a.Status == 400 || a.Status == 401 || a.Status == 403) Leave(false);
                return false;
            }
        }

        /// <summary>调数据库函数</summary>
        public static Task<Answer> Rpc(string name, params (string Key, object Value)[] args) => Ask("POST", "/rest/v1/rpc/" + name, Json.Of(args));
        /// <summary>读一张表：Get("profiles?select=nickname&id=eq." + Cloud.User)</summary>
        public static Task<Answer> Get(string query) => Ask("GET", "/rest/v1/" + query, null);
        /// <summary>调 edge function</summary>
        public static Task<Answer> Function(string name, object body, string method = "POST") => Ask(method, "/functions/v1/" + name, body);
        /// <summary>登录用的：不带自己的令牌</summary>
        public static Task<Answer> Auth(string path, object body, string method = "POST") => Send(method, "/auth/v1/" + path, body, "");

        /// <summary>带着登录的令牌问；令牌刚好失效就换一个再问一次</summary>
        public static async Task<Answer> Ask(string method, string path, object body)
        {
            var a = await Send(method, path, body, await Token());
            if (a.Status == 401 && In && await Renew()) a = await Send(method, path, body, access);
            return a;
        }

        static Task<Answer> Send(string method, string path, object body, string token)
        {
            if (Fake != null) return Task.FromResult(Fake(path, body) ?? new Answer { Code = "offline" });
            var done = new TaskCompletionSource<Answer>();
            var r = new UnityWebRequest(Url + path, method) { downloadHandler = new DownloadHandlerBuffer(), timeout = 20 };
            r.SetRequestHeader("apikey", Key);
            if (token != "") r.SetRequestHeader("Authorization", "Bearer " + token);
            if (method != "GET")
            {
                r.uploadHandler = new UploadHandlerRaw(System.Text.Encoding.UTF8.GetBytes(Json.Write(body ?? new Dictionary<string, object>())));
                r.SetRequestHeader("Content-Type", "application/json");
            }
            r.SendWebRequest().completed += _ =>
            {
                var a = new Answer { Status = (int)r.responseCode, Ok = r.result == UnityWebRequest.Result.Success, Data = Json.Read(r.downloadHandler.text) };
                if (r.result == UnityWebRequest.Result.ConnectionError || r.responseCode == 0) (a.Code, a.Unsure) = ("offline", r.uploadedBytes > 0);
                // 数据库函数的错在 message，登录的错在 error_code，edge function 的在 message
                else if (!a.Ok) a.Code = a.Data.Text("error_code", a.Data.Text("message", a.Data.Text("msg", a.Data.Text("error", "failed"))));
                r.Dispose();
                done.SetResult(a);
            };
            return done.Task;
        }
    }

    /// <summary>
    /// 令牌存在哪：iPhone 上是钥匙串（Plugins/iOS/Vault.mm）；安卓先存在应用自己的文件夹里（SharedPreferences，别的应用读不到，
    /// 清单里关了备份），以后换成 Keystore 加密；电脑上试玩存在普通设置里
    /// </summary>
    static class Vault
    {
#if UNITY_IOS && !UNITY_EDITOR
        [DllImport("__Internal")] static extern void BadieVaultWrite(string text);
        [DllImport("__Internal")] static extern string BadieVaultRead();
        public static void Write(string text) => BadieVaultWrite(text);
        public static string Read() => BadieVaultRead() ?? "";
#else
        public static void Write(string text)
        {
            PlayerPrefs.SetString("badie-vault", text);
            PlayerPrefs.Save();
        }
        public static string Read() => PlayerPrefs.GetString("badie-vault", "");
#endif
    }
}
#endif
