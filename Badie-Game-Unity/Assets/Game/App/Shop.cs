#if !BADIE_CN
using System;
using System.Collections.Generic;
using System.Globalization;
using Badie.Rules;
using UnityEngine;
using UnityEngine.UIElements;
using static Badie.App.T;
#if UNITY_IOS && !UNITY_EDITOR
using System.Runtime.InteropServices;
#endif

namespace Badie.App
{
    /// <summary>
    /// 用苹果内购买点数。一笔一笔这样走：苹果收钱 → 把苹果签过名的交易送服务器（functions/game-apple）→ 点数到账 → 才告诉苹果“给了”。
    /// 中间断了网、App 被关掉都没关系：没说过“给了”的，苹果下次打开还会再给一遍，这边接着送。
    /// 苹果说不能买（家长关了、没有产品、中国大陆的商店）时 Open 是假的，哪里都不出现买的入口
    /// </summary>
    public static class Shop
    {
        public sealed class Pack
        {
            public string Id;
            public int Points;
            /// <summary>苹果按这个人的商店写好的价钱</summary>
            public string Price;
        }
        /// <summary>收了钱、还没记上账的</summary>
        sealed class Sale
        {
            public string Id, Jws;
            public int Tries;
            public float Wait;
            public bool Sending;
        }
        public enum Step { Idle, Buying, Checking, Late, Asking }

        public static readonly List<Pack> Packs = new();
        public static bool Open => Packs.Count > 0;
        /// <summary>去买点数那一页。need：还差多少；back：回到哪</summary>
        public static void Go(App app, Action back, int need = 0) => app.Go(new Till(app, back, need));
        /// <summary>今天买满五次了</summary>
        public static bool Limit { get; private set; }
        /// <summary>现在在哪一步。Buying：苹果的单子开着；Checking：在送服务器；Late：没送到，过会儿再送；Asking：等家长同意</summary>
        public static Step Now { get; private set; }
        /// <summary>价钱来了、买好了、换了一步</summary>
        public static event Action Changed;

        static readonly Dictionary<string, int> points = new();
        static readonly List<Sale> sales = new();
        static bool awake, asking;
        static float poll;

        /// <summary>打开 App 时叫一次</summary>
        public static void Wake()
        {
            // 自动测试不碰真的服务器
            if (!Store.Here || awake || (App.Film && Cloud.Fake == null)) return;
            awake = true;
            Store.Listen();
            // 换了账号：没送到的再送一次，今天买了几次也重新问
            Cloud.Changed += () =>
            {
                foreach (var s in sales) s.Wait = 0;
                Ask();
            };
            Ask();
        }
        /// <summary>切出去又回来了：没送到的马上再送一次</summary>
        public static void Back()
        {
            foreach (var s in sales) s.Wait = 0;
            if (awake && !Open) Ask();
        }
        /// <summary>问服务器卖哪几样，再问苹果多少钱</summary>
        public static async void Ask()
        {
            if (asking) return;
            asking = true;
            var a = await Cloud.Function("game-apple", null, "GET");
            asking = false;
            if (!a.Ok) return;
            Limit = a.Data.Flag("limit");
            var ids = new List<string>();
            points.Clear();
            foreach (var p in a.Data.List("products"))
            {
                points[p.Text("id")] = p.Int("points");
                ids.Add(p.Text("id"));
            }
            if (ids.Count > 0) Store.Load(string.Join(",", ids));
            else Shut();
        }
        static void Shut()
        {
            if (!Open) return;
            Packs.Clear();
            Changed?.Invoke();
        }

        /// <summary>每帧叫一次</summary>
        public static void Tick(float real)
        {
            if (!awake) return;
            if ((poll -= real) <= 0)
            {
                poll = 0.15f;
                for (var text = Store.Next(real); text != ""; text = Store.Next(0)) Hear(Json.Read(text));
            }
            for (var i = sales.Count - 1; i >= 0; i--)
                if (!sales[i].Sending && (sales[i].Wait -= real) <= 0) Send(sales[i]);
        }

        static void Hear(object e)
        {
            switch (e.Text("k"))
            {
                case "products":
                    Packs.Clear();
                    if (e.Flag("open"))
                        foreach (var p in e.List("list"))
                            if (points.TryGetValue(p.Text("id"), out var n) && n > 0) Packs.Add(new Pack { Id = p.Text("id"), Points = n, Price = p.Text("price") });
                    Packs.Sort((a, b) => a.Points - b.Points);
                    Changed?.Invoke();
                    break;
                case "bought":
                    if (sales.Exists(s => s.Id == e.Text("id"))) break;
                    sales.Add(new Sale { Id = e.Text("id"), Jws = e.Text("jws") });
                    break;
                case "pending":
                    To(Step.Asking);
                    break;
                case "cancelled":
                    To(Step.Idle);
                    break;
                case "failed":
                    To(Step.Idle);
                    App.One.Tell(Say("The payment didn’t go through. Nothing was charged."));
                    break;
                case "refund":
                    if (e.Text("went") == "asked") App.One.Tell(Say("Apple has your refund request. They’ll email you."));
                    else if (e.Text("went") == "failed") App.One.Tell(Say("Something went wrong. Try again."));
                    break;
            }
        }
        static void To(Step step)
        {
            if (Now == step) return;
            Now = step;
            Changed?.Invoke();
        }

