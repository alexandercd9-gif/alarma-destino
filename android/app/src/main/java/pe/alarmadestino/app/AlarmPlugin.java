package pe.alarmadestino.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Alarma a nivel del sistema: notificación de máxima prioridad, categoría "alarma",
 * pantalla completa sobre el bloqueo y sonido que se repite hasta que se detiene.
 * Idea tomada del proyecto MIT rishabh00712/geo-location-alarm (notifee: loopSound + fullScreenAction).
 */
@CapacitorPlugin(name = "SystemAlarm")
public class AlarmPlugin extends Plugin {
    private static final String CHANNEL = "alarma_llegada_v1";
    private static final int ID = 4242;

    private void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Alarma de llegada", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Suena cuando estás llegando a tu destino");
        ch.setSound(Uri.parse("android.resource://" + c.getPackageName() + "/" + R.raw.alarma),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        ch.enableVibration(true);
        ch.setVibrationPattern(new long[]{0, 800, 400, 800, 400, 800});
        ch.setBypassDnd(true);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
    }

    /** Pide permisos y crea el canal; llamar al activar la alarma (con la app abierta). */
    @PluginMethod
    public void prepare(PluginCall call) {
        Context c = getContext();
        ensureChannel(c);
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(getActivity(), new String[]{Manifest.permission.POST_NOTIFICATIONS}, 7001);
        }
        JSObject r = new JSObject();
        r.put("ok", true);
        call.resolve(r);
    }

    @PluginMethod
    public void ring(PluginCall call) {
        Context c = getContext();
        ensureChannel(c);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(c, 0, open, fl);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(call.getString("title", "¡Estás llegando!"))
            .setContentText(call.getString("body", "Tu destino está cerca"))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setContentIntent(pi)
            .setFullScreenIntent(pi, true)
            .setSound(Uri.parse("android.resource://" + c.getPackageName() + "/" + R.raw.alarma), android.media.AudioManager.STREAM_ALARM)
            .setVibrate(new long[]{0, 800, 400, 800, 400, 800});
        Notification n = b.build();
        n.flags |= Notification.FLAG_INSISTENT; // repite el sonido hasta que se detiene
        ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).notify(ID, n);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        ((NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE)).cancel(ID);
        call.resolve();
    }
}
