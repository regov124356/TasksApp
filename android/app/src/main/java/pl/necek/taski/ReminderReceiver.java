package pl.necek.taski;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.firestore.DocumentSnapshot;
import com.google.firebase.firestore.FirebaseFirestore;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicInteger;

public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        ReminderScheduler.scheduleNext(ctx);
        Context app = ctx.getApplicationContext();
        PendingResult pending = goAsync();
        boolean noon = Calendar.getInstance().get(Calendar.HOUR_OF_DAY) == ReminderScheduler.FIRST_HOUR;
        AtomicInteger jobs = new AtomicInteger(noon ? 2 : 1);
        Runnable finish = () -> { if (jobs.decrementAndGet() == 0) pending.finish(); };

        if (noon) {
            new Thread(() -> {
                try { UpdateChecker.checkAndNotify(app); } catch (Exception ignored) {}
                finish.run();
            }).start();
        }

        FirebaseUser user;
        try {
            user = FirebaseAuth.getInstance().getCurrentUser();
        } catch (Exception e) {
            user = null;
        }
        if (user == null || user.getEmail() == null) { finish.run(); return; }

        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        String email = user.getEmail().toLowerCase(Locale.ROOT);
        FirebaseFirestore.getInstance().collection("tasks")
                .whereEqualTo("done", false)
                .get()
                .addOnSuccessListener(snap -> {
                    List<String> titles = new ArrayList<>();
                    for (DocumentSnapshot d : snap.getDocuments()) {
                        String from = d.getString("from");
                        String to = d.getString("to");
                        if (from != null && to != null && from.compareTo(today) <= 0 && to.compareTo(today) >= 0 && isFor(d, email)) {
                            titles.add(d.getString("title"));
                        }
                    }
                    if (titles.isEmpty()) Notifier.cancelReminder(app);
                    else Notifier.showReminder(app, titles);
                    finish.run();
                })
                .addOnFailureListener(e -> finish.run());
    }

    private static boolean isFor(DocumentSnapshot d, String email) {
        Object list = d.get("assignees");
        if (list instanceof List) {
            List<?> a = (List<?>) list;
            return a.isEmpty() || a.contains(email);
        }
        return email.equals(d.getString("assigneeEmail"));
    }
}
