// 系统的分享面板：把和朋友打的链接发出去
#import <UIKit/UIKit.h>

extern "C" UIViewController *UnityGetGLViewController(void);

extern "C" void badieShare(const char *text, const char *url) {
    NSURL *link = url ? [NSURL URLWithString:@(url)] : nil;
    if (!link) return;
    UIViewController *from = UnityGetGLViewController();
    if (!from || from.presentedViewController) return;
    UIActivityViewController *sheet = [[UIActivityViewController alloc] initWithActivityItems:@[@(text ?: ""), link] applicationActivities:nil];
    // iPad 上是从一个点弹出来的气泡，没有锚点会闪退
    UIPopoverPresentationController *bubble = sheet.popoverPresentationController;
    bubble.sourceView = from.view;
    bubble.sourceRect = CGRectMake(CGRectGetMidX(from.view.bounds), CGRectGetMaxY(from.view.bounds) - 160, 1, 1);
    [from presentViewController:sheet animated:YES completion:nil];
}
