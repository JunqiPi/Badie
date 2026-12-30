"""iPhone 游戏（Badminton Together）在 App Store Connect 上的一切：注册包名、商店页、截图、内购、挂构建。
借 Badie-iOS/scripts 里的签名和接口；都会动用户的苹果账号，跑之前要点头。跑多少遍都行，已经有的不重复建。

  python3 asc_game.py register            注册包名，开苹果登录和关联域名
  （这一步以后要人去网页上新建 App：苹果的接口不让建）
  python3 asc_game.py list                只看，不改
  python3 asc_game.py text                名字、副标题、描述、关键词、网址、分类、年龄分级、免费、各国都上
  python3 asc_game.py points <审核截图>     三档点数：建产品、10 种语言的名字、价钱、审核截图
  python3 asc_game.py shots <截图目录>      目录下是 iphone/<语言>/1.jpg… 和 ipad/<语言>/1.jpg…
  python3 asc_game.py attach              等最新的构建处理完，挂到版本上，填审核信息

从不提交审核：那一下由人点。环境变量同 asc_signing.py。日志只打印语言、张数和状态（仓库是公开的）
"""
import base64  # noqa: F401  asc_signing 用
import hashlib
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "Badie-iOS", "scripts"))
import asc_signing as asc  # noqa: E402
import asc_screenshots as shots  # noqa: E402

BUNDLE, APP = "rsvp.badie.game", "com.badie.app"
NAME, VERSION = "Badminton Together", "1.0.0"
SITE = "https://badie.rsvp"
SIZES = {"iphone": "APP_IPHONE_67", "ipad": "APP_IPAD_PRO_3GEN_129"}
# 编号里的代号 → 给几点、几美元，和 supabase/functions/game-apple/products.ts 一样
POINTS = {1000: (3000, "1.99"), 3000: (8000, "4.99"), 7500: (18000, "9.99")}
WORDS = {"en-US": ("{} points", "For players, gear and training."), "zh-Hans": ("{} 点", "用来换球员、装备和训练。"),
         "zh-Hant": ("{} 點", "用來換球員、裝備和訓練。"), "ja": ("{}ポイント", "選手、道具、練習に使えます。"),
         "ko": ("{}포인트", "선수, 장비, 훈련에 쓸 수 있어요."), "id": ("{} poin", "Untuk pemain, perlengkapan, dan latihan."),
         "ms": ("{} mata", "Untuk pemain, kelengkapan dan latihan."), "th": ("{} แต้ม", "ใช้แลกผู้เล่น อุปกรณ์ และการฝึก"),
         "vi": ("{} điểm", "Dùng cho người chơi, dụng cụ và tập luyện."), "hi": ("{} पॉइंट", "खिलाड़ी, सामान और ट्रेनिंग के लिए।")}
NOTES = """Badminton Together is a badminton game played with one thumb. No account is needed to play against the computer: choose an opponent on the first screen and tap Play.

Controls: swipe up for a clear, tap for a net shot, swipe down for a smash. The first launch starts with a short lesson that can be skipped.

Signing in with Apple or email saves progress and opens online matches and the leaderboard. The demo account above is an email account.

Tap the points balance in the lobby to see three consumable point packs. Players can also earn points by playing. Points buy specific players, gear and upgrades. Random draws use separate tickets earned through play. Tickets cannot be purchased with money or points. Ranked and casual matches set both players to the same overall rating.

Online: players see each other's nickname only. There is no chat and no way to send text or pictures. Nicknames are filtered on our server.

Account deletion: Account > Delete account.

The game shares accounts and points with our website, badie.rsvp/play."""


def find_app(bundle):
    data = asc.api("GET", "/apps?" + urllib.parse.urlencode({"filter[bundleId]": bundle}))["data"]
    return next((a["id"] for a in data if a["attributes"]["bundleId"] == bundle), None)


def one(kind, attributes, **links):
    """建一个东西：links 是 关系名=(类型, 编号)"""
    return asc.api("POST", f"/{kind}", {"data": {"type": kind, "attributes": attributes, "relationships": {
        k: {"data": {"type": t, "id": i}} for k, (t, i) in links.items()}}})["data"]


def change(kind, id, attributes):
    return asc.api("PATCH", f"/{kind}/{id}", {"data": {"type": kind, "id": id, "attributes": attributes}})["data"]


def v2(method, path, body=None):
    was, asc.API = asc.API, asc.API.replace("/v1", "/v2")
    try:
        return asc.api(method, path, body)
    finally:
        asc.API = was


def listing():
    with open(os.path.join(HERE, "listing.json"), encoding="utf-8") as f:
        return json.load(f)


