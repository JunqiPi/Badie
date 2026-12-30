#if !BADIE_CN
using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.UIElements;
using static Badie.App.T;
#if UNITY_IOS && !UNITY_EDITOR
using System.Runtime.InteropServices;
#endif

namespace Badie.App
{
    /// <summary>账号：和网站、Badie 的 App 是同一个。登录、起昵称、退出、删掉</summary>
    public static class Account
    {
        /// <summary>
        /// “通过 Google 继续”。Google 的客户端号要跟着包名走：给游戏的包名建好一个、填在 Client 里、也加进 Supabase 的 Google 设置，再打开。
        /// 没弄好就开着，点了只会报错
        /// </summary>
        public static readonly bool Google = false;
        public const string Client = "";

        /// <summary>要登录才能做的事。登录着就直接做；没登录先登录，成了回到原来那一页再做。named：还要有昵称（榜上、线上要显示）</summary>
        public static void Ask(App app, Action then, bool named = false)
        {
            if (app.Save.Local && !Cloud.In)
            {
                then();
                return;
            }
            var was = app.Page;
            void Done(bool ok)
            {
                app.Go(was, false);
                app.Fresh();
                if (ok) then();
            }
            // 新来的可以先不起昵称；非要昵称的事就先不做
            if (!Cloud.In) app.Go(new SignIn(app, ok => Done(ok && !(named && Sync.Nameless))));
            else if (named && app.Save.Nick == "") Name(app, Done);
            else then();
        }
        static async void Name(App app, Action<bool> done)
        {
            var was = app.Page;
            if (await Sync.Named()) done(true);
            else if (app && app.Page == was) app.Go(new Naming(app, "", done));
        }

        /// <summary>设置页里的一行</summary>
        public static Slab Row(App app)
        {
            var row = new Slab(Tone.White, 2).Size(null, 50).Pad(20, 0).Gap(top: 4);
            if (!Cloud.In) return row.With(Ui.Word(Say("Account"), 17).Grow(), new Slab(Tone.Lime, 2).Size(null, 30).Pad(14, 0).With(Ui.Word(Say("Sign in"), 14))).Press(() => Ask(app, () => { }));
            var who = app.Save.Nick != "" ? app.Save.Nick : Cloud.Email;
            return row.With(Ui.Word(Say("Account"), 17).Gap(right: 12), Right(Ui.Word(who, Ui.Fit(who, 14, 170), Tone.Soft)), new Icon("chevronRight", 14).Gap(8)).Press(() => app.Go(new Passport(app)));
        }
        static VisualElement Right(VisualElement e)
        {
            var box = Ui.Row(e).Grow();
            box.style.justifyContent = Justify.FlexEnd;
            return box;
        }

        public static bool Clean(string nick) => !Regex.IsMatch(nick, "https?:|www\\.|@|\\d{5,}", RegexOptions.IgnoreCase);
        /// <summary>几个字：表情在 C# 里算两个，数据库里算一个</summary>
        public static int Long(string nick)
        {
            var n = 0;
            foreach (var c in nick) if (!char.IsLowSurrogate(c)) n++;
            return n;
        }
    }

    /// <summary>账号这几页的样子：和设置页一样，画面暗下去，中间一栏。横着拿时分两栏</summary>
    public abstract class Desk : Page
    {
        readonly VisualElement wrong = new();
        readonly List<VisualElement> locked = new();
        protected bool Busy { get; private set; }
        protected Desk(App app) : base(app)
        {
            pickingMode = PickingMode.Position;
            this.Pin(0, 0, 0, 0);
            this.Shade(0.8f);
            style.alignItems = Align.Center;
            style.justifyContent = Justify.Center;
        }
        /// <summary>转了方向：原样再排一次</summary>
        public abstract Page Again();

