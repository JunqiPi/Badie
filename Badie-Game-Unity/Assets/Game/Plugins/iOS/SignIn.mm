// 登录要用系统的几样：Apple 的授权弹窗、Google 的登录页（系统的网页登录窗口）、人机验证（看不见的网页）。
// 结果都写成一段 JSON 交回 C#（App/Account.cs）：{"cancel":true} 是自己关掉的，{"error":"…"} 是没成
#import <AuthenticationServices/AuthenticationServices.h>
#import <CommonCrypto/CommonDigest.h>
#import <Security/Security.h>
#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>

typedef void (*BadieReply)(const char *json);

static void BadieSay(BadieReply reply, NSDictionary *all) {
    NSData *data = [NSJSONSerialization dataWithJSONObject:all options:0 error:nil];
    NSString *text = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] ?: @"{\"error\":\"failed\"}";
    dispatch_async(dispatch_get_main_queue(), ^{ reply(text.UTF8String); });
}

static UIWindow *BadieWindow(void) {
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes)
        if ([scene isKindOfClass:UIWindowScene.class] && ((UIWindowScene *)scene).keyWindow) return ((UIWindowScene *)scene).keyWindow;
    return UIApplication.sharedApplication.windows.firstObject;
}

static NSString *BadieBase64(NSData *data) {
    NSString *text = [data base64EncodedStringWithOptions:0];
    text = [[text stringByReplacingOccurrencesOfString:@"+" withString:@"-"] stringByReplacingOccurrencesOfString:@"/" withString:@"_"];
    return [text stringByReplacingOccurrencesOfString:@"=" withString:@""];
}
static NSString *BadieRandom(size_t count) {
    NSMutableData *data = [NSMutableData dataWithLength:count];
    if (SecRandomCopyBytes(kSecRandomDefault, count, data.mutableBytes) != errSecSuccess) return nil;
    return BadieBase64(data);
}
static NSData *BadieHash(NSString *text) {
    NSData *data = [text dataUsingEncoding:NSUTF8StringEncoding];
    unsigned char out[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes, (CC_LONG)data.length, out);
    return [NSData dataWithBytes:out length:sizeof out];
}
static NSString *BadieHex(NSData *data) {
    NSMutableString *text = [NSMutableString string];
    const unsigned char *b = (const unsigned char *)data.bytes;
    for (NSUInteger i = 0; i < data.length; i++) [text appendFormat:@"%02x", b[i]];
    return text;
}

// ———— Apple。发给 Apple 的是随机串的 SHA-256，原文交给 Supabase 核对，截到令牌也重放不了

@interface BadieApple : NSObject <ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding>
@property(nonatomic) BadieReply reply;
@property(nonatomic, copy) NSString *nonce;
@end
static BadieApple *badieApple;
@implementation BadieApple
- (ASPresentationAnchor)presentationAnchorForAuthorizationController:(ASAuthorizationController *)controller { return BadieWindow(); }
- (void)authorizationController:(ASAuthorizationController *)controller didCompleteWithAuthorization:(ASAuthorization *)authorization {
    ASAuthorizationAppleIDCredential *got = authorization.credential;
    NSString *token = [got isKindOfClass:ASAuthorizationAppleIDCredential.class] && got.identityToken ? [[NSString alloc] initWithData:got.identityToken encoding:NSUTF8StringEncoding] : nil;
    if (!token) BadieSay(self.reply, @{@"error" : @"apple_no_token"});
    else {
        // 名字只有第一次授权时才给；授权码五分钟内有效，注销时拿去撤销授权
        NSString *code = got.authorizationCode ? [[NSString alloc] initWithData:got.authorizationCode encoding:NSUTF8StringEncoding] : nil;
        BadieSay(self.reply, @{@"token" : token, @"nonce" : self.nonce, @"name" : got.fullName.givenName ?: @"", @"code" : code ?: @""});
    }
    badieApple = nil;
}
- (void)authorizationController:(ASAuthorizationController *)controller didCompleteWithError:(NSError *)error {
    BadieSay(self.reply, error.code == ASAuthorizationErrorCanceled ? @{@"cancel" : @YES} : @{@"error" : @"apple_failed"});
    badieApple = nil;
}
@end

// ———— Google。直接开 Google 的登录页（PKCE），跳回来的 scheme 由系统的登录窗口截住，不用在 Info.plist 里登记