def register():
    data = asc.api("GET", "/bundleIds?" + urllib.parse.urlencode({"filter[identifier]": BUNDLE, "limit": 200}))["data"]
    id = next((b["id"] for b in data if b["attributes"]["identifier"] == BUNDLE), None)
    if not id:
        id = asc.api("POST", "/bundleIds", {"data": {"type": "bundleIds", "attributes": {"identifier": BUNDLE, "name": NAME, "platform": "IOS"}}})["data"]["id"]
        print("包名注册好了")
    have = {c["attributes"]["capabilityType"] for c in asc.api("GET", f"/bundleIds/{id}/bundleIdCapabilities")["data"]}
    want = {"IN_APP_PURCHASE": None, "ASSOCIATED_DOMAINS": None,
            "APPLE_ID_AUTH": [{"key": "APPLE_ID_AUTH_APP_CONSENT", "options": [{"key": "PRIMARY_APP_CONSENT"}]}]}
    for kind, settings in want.items():
        if kind not in have:
            one("bundleIdCapabilities", {"capabilityType": kind, **({"settings": settings} if settings else {})}, bundleId=("bundleIds", id))
            print("开了", kind)
    print("App 建了没有：", "建了" if find_app(BUNDLE) else "还没有，要去 App Store Connect 网页上新建")


def version_of(app, make=False):
    q = urllib.parse.urlencode({"filter[platform]": "IOS", "limit": 20})
    all_ = asc.api("GET", f"/apps/{app}/appStoreVersions?{q}")["data"]
    v = next((v for v in all_ if v["attributes"]["versionString"] == VERSION), None)
    if not v and make:
        # 新 App 自带一个 1.0，改成我们的版本号
        v = next((v for v in all_ if shots.state_of(v) in shots.EDITABLE), None)
        v = change("appStoreVersions", v["id"], {"versionString": VERSION}) if v else one(
            "appStoreVersions", {"platform": "IOS", "versionString": VERSION}, app=("apps", app))
    if make and shots.state_of(v) not in shots.EDITABLE:
        sys.exit(f"版本 {VERSION} 的状态是 {shots.state_of(v)}，改不了")
    return v


def info_of(app):
    return next(i for i in asc.api("GET", f"/apps/{app}/appInfos")["data"]
                if (i["attributes"].get("state") or i["attributes"].get("appStoreState")) in shots.EDITABLE)