        protected float Wide => Lying ? 320 : Mathf.Min(360, App.Size.x - 40);
        protected VisualElement Title(string text)
        {
            var title = new Big(Ui.Fit(text, Lying ? 36 : 44, Wide - 10), Color.white) { Text = text };
            title.style.alignSelf = Align.FlexStart;
            return title;
        }
        protected void Lay(VisualElement[] first, VisualElement[] second)
        {
            VisualElement box;
            if (Lying)
            {
                box = Ui.Row(Ui.Column(first).Size(Wide), Ui.Column(second).Size(Wide).Gap(left: 22));
                box.style.alignItems = Align.FlexStart;
            }
            else box = Ui.Column(first).With(second).Size(Wide);
            // 出错的那句话放最上面，不挤动按钮
            Add(wrong.Pin(App.Safe.xMin + 14, App.Safe.yMin + 10, App.Size.x - App.Safe.xMax + 14));
            wrong.pickingMode = PickingMode.Ignore;
            wrong.style.alignItems = Align.Center;
            Add(box);
            var i = 0;
            foreach (var e in box.Children()) e.Slide(i % 2 == 0 ? -70 : 70, 0, 0.3f, 0.03f * i++);
        }
        /// <summary>等回答的时候这些按不动</summary>
        protected E Lock<E>(E e) where E : VisualElement
        {
            locked.Add(e);
            return e;
        }
        protected void Wait(bool on)
        {
            Busy = on;
            foreach (var e in locked)
            {
                e.SetEnabled(!on);
                e.style.opacity = on ? 0.55f : 1;
            }
            if (on) wrong.Clear();
        }
        protected void Wrong(string text)
        {
            Wait(false);
            wrong.Clear();
            if (text == "") return;
            var words = Ui.Text(text, 15);
            words.style.maxWidth = Mathf.Min(420, App.Size.x - 90);
            var s = new Slab(Tone.Coral, 2, 4) { Tilt = 0.08f }.Pad(20, 10).With(words);
            wrong.Add(s);
            s.Slide(0, -24, 0.26f);
        }

        // 登录、注册、重发邮件都需要新的人机验证。离开页面后不再代用户发请求。
        protected async Task<Answer> EmailRequest(string path, Dictionary<string, object> fields)
        {
            var human = await Native.Human();
            if (panel == null) return null;
            if (human.Flag("cancel")) Wrong("");
            else if (human.Text("error") == "offline") Wrong(Say("Couldn’t connect. Check your network and try again."));
            else if (!human.Has("token")) Wrong(Say("Something went wrong. Try again in a moment."));
            else
            {
                if (human.Text("token") != "")
                    fields["gotrue_meta_security"] = Json.Of(("captcha_token", human.Text("token")));
                var reply = await Cloud.Auth(path, fields);
                if (panel != null) return reply;
            }
            return null;
        }

        protected async Task Enter(Answer a, string name, Action<bool> done)
        {
            if (panel == null) return;
            if (!a.Ok || !Cloud.Enter(a.Data))
            {
                Wrong(Sync.Problem(a));
                return;
            }
            var named = await Sync.Named();
            if (panel == null) return;
            if (named) done(true);
            else App.Go(new Naming(App, name, _ => done(true)));
        }