        /// <summary>买这一包：没登录先登录，不然点数没地方放</summary>
        public static void Buy(App app, Pack pack) => Account.Ask(app, () =>
        {
            if (Now is Step.Buying or Step.Checking) return;
            if (Limit)
            {
                app.Tell(Say("That’s 5 purchases in a day, the most we allow. Try again tomorrow."));
                return;
            }
            To(Step.Buying);
            Store.Buy(pack.Id, Cloud.User);
        });
        /// <summary>打开苹果的退款单子。order：我们的订单编号 ap_…</summary>
        public static void Refund(string order) => Store.Refund(order.Substring(order.IndexOf('_') + 1));

        static async void Send(Sale s)
        {
            s.Sending = true;
            if (Now != Step.Late) To(Step.Checking);
            var a = await Cloud.Function("game-apple", Json.Of(("transaction", s.Jws)));
            s.Sending = false;
            if (!a.Ok)
            {
                // 没网、服务器忙、要登录、后台哪里没填对：钱已经收了，不能叫人“再试一次”。等一会儿再送，越等越久，最多十分钟一次
                s.Wait = Mathf.Min(600, 3 * Mathf.Pow(2, s.Tries++));
                To(Step.Late);
                return;
            }
            sales.Remove(s);
            if (sales.Count == 0) To(Step.Idle);
            var app = App.One;
            Store.Finish(s.Id);
            Ask();
            if (!app) return;
            if (a.Data.Text("state") == "full") app.Tell("Sandbox: 30,000 points in 30 days is the most.");
            if (a.Data.Text("state") != "paid") return;
            if (!a.Data.Flag("mine"))
            {
                app.Tell(Say("This payment came from another account. The points are there."));
                return;
            }
            // 还没报上去的那几场的点数，那边会算在里面
            if (a.Data.At("save") is { } save && Sync.On) Sync.Got(save);
            else _ = Sync.Refresh();
            app.Coins();
            app.Tell(Say("{n} points added.", ("n", Page.Count(a.Data.Int("points")))));
            Changed?.Invoke();
        }
    }

    /// <summary>苹果的 StoreKit：iPhone 上是 Plugins/iOS/Shop.swift；电脑上没有，接了假服务器的时候装成有</summary>
    static class Store
    {
#if UNITY_IOS && !UNITY_EDITOR
        [DllImport("__Internal")] static extern void BadieShopListen();
        [DllImport("__Internal")] static extern void BadieShopLoad(string ids);
        [DllImport("__Internal")] static extern void BadieShopBuy(string id, string user);
        [DllImport("__Internal")] static extern void BadieShopFinish(string id);
        [DllImport("__Internal")] static extern void BadieShopRefund(string id);
        [DllImport("__Internal")] static extern string BadieShopNext();
        public static bool Here => true;
        public static void Listen() => BadieShopListen();
        public static void Load(string ids) => BadieShopLoad(ids);
        public static void Buy(string id, string user) => BadieShopBuy(id, user);
        public static void Finish(string id) => BadieShopFinish(id);
        public static void Refund(string id) => BadieShopRefund(id);
        public static string Next(float _) => BadieShopNext() ?? "";
#else
        static readonly Queue<string> said = new();
        static int sold;
        /// <summary>假的单子开多久才算付好</summary>
        static float sheet;
        static string buying;
        /// <summary>安卓还没接付款：不问价钱，Open 一直是假的，哪里都不出现买的入口</summary>
        public static bool Here => Application.platform != RuntimePlatform.Android;
        public static void Listen() { }
        public static void Load(string ids)
        {
            var list = new List<object>();
            var prices = new[] { "$1.99", "$4.99", "$9.99" };
            foreach (var id in ids.Split(',')) list.Add(Json.Of(("id", id), ("price", prices[Mathf.Min(list.Count, 2)])));
            said.Enqueue(Json.Write(Json.Of(("k", "products"), ("open", Cloud.Fake != null), ("list", list))));
        }
        public static void Buy(string id, string user) => (buying, sheet) = (id, 1.2f);
        public static void Finish(string id) => Debug.Log("BADIE 内购 收尾 " + id);
        public static void Refund(string id) => said.Enqueue("{\"k\":\"refund\",\"went\":\"asked\"}");
        public static string Next(float real)
        {
            // 每 0.15 秒来问一次
            if (buying != null && real > 0 && (sheet -= 0.15f) <= 0)
            {
                said.Enqueue(Json.Write(Json.Of(("k", "bought"), ("id", (200000000 + ++sold).ToString()), ("product", buying), ("jws", buying))));
                buying = null;
            }
            return said.Count > 0 ? said.Dequeue() : "";
        }
#endif
    }