def text(app):
    words, version, info = listing(), version_of(app, True), info_of(app)
    change("appStoreVersions", version["id"], {"copyright": "2026 Badie", "releaseType": "MANUAL"})
    pages = {p["attributes"]["locale"]: p["id"] for p in shots.everything(f"/appStoreVersions/{version['id']}/appStoreVersionLocalizations")}
    names = {p["attributes"]["locale"]: p["id"] for p in shots.everything(f"/appInfos/{info['id']}/appInfoLocalizations")}
    for lang, w in words.items():
        # 中文读者点进去是中文页
        home = SITE + ("/zh/play/" if lang == "zh-Hans" else "/play/")
        page = {"description": w["description"], "keywords": w["keywords"], "promotionalText": w["promo"],
                "supportUrl": SITE + "/contact/", "marketingUrl": home}
        title = {"name": NAME, "subtitle": w["subtitle"], "privacyPolicyUrl": SITE + "/privacy/"}
        # 先写 App 信息再写版本：反过来的话，新语言会自动多出一份空的
        for kind, have, attributes, link in (("appInfoLocalizations", names, title, {"appInfo": ("appInfos", info["id"])}),
                                             ("appStoreVersionLocalizations", pages, page, {"appStoreVersion": ("appStoreVersions", version["id"])})):
            if lang not in have and kind == "appStoreVersionLocalizations":
                have.update({p["attributes"]["locale"]: p["id"] for p in shots.everything(f"/appStoreVersions/{version['id']}/appStoreVersionLocalizations")})
            if lang in have:
                change(kind, have[lang], attributes)
            else:
                one(kind, {"locale": lang, **attributes}, **link)
        print(f"  {lang}: 写好了")

    asc.api("PATCH", f"/appInfos/{info['id']}", {"data": {"type": "appInfos", "id": info["id"], "relationships": {
        k: {"data": {"type": "appCategories", "id": c}} for k, c in (("primaryCategory", "GAMES"), ("primarySubcategoryOne", "GAMES_SPORTS"), ("primarySubcategoryTwo", "GAMES_ACTION"))}}})
    print("分类：游戏 > 体育、动作")

    # 年龄分级：题目苹果会加，照 Badie App 答过的那份挨个答“没有”。游戏里没有聊天、没有广告、没有抽奖、不能发内容
    mine = asc.api("GET", f"/appInfos/{info['id']}/ageRatingDeclaration")["data"]
    app_info = asc.api("GET", f"/apps/{find_app(APP)}/appInfos")["data"][0]
    theirs = asc.api("GET", f"/appInfos/{app_info['id']}/ageRatingDeclaration")["data"]["attributes"]
    answer = {k: False if isinstance(v, bool) else "NONE" for k, v in theirs.items()
              if v is not None and not any(s in k.lower() for s in ("override", "url", "band"))}
    # 和用户协议一致：13 岁以上
    answer.update({k: v for k, v in theirs.items() if "override" in k.lower() and v})
    change("ageRatingDeclarations", mine["id"], answer)
    print(f"年龄分级：答了 {len(answer)} 题")

    change("apps", app, {"contentRightsDeclaration": "DOES_NOT_USE_THIRD_PARTY_CONTENT"})
    lands = [t["id"] for t in shots.everything("/territories")]
    if not asc.api("GET", f"/apps/{app}/appPriceSchedule", missing_ok=True):
        free = next(p for p in asc.api("GET", f"/apps/{app}/appPricePoints?filter[territory]=USA&limit=200")["data"]
                    if float(p["attributes"]["customerPrice"]) == 0)
        asc.api("POST", "/appPriceSchedules", {"data": {"type": "appPriceSchedules", "relationships": {
            "app": {"data": {"type": "apps", "id": app}}, "baseTerritory": {"data": {"type": "territories", "id": "USA"}},
            "manualPrices": {"data": [{"type": "appPrices", "id": "${free}"}]}}},
            "included": [{"type": "appPrices", "id": "${free}", "attributes": {"startDate": None},
                          "relationships": {"appPricePoint": {"data": {"type": "appPricePoints", "id": free["id"]}}}}]})
        print("价钱：免费")
    try:
        v2("POST", "/appAvailabilities", {"data": {"type": "appAvailabilities", "attributes": {"availableInNewTerritories": True},
            "relationships": {"app": {"data": {"type": "apps", "id": app}},
                              "territoryAvailabilities": {"data": [{"type": "territoryAvailabilities", "id": f"${{{t}}}"} for t in lands]}}},
            "included": [{"type": "territoryAvailabilities", "id": f"${{{t}}}", "attributes": {"available": t != "CHN"},
                          "relationships": {"territory": {"data": {"type": "territories", "id": t}}}} for t in lands]})
        print(f"上架地区：{len(lands) - 1} 个（中国大陆的游戏要版号，先不上）")
    except asc.ApiError as e:
        print("上架地区没改：", str(e)[:200])


def put(kind, path, attributes, **link):
    """传一张图：先登记，再按给的地址分段传，最后报校验和"""
    with open(path, "rb") as f:
        content = f.read()
    made = one(kind, {"fileName": os.path.basename(path), "fileSize": len(content), **attributes}, **link)
    for o in made["attributes"]["uploadOperations"]:
        r = urllib.request.Request(o["url"], data=content[o["offset"]:o["offset"] + o["length"]], method=o["method"],
                                   headers={h["name"]: h["value"] for h in o["requestHeaders"]})
        with urllib.request.urlopen(r, timeout=120):
            pass
    change(kind, made["id"], {"uploaded": True, "sourceFileChecksum": hashlib.md5(content).hexdigest()})
    return made["id"]