        /// <summary>打字的一格</summary>
        internal static (Slab Box, TextField Field) Input(string hint, string value, TouchScreenKeyboardType keys, bool secret, Action enter)
        {
            var field = new TextField { value = value, isPasswordField = secret, keyboardType = keys, autoCorrection = false, maxLength = 254 };
            field.textEdition.placeholder = hint;
            field.Gap().Grow();
            field.selectAllOnFocus = false;
            var inner = field.Q(TextField.textInputUssName);
            var s = inner.style;
            s.backgroundColor = Color.clear;
            s.borderTopWidth = s.borderBottomWidth = s.borderLeftWidth = s.borderRightWidth = 0;
            s.paddingLeft = s.paddingRight = s.paddingTop = s.paddingBottom = 0;
            s.unityFontDefinition = new FontDefinition { fontAsset = Type.Black };
            s.fontSize = 17;
            s.unityTextAlign = TextAnchor.MiddleLeft;
            field.textSelection.cursorColor = Tone.Ink;
            field.textSelection.selectionColor = Tone.Sky;
            void Tint() => inner.style.color = field.value == "" ? Tone.Soft : Tone.Ink;
            Tint();
            field.RegisterValueChangedCallback(_ => Tint());
            field.RegisterCallback<NavigationSubmitEvent>(_ => enter(), TrickleDown.TrickleDown);
            var box = new Slab(Tone.White, 2).Size(null, 50).Pad(20, 0).Gap(top: 4).With(field);
            // 点到格子的边上也算
            box.RegisterCallback<PointerDownEvent>(e =>
            {
                if (e.target == box) field.schedule.Execute(() => field.Focus());
            });
            return (box, field);
        }
        /// <summary>能点的一行小字</summary>
        protected static Slab Link(string text, Action on, float size = 14)
        {
            var w = Ui.Word("<u>" + text + "</u>", size, Color.white);
            return new Slab(Color.clear, 0).Pad(2, 7).With(w).Press(on);
        }
        protected static void Open(string page) => Application.OpenURL("https://badie.rsvp/" + page + "/");
        /// <summary>“继续即表示同意〈条款〉和〈隐私政策〉”，两个名字能点</summary>
        protected static VisualElement Legal()
        {
            var row = Ui.Row();
            row.style.flexWrap = Wrap.Wrap;
            foreach (var part in Regex.Split(Say("By continuing, you agree to the {terms} and {privacy}.", ("terms", "\u0001"), ("privacy", "\u0002")), "([\u0001\u0002])"))
                if (part == "\u0001") row.Add(Link(Say("Terms of Service"), () => Open("terms"), 13).Gap(0, -4, 0, -4));
                else if (part == "\u0002") row.Add(Link(Say("Privacy Policy"), () => Open("privacy"), 13).Gap(0, -4, 0, -4));
                else
                    foreach (var word in part.Split(' ', StringSplitOptions.RemoveEmptyEntries)) row.Add(Ui.Word(word, 13, new Color(1, 1, 1, 0.8f), false).Gap(char.IsPunctuation(word[0]) ? -1 : 1.5f, 0, 1.5f));
            return row;
        }
    }

    /// <summary>登录</summary>
    public sealed class SignIn : Desk
    {
        readonly Action<bool> done;
        readonly TextField email, password;
        readonly bool create;

        public SignIn(App app, Action<bool> done, string mail = "", string word = "", bool create = false) : base(app)
        {
            this.done = done;
            this.create = create;
            Slab mailBox, wordBox;
            (mailBox, email) = Input(Say("Email"), mail, TouchScreenKeyboardType.EmailAddress, false, () => password.Focus());
            (wordBox, password) = Input(Say("Password"), word, TouchScreenKeyboardType.Default, true, Mail);
            var title = create ? Say("Create account") : Say("Sign in");
            var hint = create ? Say("Sign in with your email and this password. At least 8 characters.") : Say("Save your progress on every device. Badie accounts work here too.");
            var first = new List<VisualElement> { Title(title), Ui.Text(hint, 15, Color.white).Gap(top: 4, bottom: 8) };
            if (!create && Native.Apple) first.Add(Lock(Button(Logo(), Say("Continue with Apple"), Color.white, Color.black, Apple)));
            if (!create && Account.Google) first.Add(Lock(Button(Colours(), Say("Continue with Google"), Color.white, Tone.Ink, Google)));
            first.Add(Legal().Gap(top: 4));
            var or = Ui.Word(Say("or"), 14, Color.white);
            or.style.alignSelf = Align.Center;
            var enter = Lock(Main(title, "", Mail, Ui.Fit(title, 21, Wide - 66)).Size(null, Lying ? 50 : 56).Gap(top: 8, right: 5));
            void Switch() => app.Go(new SignIn(app, done, email.value.Trim(), create: !create));
            var other = create ? Say("Sign in") : Say("Create account");
            var forgot = Say("Forgot password?");
            var size = Mathf.Min(16, (Wide - 28) / (Ui.Width(other) + (create ? 0 : Ui.Width(forgot))));
            var links = Ui.Row(Lock(Link(other, Switch, size)),
                create ? null : Lock(Link(forgot, () => Open("signin"), size)));
            links.style.justifyContent = create ? Justify.Center : Justify.SpaceBetween;
            Up = create ? Switch : () => done(false);
            Lay(first.ToArray(), new VisualElement[]
            {
                Lying || create || !Native.Apple ? null : or.Gap(top: 6, bottom: 4), mailBox, wordBox, enter, links.Gap(top: 8),
                Half(Say("Back"), Up).Gap(top: 6, right: 4),
            });
        }
        public override Page Again() => new SignIn(App, done, email.value, password.value, create);

