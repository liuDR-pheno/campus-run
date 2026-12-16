package cn.edu.campusrunning;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.time.Instant;
import org.json.JSONObject;

public final class MainActivity extends Activity implements LocationListener, SensorEventListener {
    private static final String URL = "http://127.0.0.1:8765/";
    private WebView browser;
    private LocationManager location;
    private SensorManager sensors;
    private boolean recording;
    private boolean wanted;
    private boolean asking;
    private int steps = -1;
    private float baseline = -1;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        location = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        sensors = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        browser = new WebView(this);
        WebSettings settings = browser.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        browser.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                return !"http".equals(uri.getScheme()) || !"127.0.0.1".equals(uri.getHost()) || uri.getPort() != 8765;
            }
        });
        browser.addJavascriptInterface(new Recorder(), "CampusAndroid");
        setContentView(browser);
        browser.loadUrl(URL);
    }

    public final class Recorder {
        @JavascriptInterface public void startRun() { runOnUiThread(() -> { wanted=true; startLocation(); }); }
        @JavascriptInterface public void stopRun() { runOnUiThread(() -> { wanted=false; stopLocation(); }); }
    }

    private void send(String script) {
        browser.evaluateJavascript(script, null);
    }

    @SuppressWarnings("MissingPermission")
    private void startLocation() {
        if (recording || !wanted) return;
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            asking=true;
            if (Build.VERSION.SDK_INT >= 29) {
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACTIVITY_RECOGNITION}, 17);
            } else {
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, 17);
            }
            return;
        }
        if (!location.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
            wanted=false;
            send("window.campusGpsError?.('请打开手机定位')");
            return;
        }
        location.requestLocationUpdates(LocationManager.GPS_PROVIDER, 3000, 1, this);
        Sensor counter = sensors.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
        if (counter != null && (Build.VERSION.SDK_INT < 29 ||
                checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION)==PackageManager.PERMISSION_GRANTED)) {
            sensors.registerListener(this, counter, SensorManager.SENSOR_DELAY_NORMAL);
        }
        recording=true;
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code!=17) return;
        asking=false;
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED) startLocation();
        else { wanted=false; send("window.campusGpsError?.('请允许精确定位')"); }
    }

    private void stopLocation() {
        if (recording) location.removeUpdates(this);
        sensors.unregisterListener(this);
        recording=false;
        baseline=-1;
        steps=-1;
    }

    @Override protected void onPause() {
        if (!asking) {
            if (wanted) send("window.campusGpsPaused?.()");
            wanted=false;
            stopLocation();
        }
        super.onPause();
    }

    @Override public void onLocationChanged(Location point) {
        if (!recording || !point.hasAccuracy() || point.getAccuracy()>35f) return;
        String when=JSONObject.quote(Instant.ofEpochMilli(point.getTime()).toString());
        send("window.campusGpsPoint?.("+point.getLatitude()+","+point.getLongitude()+","+when+","+steps+","+point.getAccuracy()+")");
    }

    @Override public void onProviderDisabled(String provider) {
        if (recording && LocationManager.GPS_PROVIDER.equals(provider)) {
            wanted=false;
            stopLocation();
            send("window.campusGpsError?.('GPS 已关闭，请打开定位后重试')");
        }
    }

    @Override public void onSensorChanged(SensorEvent event) {
        if (baseline<0) baseline=event.values[0];
        steps=Math.round(event.values[0]-baseline);
    }
    @Override public void onAccuracyChanged(Sensor sensor,int accuracy) { }
}