    /// <summary>买点数：几包、多少钱，点了就开苹果的单子，在那边确认才扣钱。打球一样能挣，写在最上面</summary>
    public sealed class Till : Page
    {
        /// <summary>有多少点就够买那一件</summary>
        readonly int goal;
        readonly Action back;
        public Till Again() => new(App, back, 0, goal);

        /// <summary>need：想要的那一件还差多少点，0 = 只是来看看。back：回到哪</summary>
        public Till(App app, Action back, int need = 0, int goal = 0) : base(app)
        {
            this.back = back;
            this.goal = goal = goal > 0 ? goal : need > 0 ? Save.Points + need : 0;
            need = Mathf.Max(0, goal - Save.Points);
            Add(Round("chevronLeft", back).Pin(0, 0));
            var purse = Purse();
            Add(Lying ? purse.Pin(62, 0) : purse.Pin(right: 4, top: 0));

            var wide = Cups.Room(app);
            var sheet = Cups.Sheet(14, Lying ? 8 : 14).Size(wide);
            var title = need > 0 ? Say("{n} more points needed", ("n", Count(need))) : Say("Buy points");
            sheet.Add(Ui.Word(title, Ui.Fit(title, Lying ? 20 : 24, wide - 34)));
            sheet.Add(Ui.Text(Say("For players, gear and upgrades"), 13, Tone.Soft).Gap(top: 2, bottom: Lying ? 4 : 8));

            // 还差多少的时候：再打几局也够，和花钱并排放
            var high = Lying ? 46 : 60;
            if (need > 0)
            {
                var each = Mathf.Max(1, KitRules.Earned(Save.Target, true, app.Rival.Level, Save.Target));
                var wins = Mathf.CeilToInt(need / (float)each);
                var says = Say("About {n} more win to level up|About {n} more wins to level up", ("n", wins), ("name", Bout.NameOf(app.Rival.Name)));
                var free = Say("Free");
                sheet.Add(new Slab(Tone.Sky, 2, 3) { Tilt = 0.1f }.Size(null, high).Pad(16, 0).Gap(top: 4, right: 4, bottom: 3).With(new Icon("play", 20).Gap(right: 10),
                    Ui.Column(Ui.Word(Say("Play to earn points"), Ui.Fit(Say("Play to earn points"), 17, wide - 110 - Ui.Width(free) * 18)), Ui.Word(says, Ui.Fit(says, 12, wide - 120 - Ui.Width(free) * 18), Tone.Ink, false)).Grow(), Ui.Word(free, 18)).Press(app.Play));
            }
            var busy = Shop.Now is Shop.Step.Buying or Shop.Step.Checking;
            foreach (var pack in Shop.Packs)
            {
                var p = pack;
                var left = p.Points - need;
                var under = need <= 0 ? "" : left > 0 ? Say("Balance: {n}", ("n", Count(left))) : left < 0 ? Say("{n} more points needed", ("n", Count(-left))) : Say("Balance: 0");
                var price = new Slab(Tone.Lime, 2) { Tilt = 0.1f }.Size(null, high - 18).Pad(14, 0).With(Ui.Word(p.Price, Mathf.Min(18, 96 / Mathf.Max(1, Ui.Width(p.Price)))));
                var row = new Slab(Tone.White, 2, 3) { Tilt = 0.1f }.Size(null, high).Pad(16, 0).Gap(top: 4, right: 4, bottom: 3).With(new Icon("coins", 24).Gap(right: 10),
                    Ui.Column(Ui.Word(Say("+{n} points", ("n", Count(p.Points))), 18), under == "" ? null : Ui.Word(under, 12, Tone.Soft, false)).Grow(), price).Press(() => Shop.Buy(app, p));
                row.SetEnabled(!busy);
                sheet.Add(row);
            }
            // 走到哪一步了；平时写谁收的钱
            var now = Shop.Now switch
            {
                Shop.Step.Checking => Say("Checking your payment"),
                Shop.Step.Late => Say("Payment received. The points will show up here soon, you can keep playing."),
                Shop.Step.Asking => Say("Waiting for approval. The points arrive as soon as it’s approved."),
                _ => "",
            };
            var foot = Ui.Row(Ui.Text(now != "" ? now : Say("Apple takes the payment."), 13, now != "" ? Tone.Ink : Tone.Soft, now != "").Grow()).Gap(top: Lying ? 4 : 8);
            foot[0].style.flexShrink = 1;
            if (Cloud.In) foot.Add(new Slab(Tone.White, 2).Size(null, Lying ? 34 : 40).Pad(12, 0).Gap(8, 0, 4).With(Ui.Word(Say("Purchases"), 14), new Icon("chevronRight", 12).Gap(5)).Press(() => app.Go(new Receipts(app, () => app.Go(Again())))));
            sheet.Add(foot);
            if (Lying) Add(sheet.Pin(right: 0, bottom: 0));
            else Add(sheet.Pin((app.Size.x - 28 - wide) / 2, null, null, 0));
            sheet.Slide(Lying ? 60 : 0, Lying ? 0 : 60, 0.34f);
            Cover = Lying ? new Vector2(0.56f, 0) : new Vector2(0, need > 0 ? 0.52f : 0.44f);

            void Fresh()
            {
                if (!App.One || panel == null) return;
                // 够买那一件了：回去，按钮已经能点
                if (goal > 0 && Save.Points >= goal) back();
                else app.Go(Again(), false);
            }
            RegisterCallback<AttachToPanelEvent>(_ => Shop.Changed += Fresh);
            RegisterCallback<DetachFromPanelEvent>(_ => Shop.Changed -= Fresh);
        }
    }

