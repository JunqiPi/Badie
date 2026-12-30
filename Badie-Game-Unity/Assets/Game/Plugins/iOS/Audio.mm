// 手机的声音通道。Unity 默认走“环境声”：手机一开静音，整个游戏就没声，屏幕上又看不出来，像是坏了。
// 改成“播放”：静音时也响，要关在游戏的设置里关。用户自己在放的歌不掐掉
#import <AVFoundation/AVFoundation.h>

static NSString *trouble = @"";

extern "C" {

// force 0：只看一眼通道有没有被 Unity 改回去，没改就什么都不做
void badieAudioReady(int force) {
    AVAudioSession *s = AVAudioSession.sharedInstance;
    NSError *no = nil;
    AVAudioSessionCategoryOptions mix = AVAudioSessionCategoryOptionMixWithOthers;
    BOOL ours = [s.category isEqualToString:AVAudioSessionCategoryPlayback] && (s.categoryOptions & mix);
    if (ours && !force) return;
    if (!ours)
        [s setCategory:AVAudioSessionCategoryPlayback mode:AVAudioSessionModeDefault options:mix error:&no];
    if (no) trouble = [NSString stringWithFormat:@"category %ld", (long)no.code];
    no = nil;
    [s setActive:YES error:&no];
    if (no) trouble = [NSString stringWithFormat:@"active %ld", (long)no.code];
}

// Unity 收到以后会 free，要给 malloc 出来的
char *badieAudioState(void) {
    AVAudioSession *s = AVAudioSession.sharedInstance;
    NSMutableArray *to = [NSMutableArray array];
    for (AVAudioSessionPortDescription *p in s.currentRoute.outputs) [to addObject:p.portType];
    NSString *kind = [s.category stringByReplacingOccurrencesOfString:@"AVAudioSessionCategory" withString:@""];
    return strdup([NSString stringWithFormat:@"%@ | %@ %.0f vol %.2f %@ %@", [NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleVersion"], kind, s.sampleRate, s.outputVolume, [to componentsJoinedByString:@"+"], trouble].UTF8String);
}

}