def points(app, picture):
    have = {p["attributes"]["productId"]: p["id"] for p in shots.everything(f"/apps/{app}/inAppPurchasesV2")}
    for code, (n, dollars) in POINTS.items():
        shots.refresh_token()
        product = f"{BUNDLE}.points.{code}"
        id = have.get(product)
        if not id:
            id = v2("POST", "/inAppPurchases", {"data": {"type": "inAppPurchases", "attributes": {
                "name": f"{n} points", "productId": product, "inAppPurchaseType": "CONSUMABLE",
                "reviewNote": "Tap the points balance in the lobby. Points buy players, gear and upgrades. They cannot be used for random draws."},
                "relationships": {"app": {"data": {"type": "apps", "id": app}}}}})["data"]["id"]
        links = {"inAppPurchaseV2": ("inAppPurchases", id)}
        done = {w["attributes"]["locale"]: w["id"] for w in v2("GET", f"/inAppPurchases/{id}/inAppPurchaseLocalizations?limit=50")["data"]}
        for lang, (name, about) in WORDS.items():
            if lang in done:
                change("inAppPurchaseLocalizations", done[lang], {"name": name.format(f"{n:,}"), "description": about})
            else:
                one("inAppPurchaseLocalizations", {"locale": lang, "name": name.format(f"{n:,}"), "description": about}, **links)
        if product in have:
            # 已经建好的：价钱和国家不动，只换名字和审核截图
            try:
                old = v2("GET", f"/inAppPurchases/{id}/appStoreReviewScreenshot").get("data")
            except asc.ApiError:
                old = None
            if old:
                asc.api("DELETE", f"/inAppPurchaseAppStoreReviewScreenshots/{old['id']}")
            put("inAppPurchaseAppStoreReviewScreenshots", picture, {}, **links)
            print(f"  {n} 点 ${dollars}：名字和截图换好了")
            continue
        price = next((p for p in v2("GET", f"/inAppPurchases/{id}/pricePoints?filter[territory]=USA&limit=8000")["data"]
                      if p["attributes"]["customerPrice"] == dollars), None)
        if not price:
            sys.exit(f"没有 ${dollars} 这一档")
        asc.api("POST", "/inAppPurchasePriceSchedules", {"data": {"type": "inAppPurchasePriceSchedules", "relationships": {
            "inAppPurchase": {"data": {"type": "inAppPurchases", "id": id}}, "baseTerritory": {"data": {"type": "territories", "id": "USA"}},
            "manualPrices": {"data": [{"type": "inAppPurchasePrices", "id": "${one}"}]}}},
            "included": [{"type": "inAppPurchasePrices", "id": "${one}", "attributes": {"startDate": None}, "relationships": {
                "inAppPurchaseV2": {"data": {"type": "inAppPurchases", "id": id}},
                "inAppPurchasePricePoint": {"data": {"type": "inAppPurchasePricePoints", "id": price["id"]}}}}]})
        lands = [t["id"] for t in shots.everything("/territories") if t["id"] != "CHN"]
        asc.api("POST", "/inAppPurchaseAvailabilities", {"data": {"type": "inAppPurchaseAvailabilities", "attributes": {"availableInNewTerritories": True},
            "relationships": {"inAppPurchase": {"data": {"type": "inAppPurchases", "id": id}},
                              "availableTerritories": {"data": [{"type": "territories", "id": t} for t in lands]}}}})
        try:
            shown = v2("GET", f"/inAppPurchases/{id}/appStoreReviewScreenshot").get("data")
        except asc.ApiError:
            shown = None
        if not shown:
            put("inAppPurchaseAppStoreReviewScreenshots", picture, {}, **links)
        print(f"  {n} 点 ${dollars}：好了")
    # 退款通知发到哪：地址和游戏里连的是同一个
    with open(os.path.join(HERE, "..", "Assets", "Game", "App", "Cloud.cs"), encoding="utf-8") as f:
        host = re.search(r"https://[a-z0-9]+\.supabase\.co", f.read()).group()
    to = host + "/functions/v1/game-apple"
    change("apps", app, {"subscriptionStatusUrl": to, "subscriptionStatusUrlVersion": "V2",
                         "subscriptionStatusUrlForSandbox": to, "subscriptionStatusUrlVersionForSandbox": "V2"})
    print("退款通知的地址填好了")


def upload(app, root):
    version = version_of(app, True)
    pages = {p["attributes"]["locale"]: p["id"] for p in shots.everything(f"/appStoreVersions/{version['id']}/appStoreVersionLocalizations")}
    for size, kind in SIZES.items():
        for lang in sorted(os.listdir(os.path.join(root, size))):
            shots.refresh_token()
            sets = shots.screenshot_sets(pages[lang])
            id = sets.get(kind) or one("appScreenshotSets", {"screenshotDisplayType": kind}, appStoreVersionLocalization=("appStoreVersionLocalizations", pages[lang]))["id"]
            for old in shots.everything(f"/appScreenshotSets/{id}/appScreenshots"):
                asc.api("DELETE", f"/appScreenshots/{old['id']}")
            folder = os.path.join(root, size, lang)
            ids = [shots.upload_file(id, os.path.join(folder, f)) for f in sorted(os.listdir(folder)) if f.endswith(".jpg")]
            asc.api("PATCH", f"/appScreenshotSets/{id}/relationships/appScreenshots", {"data": [{"type": "appScreenshots", "id": i} for i in ids]})
            print(f"  {size} {lang}: {len(ids)} 张")