@interface BadieGoogle : NSObject <ASWebAuthenticationPresentationContextProviding>
@property(nonatomic, strong) ASWebAuthenticationSession *session;
@end
static BadieGoogle *badieGoogle;
@implementation BadieGoogle
- (ASPresentationAnchor)presentationAnchorForWebAuthenticationSession:(ASWebAuthenticationSession *)session { return BadieWindow(); }
@end

static void BadieGoogleToken(NSDictionary<NSString *, NSString *> *fields, NSString *nonce, BadieReply reply) {
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:@"https://oauth2.googleapis.com/token"]];
    request.HTTPMethod = @"POST";
    [request setValue:@"application/x-www-form-urlencoded" forHTTPHeaderField:@"Content-Type"];
    NSMutableCharacterSet *plain = [NSMutableCharacterSet alphanumericCharacterSet];
    [plain addCharactersInString:@"-._~"];
    NSMutableArray *parts = [NSMutableArray array];
    for (NSString *k in fields) [parts addObject:[NSString stringWithFormat:@"%@=%@", k, [fields[k] stringByAddingPercentEncodingWithAllowedCharacters:plain]]];
    request.HTTPBody = [[parts componentsJoinedByString:@"&"] dataUsingEncoding:NSUTF8StringEncoding];
    [[NSURLSession.sharedSession dataTaskWithRequest:request completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        id got = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
        NSString *token = [got isKindOfClass:NSDictionary.class] ? got[@"id_token"] : nil;
        BadieSay(reply, [token isKindOfClass:NSString.class] ? @{@"token" : token, @"nonce" : nonce} : @{@"error" : @"google_no_token"});
    }] resume];
}

// ———— 人机验证：网站上的 /captcha/ 页（站点密钥只配在网站上）。平时看不见，要点一下的时候才露出来

@interface BadieCheck : NSObject <WKScriptMessageHandler, WKNavigationDelegate>
@property(nonatomic) BadieReply reply;
@property(nonatomic, strong) UIView *shade;
@property(nonatomic, strong) WKWebView *web;
@end
static BadieCheck *badieCheck;
@implementation BadieCheck
- (void)done:(NSDictionary *)said {
    if (badieCheck != self) return;
    badieCheck = nil;
    [self.web.configuration.userContentController removeScriptMessageHandlerForName:@"captcha"];
    [self.shade removeFromSuperview];
    BadieSay(self.reply, said);
}
- (void)close { [self done:@{@"cancel" : @YES}]; }
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    NSDictionary *said = message.body;
    if (![said isKindOfClass:NSDictionary.class]) return;
    if ([said[@"token"] isKindOfClass:NSString.class]) [self done:@{@"token" : said[@"token"]}];
    else if (said[@"interactive"]) {
        self.shade.alpha = 1;
        self.shade.userInteractionEnabled = YES;
    } else if (said[@"error"]) [self done:@{@"error" : @"captcha_failed"}];
}
- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error { [self done:@{@"error" : @"offline"}]; }
- (void)webView:(WKWebView *)view didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error { [self done:@{@"error" : @"offline"}]; }
@end