        static Slab Button(VisualElement logo, string text, Color back, Color ink, Action on) => new Slab(back, 2, 4).Size(null, 54).Gap(top: 6, right: 4).With(logo.Gap(right: 9), Ui.Word(text, 18, ink)).Press(on);
        /// <summary>Apple 的标志：按品牌规范不改形状，深色的底上用白按钮</summary>
        static VisualElement Logo() => new Sketch(18, 22, p => Ink.Draw(p, "M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76.5 0-103.7 40.8-165.9 40.8s-105.6-57-155.5-127C46.7 790.7 0 663 0 541.8c0-194.4 126.4-297.5 250.8-297.5 66.1 0 121.2 43.4 162.7 43.4 39.5 0 101.1-46 176.3-46 28.5 0 130.9 2.6 198.3 99.2zm-234-181.5c31.1-36.9 53.1-88.1 53.1-139.3 0-7.1-.6-14.3-1.9-20.1-50.6 1.9-110.8 33.7-147.1 75.8-28.5 32.4-55.1 83.6-55.1 135.5 0 7.8 1.3 15.6 1.9 18.1 3.2.6 8.4 1.3 13.6 1.3 45.4 0 102.5-30.4 135.5-71.3z", default, 22 / 1000f, Color.black));
        /// <summary>Google 的四色 G：按品牌规范，不改颜色和形状</summary>
        static VisualElement Colours() => new Sketch(20, 20, p =>
        {
            foreach (var (tone, path) in new[]
            {
                ("#EA4335", "M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"),
                ("#4285F4", "M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"),
                ("#FBBC05", "M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"),
                ("#34A853", "M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"),
            }) Ink.Draw(p, path, default, 20 / 48f, Tone.Of(tone));
        });

        async void Apple()
        {
            if (Busy) return;
            Wait(true);
            var got = await Native.SignInWithApple();
            await With("apple", got);
        }
        async void Google()
        {
            if (Busy) return;
            Wait(true);
            var got = await Native.SignInWithGoogle(Account.Client);
            await With("google", got);
        }
        async Task With(string provider, object got)
        {
            if (got.Flag("cancel")) Wrong("");
            else if (got.Text("token") == "") Wrong(Say("Sign-in didn’t finish. Try again, or use your email."));
            else await Enter(await Cloud.Auth("token?grant_type=id_token", Json.Of(("provider", provider), ("id_token", got.Text("token")), ("nonce", got.Text("nonce")))), got.Text("name"), done);
        }
        async void Mail()
        {
            if (Busy) return;
            var (mail, word) = (email.value.Trim(), password.value);
            if (!mail.Contains('@') || mail.Length < 5)
            {
                Wrong(Say("That email address doesn’t look right."));
                return;
            }
            if (word == "")
            {
                password.Focus();
                return;
            }
            if (create && word.Length < 8) { Wrong(Say("Use at least {n} characters.", ("n", 8))); return; }
            if (create && System.Text.Encoding.UTF8.GetByteCount(word) > 72)
            {
                Wrong(Say("That password is too long. Use a shorter one."));
                return;
            }
            Wait(true);
            var a = await EmailRequest(create ? "signup" : "token?grant_type=password", Json.Of(("email", mail), ("password", word)));
            if (a == null) return;
            if (a.Code == "email_not_confirmed")
                App.Go(new ConfirmEmail(App, mail, done, false));
            else if (create && (a.Code is "user_already_exists" or "email_exists" ||
                (a.Ok && a.Data.Text("access_token") == "" && a.Data.At("identities") is List<object> { Count: 0 })))
            {
                var login = new SignIn(App, done, mail);
                App.Go(login);
                login.Wrong(Say("This email already has an account. Sign in, or reset your password."));
            }
            else if (create && a.Ok && a.Data.Text("access_token") == "" && a.Data.Text("id") != "")
                App.Go(new ConfirmEmail(App, mail, done, true));
            else await Enter(a, "", done);
        }
    }

    /// <summary>注册确认只用邮箱和验证码。离开注册页以后不再保存密码。</summary>
    public sealed class ConfirmEmail : Desk
    {
        readonly Action<bool> done;
        readonly string mail;
        readonly TextField code;
        readonly Slab resend;
        readonly Label caption;
        double next;
        int shown = -1;

