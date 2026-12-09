package app.taski;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        ReminderScheduler.scheduleNext(ctx);
        Context app = ctx.getApplicationContext();
        PendingResult pending = goAsync();
        new Thread(() -> {
            try { UpdateChecker.checkAndNotify(app); } catch (Exception ignored) {}
            pending.finish();
        }).start();
    }
}