extern "C" {
void BadieAppleSignIn(BadieReply reply) {
    if (badieApple) return BadieSay(reply, @{@"cancel" : @YES});
    NSString *nonce = BadieRandom(32);
    if (!nonce) return BadieSay(reply, @{@"error" : @"failed"});
    badieApple = [BadieApple new];
    badieApple.reply = reply;
    badieApple.nonce = nonce;
    ASAuthorizationAppleIDRequest *request = [[ASAuthorizationAppleIDProvider new] createRequest];
    request.requestedScopes = @[ ASAuthorizationScopeFullName, ASAuthorizationScopeEmail ];
    request.nonce = BadieHex(BadieHash(nonce));
    ASAuthorizationController *controller = [[ASAuthorizationController alloc] initWithAuthorizationRequests:@[ request ]];
    controller.delegate = badieApple;
    controller.presentationContextProvider = badieApple;
    [controller performRequests];
}

void BadieGoogleSignIn(const char *client, BadieReply reply) {
    if (badieGoogle) return BadieSay(reply, @{@"cancel" : @YES});
    NSString *id_ = [NSString stringWithUTF8String:client];
    NSString *verifier = BadieRandom(32), *nonce = BadieRandom(32), *state = BadieRandom(16);
    if (!verifier || !nonce || !state) return BadieSay(reply, @{@"error" : @"failed"});
    // 客户端号倒过来写就是跳回来的 scheme
    NSString *scheme = [[[id_ componentsSeparatedByString:@"."] reverseObjectEnumerator].allObjects componentsJoinedByString:@"."];
    NSString *redirect = [scheme stringByAppendingString:@":/oauthredirect"];
    NSURLComponents *page = [NSURLComponents componentsWithString:@"https://accounts.google.com/o/oauth2/v2/auth"];
    NSDictionary *ask = @{@"client_id" : id_, @"redirect_uri" : redirect, @"response_type" : @"code", @"scope" : @"openid email profile", @"code_challenge" : BadieBase64(BadieHash(verifier)),
                          @"code_challenge_method" : @"S256", @"nonce" : BadieHex(BadieHash(nonce)), @"state" : state, @"prompt" : @"select_account"};
    NSMutableArray *items = [NSMutableArray array];
    for (NSString *k in ask) [items addObject:[NSURLQueryItem queryItemWithName:k value:ask[k]]];
    page.queryItems = items;
    badieGoogle = [BadieGoogle new];
    badieGoogle.session = [[ASWebAuthenticationSession alloc] initWithURL:page.URL callbackURLScheme:scheme completionHandler:^(NSURL *back, NSError *error) {
        badieGoogle = nil;
        NSString *code = nil, *same = nil;
        for (NSURLQueryItem *x in back ? [NSURLComponents componentsWithURL:back resolvingAgainstBaseURL:NO].queryItems : @[]) {
            if ([x.name isEqualToString:@"code"]) code = x.value;
            if ([x.name isEqualToString:@"state"]) same = x.value;
        }
        if (!back) return BadieSay(reply, error.code == ASWebAuthenticationSessionErrorCodeCanceledLogin ? @{@"cancel" : @YES} : @{@"error" : @"google_failed"});
        // 在 Google 那边点了取消，或者不是这一次发起的
        if (!code || ![same isEqualToString:state]) return BadieSay(reply, @{@"cancel" : @YES});
        BadieGoogleToken(@{@"client_id" : id_, @"code" : code, @"code_verifier" : verifier, @"grant_type" : @"authorization_code", @"redirect_uri" : redirect}, nonce, reply);
    }];
    badieGoogle.session.presentationContextProvider = badieGoogle;
    if ([badieGoogle.session start]) return;
    badieGoogle = nil;
    BadieSay(reply, @{@"error" : @"google_failed"});
}

void BadieHuman(const char *page, BadieReply reply) {
    if (badieCheck) return BadieSay(reply, @{@"cancel" : @YES});
    UIWindow *window = BadieWindow();
    BadieCheck *check = badieCheck = [BadieCheck new];
    check.reply = reply;
    UIView *shade = check.shade = [[UIView alloc] initWithFrame:window.bounds];
    shade.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    shade.backgroundColor = [UIColor colorWithWhite:0 alpha:0.6];
    // 完全透明的网页会被系统停掉，留一点点
    shade.alpha = 0.011;
    shade.userInteractionEnabled = NO;
    WKWebViewConfiguration *how = [WKWebViewConfiguration new];
    how.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    [how.userContentController addScriptMessageHandler:check name:@"captcha"];
    CGFloat w = MIN(340, window.bounds.size.width - 24);
    WKWebView *web = check.web = [[WKWebView alloc] initWithFrame:CGRectMake((window.bounds.size.width - w) / 2, (window.bounds.size.height - 110) / 2, w, 110) configuration:how];
    web.autoresizingMask = UIViewAutoresizingFlexibleLeftMargin | UIViewAutoresizingFlexibleRightMargin | UIViewAutoresizingFlexibleTopMargin | UIViewAutoresizingFlexibleBottomMargin;
    web.navigationDelegate = check;
    web.layer.cornerRadius = 14;
    web.clipsToBounds = YES;
    [shade addSubview:web];
    // 不想验了：点旁边
    [shade addGestureRecognizer:[[UITapGestureRecognizer alloc] initWithTarget:check action:@selector(close)]];
    [window addSubview:shade];
    [web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:[NSString stringWithUTF8String:page]] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:20]];
    // 一直没动静就算没成；正等着他点的不算
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 25 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        if (badieCheck == check && check.shade.alpha < 0.5) [check done:@{@"error" : @"captcha_failed"}];
    });
}

// 哪个国家的手机（两个字母）。Unity 收到以后会 free
char *BadieCountry(void) {
    NSString *code = [NSLocale.currentLocale objectForKey:NSLocaleCountryCode];
    return strdup((code.length == 2 ? code : @"").UTF8String);
}
}