        public ConfirmEmail(App app, string mail, Action<bool> done, bool sent, string digits = "", double until = 0) : base(app)
        {
            this.mail = mail;
            this.done = done;
            next = until > 0 ? until : sent ? Time.realtimeSinceStartupAsDouble + 60 : 0;
            var message = sent ? Say("We sent a 6-digit code to {email}.", ("email", mail)) :
                Say("Confirm your email first: enter the code we sent when you signed up, or send a new one.");
            var hint = Ui.Word(message, 15, Color.white, false).Gap(top: 6);
            hint.enableRichText = false;
            hint.style.whiteSpace = WhiteSpace.Normal;
            Slab box;
            (box, code) = Input(Say("6-digit code"), digits, TouchScreenKeyboardType.NumberPad, false, Verify);
            var go = Say("Continue");
            var enter = Lock(Main(go, "", Verify, Ui.Fit(go, 21, Wide - 66)).Size(null, 50).Gap(top: 8, right: 5));
            caption = Ui.Word("", 15, Color.white);
            resend = new Slab(Color.clear, 0).Pad(2, 10).With(caption).Press(Resend);
            resend.style.alignSelf = Align.Center;
            Lay(new VisualElement[] { Title(Say("Check your email")), hint },
                new VisualElement[] { box, enter, resend.Gap(top: 8), Half(Say("Back"), Up = () => app.Go(new SignIn(app, done, mail))).Gap(top: 6, right: 4) });
            Tick();
            schedule.Execute(Tick).Every(250);
        }
        // 验证码只能用一次：正等回答就不换页，不然验过了却没登录上
        public override Page Again() => Busy ? this : new ConfirmEmail(App, mail, done, next > 0, code.value, next);

        void Tick()
        {
            var seconds = Math.Max(0, (int)Math.Ceiling(next - Time.realtimeSinceStartupAsDouble));
            resend.SetEnabled(!Busy && seconds == 0);
            if (shown == seconds) return;
            shown = seconds;
            var text = seconds == 0 ? Say("Send a new code") : Say("Send a new code in {n}s", ("n", seconds));
            caption.text = text;
            caption.style.fontSize = Ui.Fit(text, 15, Wide - 12);
        }

        async void Resend()
        {
            if (Busy || next > Time.realtimeSinceStartupAsDouble) return;
            Wait(true);
            var a = await EmailRequest("resend", Json.Of(("type", "signup"), ("email", mail)));
            if (a == null) return;
            if (!a.Ok) Wrong(Sync.Problem(a));
            else App.Go(new ConfirmEmail(App, mail, done, true), false);
        }

        async void Verify()
        {
            if (Busy) return;
            var digits = code.value.Trim();
            if (!Regex.IsMatch(digits, "^[0-9]{6}$")) { Wrong(Say("6-digit code")); return; }
            Wait(true);
            var a = await Cloud.Auth("verify", Json.Of(("type", "signup"), ("email", mail), ("token", digits)));
            if (panel == null) return;
            if (a.Code is "otp_expired" or "otp_disabled" or "invalid_credentials")
                Wrong(Say("That code didn’t work. Check the latest email, or send a new one."));
            else await Enter(a, "", done);
        }
    }

    /// <summary>新来的：起个昵称。可以先不起，上榜、线上打的时候再问</summary>
    public sealed class Naming : Desk
    {
        readonly Action<bool> done;
        readonly TextField nick;

        public Naming(App app, string name, Action<bool> done) : base(app)
        {
            this.done = done;
            Slab box;
            (box, nick) = Input(Say("Nickname"), Account.Long(name) is >= 2 and <= 12 && Account.Clean(name) ? name : "", TouchScreenKeyboardType.Default, false, Keep);
            var first = new[] { Title(Say("Nickname")), Ui.Text(Say("Shown on leaderboards and online"), 15, Color.white).Gap(top: 4, bottom: 8) };
            var ok = Lock(Main(Say("Done"), "", Keep, 21).Size(null, Lying ? 50 : 56).Gap(top: 8, right: 5));
            Lay(first, new VisualElement[] { box, Ui.Text(Say("2–12 characters. No phone numbers or links."), 13, new Color(1, 1, 1, 0.8f)).Gap(4, 6), ok, Half(Say("Not now"), Up = () => done(false)).Gap(top: 12, right: 4) });
        }
        public override Page Again() => new Naming(App, nick.value, done);

