// 震动：Core Haptics。一下短的，后面可以拖一段越来越轻的余震
#import <CoreHaptics/CoreHaptics.h>
#import <UIKit/UIKit.h>

static CHHapticEngine *engine;
static BOOL running;

extern "C" void badieBuzzReady() {
    if (engine || !CHHapticEngine.capabilitiesForHardware.supportsHaptics) return;
    engine = [[CHHapticEngine alloc] initAndReturnError:nil];
    engine.playsHapticsOnly = YES;
    engine.autoShutdownEnabled = YES;
    engine.stoppedHandler = ^(CHHapticEngineStoppedReason reason) { running = NO; };
    engine.resetHandler = ^{ running = NO; };
}

extern "C" void badieBuzz(float hard, float sharp, float tail) {
    if (!engine) return;
    if (!running) running = [engine startAndReturnError:nil];
    if (!running) return;
    CHHapticEventParameter *(^set)(CHHapticEventParameterID, float) = ^(CHHapticEventParameterID which, float value) {
        return [[CHHapticEventParameter alloc] initWithParameterID:which value:value];
    };
    NSMutableArray *events = [NSMutableArray arrayWithObject:[[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticTransient
        parameters:@[set(CHHapticEventParameterIDHapticIntensity, hard), set(CHHapticEventParameterIDHapticSharpness, sharp)] relativeTime:0]];
    if (tail > 0) [events addObject:[[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticContinuous
        parameters:@[set(CHHapticEventParameterIDHapticIntensity, hard * 0.45f), set(CHHapticEventParameterIDHapticSharpness, sharp * 0.4f), set(CHHapticEventParameterIDDecayTime, tail), set(CHHapticEventParameterIDSustained, 0)]
        relativeTime:0.012 duration:tail]];
    CHHapticPattern *pattern = [[CHHapticPattern alloc] initWithEvents:events parameters:@[] error:nil];
    [[engine createPlayerWithPattern:pattern error:nil] startAtTime:CHHapticTimeImmediate error:nil];
}