    /// <summary>购买记录。苹果买的在这里开苹果的退款单子；网站上买的去网站退</summary>
    public sealed class Receipts : Page
    {
        readonly Action back;
        readonly List<object> orders;
        public Receipts Again() => new(App, back, orders);

        public Receipts(App app, Action back, List<object> orders = null) : base(app)
        {
            (this.back, this.orders) = (back, orders);
            pickingMode = PickingMode.Position;
            var dim = new VisualElement { pickingMode = PickingMode.Ignore }.Pin(-200, -200, -200, -200);
            dim.Shade();
            Add(dim);
            Add(Round("chevronLeft", back).Pin(0, 0));
            var title = Say("Purchases");
            Add(new Big(Ui.Fit(title, 34, app.Size.x - 110), Color.white) { Text = title }.Pin(64, 0));
            var list = Ui.Scroll(ScrollViewMode.Vertical);
            var wide = Mathf.Min(app.Size.x - 28, 560);
            Add(list.Size(wide).Pin((app.Size.x - 28 - wide) / 2, 58, null, 0));
            Cover = new Vector2(0, 0);
            if (orders == null)
            {
                // 等这一页放上去了再问：回得太快会以为人已经走了
                schedule.Execute(Load);
                return;
            }
            if (orders.Count == 0) list.Add(White(Say("Nothing bought yet."), 17).Gap(top: 8));
            foreach (var o in orders)
            {
                var (id, mine) = (o.Text("id"), o.Text("store") == "apple");
                var gone = o.Flag("refunded");
                var when = DateTime.TryParse(o.Text("paid_at"), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var at) ? at.ToLocalTime().ToString("yyyy-MM-dd") : "";
                var row = new Slab(Tone.White, 2) { Tilt = 0.08f }.Size(null, 62).Pad(18, 0).Gap(bottom: 5).With(
                    Ui.Column(Ui.Word(Say("+{n} points", ("n", Count(o.Int("points")))), 17), Ui.Word(when + " · " + Money(o.Num("amount"), o.Text("currency")), 13, Tone.Soft, false)).Grow());
                if (gone || o.Int("back") > 0) row.Add(new Slab(Tone.Pale, 1.5f).Pad(12, 4).With(Ui.Word(gone ? Say("Refunded") : Say("Partly refunded"), 13)));
                else if (mine) row.Add(new Slab(Tone.Cream, 2).Size(null, 40).Pad(14, 0).With(Ui.Word(Say("Refund"), 14)).Press(() => Shop.Refund(id)));
                else row.Add(Ui.Word("badie.rsvp", 13, Tone.Soft, false));
                list.Add(row);
            }
        }
        async void Load()
        {
            var a = await Cloud.Rpc("game_orders_mine");
            // 等的时候已经走了
            if (panel == null) return;
            if (a.Ok) App.Go(new Receipts(App, back, a.Data as List<object> ?? new List<object>()), false);
            else App.Tell(Say("Something went wrong. Try again."));
        }

        static readonly HashSet<string> whole = new() { "JPY", "KRW", "VND", "CLP", "ISK", "PYG", "UGX", "XAF", "XOF", "XPF", "RWF" };
        /// <summary>订单里记的是最小单位：美元是分，日元就是元</summary>
        static string Money(double amount, string currency) => (whole.Contains(currency) ? amount.ToString("#,0", CultureInfo.InvariantCulture) : (amount / 100).ToString("#,0.00", CultureInfo.InvariantCulture)) + " " + currency;
    }
}
#endif