def attach(app):
    version, q = version_of(app, True), urllib.parse.urlencode({"filter[app]": app, "sort": "-uploadedDate", "limit": 1})
    for _ in range(60):
        shots.refresh_token()
        build = next(iter(asc.api("GET", f"/builds?{q}")["data"]), None)
        if build and build["attributes"]["processingState"] != "PROCESSING":
            break
        time.sleep(30)
    if not build or build["attributes"]["processingState"] != "VALID":
        sys.exit("没有能用的构建")
    asc.api("PATCH", f"/appStoreVersions/{version['id']}/relationships/build", {"data": {"type": "builds", "id": build["id"]}})
    print("挂上了构建", build["attributes"]["version"])
    if not (asc.api("GET", f"/appStoreVersions/{version['id']}/appStoreReviewDetail", missing_ok=True) or {}).get("data"):
        # 联系人和演示账号用 Badie App 填过的那份（同一套账号），备注用自己的。不打印内容
        q = urllib.parse.urlencode({"filter[platform]": "IOS", "limit": 5})
        for v in asc.api("GET", f"/apps/{find_app(APP)}/appStoreVersions?{q}")["data"]:
            theirs = (asc.api("GET", f"/appStoreVersions/{v['id']}/appStoreReviewDetail", missing_ok=True) or {}).get("data")
            if theirs:
                keep = ("contactFirstName", "contactLastName", "contactPhone", "contactEmail", "demoAccountName", "demoAccountPassword", "demoAccountRequired")
                one("appStoreReviewDetails", {**{k: theirs["attributes"][k] for k in keep if theirs["attributes"].get(k) is not None}, "notes": NOTES},
                    appStoreVersion=("appStoreVersions", version["id"]))
                print("审核信息填好了")
                break


def sold(id):
    """一档内购填了什么：美国价、几种语言、审核截图、在不在卖。哪样查不到就写“没有”"""
    def look(get):
        try:
            return get() or "没有"
        except (Exception, SystemExit):
            return "没有"
    price = look(lambda: [x["attributes"]["customerPrice"] for x in asc.api("GET", f"/inAppPurchasePriceSchedules/{id}/manualPrices?filter[territory]=USA&include=inAppPurchasePricePoint")["included"]
                          if x["type"] == "inAppPurchasePricePoints"])
    langs = look(lambda: [w["attributes"]["locale"] for w in v2("GET", f"/inAppPurchases/{id}/inAppPurchaseLocalizations?limit=50")["data"]])
    shot = look(lambda: v2("GET", f"/inAppPurchases/{id}/appStoreReviewScreenshot")["data"]["attributes"]["assetDeliveryState"]["state"])
    places = look(lambda: asc.api("GET", f"/inAppPurchaseAvailabilities/{id}/availableTerritories?limit=1")["meta"]["paging"]["total"])
    return f"美国价 {price} 语言 {langs} 截图 {shot} 国家 {places}"


def show(app):
    version = version_of(app)
    print("版本", VERSION, shots.state_of(version) if version else "还没有")
    if version:
        shots.show(version)
    for p in shots.everything(f"/apps/{app}/inAppPurchasesV2"):
        print(" ", p["attributes"]["productId"], p["attributes"]["state"], p["attributes"]["inAppPurchaseType"], sold(p["id"]))
    # TestFlight：日志是公开的，只写人数和设置，不写组名、人名、邮箱
    for g in asc.api("GET", f"/apps/{app}/betaGroups?limit=50")["data"]:
        a = g["attributes"]
        people = asc.api("GET", f"/betaGroups/{g['id']}/betaTesters?limit=1")["meta"]["paging"]["total"]
        print("测试组", "内部" if a["isInternalGroup"] else "外部", people, "人", "新构建自动发" if a.get("hasAccessToAllBuilds") else "构建要手动加")
    for b in asc.api("GET", "/builds?" + urllib.parse.urlencode({"filter[app]": app, "sort": "-uploadedDate", "limit": 5}))["data"]:
        a = b["attributes"]
        print("构建", a["version"], a["processingState"], a["uploadedDate"], "过期了" if a["expired"] else "")


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else ""
    if what not in ("register", "list", "text", "points", "shots", "attach") or (what in ("points", "shots") and len(sys.argv) < 3):
        sys.exit(__doc__)
    shots.refresh_token()
    if what == "register":
        register()
        sys.exit()
    app = find_app(BUNDLE)
    if not app:
        sys.exit(f"App Store Connect 上还没有 {BUNDLE}")
    {"list": lambda: show(app), "text": lambda: text(app), "attach": lambda: attach(app),
     "points": lambda: points(app, sys.argv[2]), "shots": lambda: upload(app, sys.argv[2])}[what]()
