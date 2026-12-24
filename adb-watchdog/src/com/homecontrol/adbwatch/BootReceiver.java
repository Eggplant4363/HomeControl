// Auto-start the watchdog after boot: a reboot is exactly when the tablet's
// wireless adb dies (service.adb.tcp.port prop does not survive Android 6
// reboots), so the receiver puts it back ~immediately without any PC action.
package com.homecontrol.adbwatch;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

public class BootReceiver extends BroadcastReceiver {
    private static final String TAG = "HcAdbWatch";

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? "" : String.valueOf(intent.getAction());
        Log.i(TAG, "boot: " + action);
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || "android.intent.action.QUICKBOOT_POWERON".equals(action)) {
            try {
                context.startService(new Intent(context, WatchService.class));
            } catch (Throwable t) {
                Log.w(TAG, "start failed: " + t);
            }
        }
    }
}