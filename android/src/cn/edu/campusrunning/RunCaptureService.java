package cn.edu.campusrunning;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;

public final class RunCaptureService extends Service implements LocationListener, SensorEventListener {
    private static final String CHANNEL = "run-capture";
    private static final int NOTIFICATION_ID = 41;
    private static final int MAX_POINTS = 1000;
    private static RunCaptureService current;
    private static String requestedOwner;
    private static String requestedId;
    private static String failedOwner;
    private static String failedId;
    private static Runnable observer;
    private final Handler main = new Handler(Looper.getMainLooper());
    private LocationManager locations;
    private SensorManager sensors;
    private String owner;
    private String runId;
    private long pauseFrom;
    private long pauseUntil;
    private long startedNanos;
    private long lastMillis;
    private boolean gpsEnabled;
    private int sampleCount;
    private int steps = -1;
    private int lastHardwareSteps = -1;

    static synchronized void observe(Runnable listener) { observer = listener; }
    static synchronized void unobserve(Runnable listener) {
        if (observer == listener) observer = null;
    }

    static boolean validKey(String value) {
        return value != null && value.matches("[A-Za-z0-9_-]{1,80}");
    }

    private static boolean matches(String user, String id) {
        return current != null && user.equals(current.owner) && id.equals(current.runId);
    }

    static synchronized String state(String user, String id) {
        if (user.equals(requestedOwner) && id.equals(requestedId)) return "starting";
        if (user.equals(failedOwner) && id.equals(failedId)) return "error";
        if (!matches(user, id)) return "stopped";
        return current.gpsEnabled ? "running" : "gps-off";
    }

    static synchronized boolean prepare(String user, String id) {
        if (current != null || requestedId != null) return false;
        requestedOwner = user;
        requestedId = id;
        failedOwner = null;
        failedId = null;
        return true;
    }

    static synchronized void pause(String user, String id, long milliseconds) {
        if (!matches(user, id)) return;
        long now = SystemClock.elapsedRealtime();
        if (milliseconds > 0) {
            current.pauseFrom = now;
            current.pauseUntil = now + Math.min(120000, milliseconds);
        } else {
            current.pauseUntil = Math.min(current.pauseUntil, now);
        }
    }

    static synchronized void stop(String user, String id) {
        if (user.equals(requestedOwner) && id.equals(requestedId)) {
            requestedOwner = null;
            requestedId = null;
        }
        if (!matches(user, id)) return;
        RunCaptureService service = current;
        current = null; // Reject further samples before JavaScript reads the final snapshot.
        service.main.post(() -> {
            synchronized (RunCaptureService.class) {
                if (current != service) service.stopSelf();
            }
        });
    }

    private static synchronized void signal() {
        if (observer != null) observer.run();
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        locations = getSystemService(LocationManager.class);
        sensors = getSystemService(SensorManager.class);
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL, "跑步记录", NotificationManager.IMPORTANCE_LOW));
    }

    @SuppressWarnings("MissingPermission")
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) { stopSelf(startId); return START_NOT_STICKY; }
        String user = intent.getStringExtra("owner");
        String id = intent.getStringExtra("runId");
        synchronized (RunCaptureService.class) {
            if (!validKey(user) || !validKey(id) || !user.equals(requestedOwner) || !id.equals(requestedId)) {
                if (current == null) stopSelf(startId);
                return START_NOT_STICKY;
            }
            if (current != null) return START_NOT_STICKY;
            requestedOwner = null;
            requestedId = null;
            owner = user;
            runId = id;
            current = this;
            pauseFrom = 0;
            pauseUntil = 0;
            startedNanos = SystemClock.elapsedRealtimeNanos();
            lastMillis = 0;
            sampleCount = 0;
            steps = -1;
            lastHardwareSteps = -1;
            gpsEnabled = locations.isProviderEnabled(LocationManager.GPS_PROVIDER);
        }
        try {
            Sensor counter = sensors.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
            boolean useSteps = counter != null && (Build.VERSION.SDK_INT < 29
                    || checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED);
            Notification notice = new Notification.Builder(this, CHANNEL)
                    .setSmallIcon(android.R.drawable.ic_menu_mylocation)
                    .setContentTitle("校园跑进行中")
                    .setContentText("点此返回跑步界面，可查看、暂停或结束记录")
                    .setVisibility(Notification.VISIBILITY_PRIVATE)
                    .setOngoing(true)
                    .setContentIntent(PendingIntent.getActivity(this, 0,
                            new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
                    .build();
            if (Build.VERSION.SDK_INT >= 29) {
                int type = ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION;
                if (Build.VERSION.SDK_INT >= 34 && useSteps)
                    type |= ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH;
                startForeground(NOTIFICATION_ID, notice, type);
            } else {
                startForeground(NOTIFICATION_ID, notice);
            }
            locations.requestLocationUpdates(LocationManager.GPS_PROVIDER, 3000, 1, this);
            if (useSteps) sensors.registerListener(this, counter, SensorManager.SENSOR_DELAY_NORMAL);
        } catch (SecurityException | IllegalStateException error) {
            fail();
        }
        signal();
        // A force stop must leave a recoverable draft and must never restart GPS without the user.
        return START_NOT_STICKY;
    }

    @Override public void onLocationChanged(Location point) {
        synchronized (RunCaptureService.class) {
            long fixElapsed = point.getElapsedRealtimeNanos() / 1000000;
            if (current != this || SystemClock.elapsedRealtime() < pauseUntil
                    || (fixElapsed >= pauseFrom && fixElapsed < pauseUntil)
                    || point.getElapsedRealtimeNanos() < startedNanos
                    || !point.hasAccuracy() || !Float.isFinite(point.getAccuracy())
                    || point.getAccuracy() <= 0 || point.getAccuracy() > 25
                    || !Double.isFinite(point.getLatitude()) || !Double.isFinite(point.getLongitude())
                    || Math.abs(System.currentTimeMillis() - point.getTime()) > 15000
                    || point.getTime() <= lastMillis) return;
            try {
                RunSampleStore.get(this).add(owner, runId, point, steps);
            } catch (android.database.sqlite.SQLiteException error) {
                fail();
                signal();
                return;
            }
            lastMillis = point.getTime();
            if (++sampleCount == MAX_POINTS) stop(owner, runId);
        }
        signal();
    }

    private void fail() {
        synchronized (RunCaptureService.class) {
            failedOwner = owner;
            failedId = runId;
            stop(owner, runId);
        }
    }

    @Override public void onProviderDisabled(String provider) { setGpsEnabled(false); }
    @Override public void onProviderEnabled(String provider) { setGpsEnabled(true); }
    private void setGpsEnabled(boolean enabled) {
        synchronized (RunCaptureService.class) { gpsEnabled = enabled; }
        signal();
    }

    @Override public void onSensorChanged(SensorEvent event) {
        int total = Math.round(event.values[0]);
        synchronized (RunCaptureService.class) {
            if (lastHardwareSteps >= 0 && SystemClock.elapsedRealtime() >= pauseUntil)
                steps += Math.max(0, total - lastHardwareSteps);
            if (steps < 0) steps = 0;
            lastHardwareSteps = total;
        }
    }

    @Override public void onAccuracyChanged(Sensor sensor, int accuracy) { }

    @Override public void onDestroy() {
        synchronized (RunCaptureService.class) {
            if (current == this) current = null;
        }
        locations.removeUpdates(this);
        sensors.unregisterListener(this);
        stopForeground(STOP_FOREGROUND_REMOVE);
        signal();
        super.onDestroy();
    }
}