        async void Keep()
        {
            if (Busy) return;
            var name = nick.value.Trim();
            if (Account.Long(name) is < 2 or > 12 || !Account.Clean(name))
            {
                Wrong(Say("2–12 characters. No phone numbers or links."));
                return;
            }
            Wait(true);
            var wrong = await Sync.Name(name, Native.Country());
            if (panel == null) return;
            if (wrong != "") Wrong(wrong);
            else done(true);
        }
    }

    /// <summary>自己的账号：退出、删掉</summary>
    public sealed class Passport : Desk
    {
        public Passport(App app) : base(app)
        {
            var (nick, mail) = (Save.Nick, Cloud.Email);
            var card = new Slab(Tone.Cream, 2) { Tilt = 0.08f }.Pad(22, 12).With(Ui.Column(nick == "" ? null : Ui.Word(nick, 21), mail == "" ? null : Ui.Word(mail, Ui.Fit(mail, 14, Wide - 60), Tone.Soft, false)).Grow());
            if (nick == "") card.With(new Slab(Tone.Lime, 2).Size(null, 32).Pad(14, 0).Gap(8).With(Ui.Word(Say("Nickname"), 14)).Press(() => Account.Ask(app, () => { }, true)));
            var links = Ui.Row(Link(Say("Terms of Service"), () => Open("terms")), Link(Say("Privacy Policy"), () => Open("privacy")).Gap(16));
            links.style.justifyContent = Justify.Center;
            Lay(new[] { Title(Say("Account")), card.Gap(top: 8) }, new[]
            {
                Plain(Say("Sign out"), () =>
                {
                    Cloud.Leave();
                    app.Go(new Options(app, false), false);
                }).Gap(top: 12, right: 4),
                Plain(Say("Delete account"), () => app.Go(new Farewell(app))).Gap(top: 10, right: 4), links.Gap(top: 10),
                Half(Say("Back"), Up = () => app.Go(new Options(app, false))).Gap(top: 6, right: 4),
            });
        }
        public override Page Again() => new Passport(App);
    }

    /// <summary>删掉整个 Badie 账号。用 Apple 登录过的要再确认一次，好把 Apple 那边的授权也撤掉（Apple 的要求）</summary>
    public sealed class Farewell : Desk
    {
        public Farewell(App app) : base(app)
        {
            var words = Ui.Column(Ui.Text(Say("This deletes your whole Badie account, not just the game."), 17, null, true),
                Ui.Text(Say("On badie.rsvp and in the Badie app, your profile, friends, messages, reviews and game history go. Here, your points, players and training go, including points you bought. It can’t be undone."), 15, Tone.Soft).Gap(top: 6)).Grow();
            var card = new Slab(Tone.Cream, 2) { Tilt = 0.04f }.Pad(20, 14).With(words);
            var yes = Lock(new Slab(Tone.Coral, 3, 6).Size(null, Lying ? 54 : 60).Pad(20, 0).With(Ui.Word(Say("Yes, delete my account"), Ui.Fit(Say("Yes, delete my account"), 20, Wide - 60))).Press(Delete));
            Lay(new[] { Title(Say("Delete account")), card.Gap(top: 8) }, new[] { yes.Gap(top: Lying ? 50 : 14, right: 5), Lock(Half(Say("Cancel"), Up = () =>
            {
                // 正在删就等它删完
                if (!Busy) app.Go(new Passport(app));
            })).Gap(top: 14, right: 4) });
        }
        public override Page Again() => Busy ? this : new Farewell(App);

