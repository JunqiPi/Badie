package rsvp.badie.play;

import android.app.Activity;
import android.content.Context;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.view.Display;
import android.view.WindowManager;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** 要系统帮忙的：震动、屏幕刷新率、回桌面。App/Droid.cs 从这里叫。两个版本都带着，不碰网络 */
public final class Phone {
    private Phone() {}

    // ———— 震动。和 iPhone 那边（Plugins/iOS/Buzz.mm）同样三个数：多重、多脆、后面拖多久

    /** 发震动要等系统答应，别占着画面那条线程 */
    private static final ExecutorService hand = Executors.newSingleThreadExecutor();
    private static Vibrator motor;
    /** 会不会系统调好的那几种手感（安卓 11 起，看马达）；能不能调轻重（安卓 8 起，看马达） */
    private static boolean rich, fine;

    public static void ready(Activity app) {
        motor = Build.VERSION.SDK_INT >= 31 ? app.getSystemService(VibratorManager.class).getDefaultVibrator() : (Vibrator) app.getSystemService(Context.VIBRATOR_SERVICE);
        if (motor == null || !motor.hasVibrator()) {
            motor = null;
            return;
        }
        fine = Build.VERSION.SDK_INT >= 26 && motor.hasAmplitudeControl();
        rich = Build.VERSION.SDK_INT >= 30 && motor.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_CLICK, VibrationEffect.Composition.PRIMITIVE_TICK, VibrationEffect.Composition.PRIMITIVE_QUICK_FALL);
    }

    public static void buzz(float hard, float sharp, float tail) {
        if (motor != null) hand.execute(() -> go(Math.max(0.05f, Math.min(1, hard)), sharp, tail));
    }

    private static void go(float hard, float sharp, float tail) {
        // 越脆越短
        long hit = Math.round(24 - 12 * sharp);
        if (Build.VERSION.SDK_INT < 26) {
            motor.vibrate(Math.round(hit * (0.4f + hard) + tail * 80));
            return;
        }
        VibrationEffect effect;
        if (rich && Build.VERSION.SDK_INT >= 30) {
            VibrationEffect.Composition all = VibrationEffect.startComposition();
            // 又轻又脆的是点按钮、提醒对面要杀了，别的都是打到球
            all.addPrimitive(sharp > 0.7f && hard < 0.5f ? VibrationEffect.Composition.PRIMITIVE_TICK : VibrationEffect.Composition.PRIMITIVE_CLICK, hard);
            if (tail > 0) all.addPrimitive(VibrationEffect.Composition.PRIMITIVE_QUICK_FALL, Math.min(1, hard * 0.45f + tail), 12);
            effect = all.compose();
        } else if (fine) {
            // 余震分四段，越来越轻
            long part = Math.round(tail * 1000 / 4);
            effect = tail > 0
                ? VibrationEffect.createWaveform(new long[] {hit, part, part, part, part}, new int[] {strong(hard), strong(hard * 0.45f), strong(hard * 0.3f), strong(hard * 0.18f), strong(hard * 0.08f)}, -1)
                : VibrationEffect.createOneShot(hit, strong(hard));
        } else {
            // 马达只会一种力气：轻重换成长短
            effect = VibrationEffect.createOneShot(Math.round(hit * (0.4f + hard) + tail * 80), VibrationEffect.DEFAULT_AMPLITUDE);
        }
        if (Build.VERSION.SDK_INT >= 33) motor.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_MEDIA));
        else motor.vibrate(effect, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME).build());
    }

    private static int strong(float part) {
        return Math.max(1, Math.min(255, Math.round(part * 255)));
    }

    // ———— 屏幕

    /** 屏幕能到 120 赫兹就开到 120：很多手机不说就只给 60。分辨率不动 */
    public static void smooth(Activity app, float top) {
        app.runOnUiThread(() -> {
            Display screen = app.getWindowManager().getDefaultDisplay();
            Display.Mode now = screen.getMode(), best = null;
            for (Display.Mode m : screen.getSupportedModes())
                if (m.getPhysicalWidth() == now.getPhysicalWidth() && m.getPhysicalHeight() == now.getPhysicalHeight() && m.getRefreshRate() < top + 1 && (best == null || m.getRefreshRate() > best.getRefreshRate())) best = m;
            WindowManager.LayoutParams how = app.getWindow().getAttributes();
            if (best == null || how.preferredDisplayModeId == best.getModeId()) return;
            how.preferredDisplayModeId = best.getModeId();
            app.getWindow().setAttributes(how);
        });
    }

    /** 回桌面，游戏留在后台 */
    public static void home(Activity app) {
        app.runOnUiThread(() -> app.moveTaskToBack(true));
    }
}