        async void Delete()
        {
            if (Busy) return;
            Wait(true);
            var me = Cloud.User;
            var user = await Cloud.Ask("GET", "/auth/v1/user", null);
            if (!user.Ok)
            {
                Wrong(Sync.Problem(user));
                return;
            }
            if (user.Data.At("app_metadata").List("providers").Contains("apple") && Native.Apple)
            {
                var got = await Native.SignInWithApple();
                if (got.Flag("cancel"))
                {
                    Wrong("");
                    return;
                }
                // 撤不成也照样删：账号是他的，不能因为 Apple 那边出错就删不掉
                if (got.Text("code") != "") await Cloud.Function("apple-revoke", Json.Of(("code", got.Text("code")), ("client", Application.identifier)));
            }
            // 照片文件要先删，账号没了就没权限删了
            await Cloud.Rpc("set_avatar", ("p_path", null));
            await Cloud.Rpc("set_card_photo", ("p_path", null));
            var files = await Cloud.Ask("POST", "/storage/v1/object/list/avatars", Json.Of(("prefix", me), ("limit", 100)));
            if (files.Data is List<object> all)
                foreach (var f in all)
                    if (f.Text("name") is { Length: > 0 } name) await Cloud.Ask("DELETE", "/storage/v1/object/avatars/" + me + "/" + Uri.EscapeDataString(name), null);
            var a = await Cloud.Rpc("delete_account");
            if (!a.Ok)
            {
                Wrong(Sync.Problem(a));
                return;
            }
            App.Save.Forget(true);
            Cloud.Leave(false);
            App.Go(new Home(App));
            App.Tell(Say("Your account was deleted."));
        }
    }

    /// <summary>要系统帮忙的（Plugins/iOS/SignIn.mm）。电脑上接了假服务器的时候装成有</summary>
    static class Native
    {
        const string Check = "https://badie.rsvp/captcha/";
        static readonly object cancel = Json.Of(("cancel", true));
#if UNITY_IOS && !UNITY_EDITOR
        delegate void Reply(string json);
        [DllImport("__Internal")] static extern void BadieAppleSignIn(Reply reply);
        [DllImport("__Internal")] static extern void BadieGoogleSignIn(string client, Reply reply);
        [DllImport("__Internal")] static extern void BadieHuman(string page, Reply reply);
        [DllImport("__Internal")] static extern string BadieCountry();
        static TaskCompletionSource<object> waiting;
        [AOT.MonoPInvokeCallback(typeof(Reply))]
        static void Heard(string json)
        {
            var w = waiting;
            waiting = null;
            w?.TrySetResult(Json.Read(json) ?? Json.Of(("error", "failed")));
        }
        static Task<object> Start(Action go)
        {
            // 一次只开一个窗口
            if (waiting != null) return Task.FromResult(cancel);
            var w = waiting = new TaskCompletionSource<object>();
            go();
            return w.Task;
        }
        public static bool Apple => true;
        public static Task<object> SignInWithApple() => Start(() => BadieAppleSignIn(Heard));
        public static Task<object> SignInWithGoogle(string client) => Start(() => BadieGoogleSignIn(client, Heard));
        public static Task<object> Human() => Start(() => BadieHuman(Check, Heard));
        static string Region => BadieCountry();
#else
        // 苹果登录只有 iPhone 有
        public static bool Apple => Cloud.Fake != null;
        static Task<object> Pretend => Task.FromResult(Cloud.Fake == null ? cancel : Json.Of(("token", "fake"), ("nonce", "fake"), ("name", ""), ("code", "fake")));
        public static Task<object> SignInWithApple() => Pretend;
        public static Task<object> SignInWithGoogle(string client) => Pretend;
#if UNITY_ANDROID && !UNITY_EDITOR
        static readonly AndroidJavaClass net = new("rsvp.badie.play.Net");
        static bool asking;
        public static async Task<object> Human()
        {
            if (asking) return cancel;
            asking = true;
            net.CallStatic("human", Droid.Activity, Check);
            var said = "";
            while (said == "")
            {
                await Task.Delay(60);
                said = net.CallStatic<string>("said");
            }
            asking = false;
            return Json.Read(said) ?? Json.Of(("error", "failed"));
        }
        /// <summary>返回键：正验着就关掉</summary>
        public static bool Close()
        {
            if (!asking) return false;
            net.CallStatic("close", Droid.Activity);
            return true;
        }
        static string Region => Droid.Country;
#else
        public static Task<object> Human() => Task.FromResult<object>(Json.Of(("token", "")));
        static string Region => System.Globalization.RegionInfo.CurrentRegion.TwoLetterISORegionName;
#endif
#endif
#if !UNITY_ANDROID || UNITY_EDITOR
        public static bool Close() => false;
#endif
        /// <summary>哪个国家或地区的手机：资料里要填。看不出来就填美国，和网站一样能在资料里改</summary>
        public static string Country() => Region?.ToUpperInvariant() is { } c && Regex.IsMatch(c, "^[A-Z]{2}$") ? c : "US";
    }
}
#endif
