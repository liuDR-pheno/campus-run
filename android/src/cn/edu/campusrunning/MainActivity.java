package cn.edu.campusrunning;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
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
import android.webkit.ClientCertRequest;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import java.io.InputStream;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Instant;
import java.util.ArrayList;
import org.json.JSONObject;

public final class MainActivity extends Activity implements LocationListener, SensorEventListener {
    private static final Uri ORIGIN = Uri.parse(CampusEndpoint.ORIGIN);
    private WebView browser;
    private LocationManager location;
    private SensorManager sensors;
    private boolean recording;
    private boolean wanted;
    private boolean asking;
    private int steps = -1;
    private float baseline = -1;
    private boolean visible;
    private String captureOwner;
    private String captureId;
    private final Runnable captureObserver = () -> send("window.campusCaptureChanged?.()");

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
                return !isCampusOrigin(request.getUrl());
            }

            @Override public void onReceivedClientCertRequest(WebView view, ClientCertRequest request) {
                if (!"https".equals(ORIGIN.getScheme())
                        || !ORIGIN.getHost().equalsIgnoreCase(request.getHost())
                        || request.getPort() != originPort(ORIGIN)) {
                    request.cancel();
                    return;
                }
                try (InputStream keyStream = getAssets().open("client-key.der");
                     InputStream certStream = getAssets().open("client-cert.der")) {
                    byte[] encodedKey = new byte[keyStream.available()];
                    new java.io.DataInputStream(keyStream).readFully(encodedKey);
                    PrivateKey key = KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(encodedKey));
                    X509Certificate cert = (X509Certificate) CertificateFactory.getInstance("X.509")
                            .generateCertificate(certStream);
                    request.proceed(key, new X509Certificate[]{cert});
                } catch (IOException | GeneralSecurityException e) {
                    request.cancel();
                }
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!isCampusOrigin(uri) || !"GET".equals(request.getMethod())) return null;
                String path = uri.getPath();
                if (path == null || path.startsWith("/api/")) return null;
                if ("/".equals(path)) path = "/index.html";
                if (!path.matches("/[A-Za-z0-9_./-]+") || path.contains("..")) return null;
                try {
                    InputStream resource = getAssets().open("campus" + path);
                    return new WebResourceResponse(assetType(path), "UTF-8", resource);
                } catch (IOException missingAsset) {
                    return null;
                }
            }
        });
        browser.addJavascriptInterface(new Recorder(), "CampusAndroid");
        setContentView(browser);
        browser.loadUrl(CampusEndpoint.ORIGIN + "/");
    }

    private static boolean isCampusOrigin(Uri uri) {
        return ORIGIN.getScheme().equalsIgnoreCase(uri.getScheme())
                && ORIGIN.getHost().equalsIgnoreCase(uri.getHost())
                && originPort(ORIGIN) == originPort(uri);
    }

    private static int originPort(Uri uri) {
        return uri.getPort() != -1 ? uri.getPort() : ("https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80);
    }

    private static String assetType(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    public final class Recorder {
        @JavascriptInterface public String readRunDraft(String owner) {
            if (!RunCaptureService.validKey(owner)) throw new IllegalArgumentException("Invalid owner");
            return RunSampleStore.get(MainActivity.this).draft(ORIGIN.toString(), owner);
        }
        @JavascriptInterface public void saveRunDraft(String owner, String snapshot) {
            if (!RunCaptureService.validKey(owner) || snapshot == null)
                throw new IllegalArgumentException("Invalid draft");
            RunSampleStore.get(MainActivity.this).saveDraft(ORIGIN.toString(), owner, snapshot);
        }
        @JavascriptInterface public void clearRunDraft(String owner, String snapshot) {
            if (!RunCaptureService.validKey(owner) || snapshot == null)
                throw new IllegalArgumentException("Invalid draft");
            RunSampleStore.get(MainActivity.this).clearDraft(ORIGIN.toString(), owner, snapshot);
        }
        @JavascriptInterface public void startRun() { runOnUiThread(() -> { wanted=true; startLocation(); }); }
        @JavascriptInterface public void stopRun() { runOnUiThread(() -> { wanted=false; stopLocation(); }); }
        @JavascriptInterface public void startCapture(String owner, String id) {
            if (RunCaptureService.validKey(owner) && RunCaptureService.validKey(id))
                runOnUiThread(() -> requestCapture(owner, id));
        }
        @JavascriptInterface public String captureState(String owner, String id) {
            return validCapture(owner, id) ? RunCaptureService.state(owner, id) : "stopped";
        }
        @JavascriptInterface public String captureSamples(String owner, String id, long after) {
            return validCapture(owner, id) ? RunSampleStore.get(MainActivity.this).after(owner, id, after).toString() : "[]";
        }
        @JavascriptInterface public void pauseCapture(String owner, String id, long duration) {
            if (validCapture(owner, id)) RunCaptureService.pause(owner, id, duration);
        }
        @JavascriptInterface public void stopCapture(String owner, String id) {
            if (validCapture(owner, id)) {
                RunCaptureService.stop(owner, id);
                runOnUiThread(() -> {
                    if (owner.equals(captureOwner) && id.equals(captureId)) {
                        captureOwner = null;
                        captureId = null;
                    }
                });
            }
        }
        @JavascriptInterface public void clearCapture(String owner, String id) {
            if (validCapture(owner, id)) {
                stopCapture(owner, id);
                RunSampleStore.get(MainActivity.this).clear(owner, id);
            }
        }
    }

    private static boolean validCapture(String owner, String id) {
        return RunCaptureService.validKey(owner) && RunCaptureService.validKey(id);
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
        if (code == 21) {
            if (captureOwner == null) return;
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                captureOwner = null;
                captureId = null;
                send("window.campusGpsError?.('请允许精确定位')");
            } else if (visible) launchCapture();
            return;
        }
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
        visible = false;
        RunCaptureService.unobserve(captureObserver);
        if (!asking && wanted) {
            wanted=false;
            stopLocation();
        }
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        visible = true;
        RunCaptureService.observe(captureObserver);
        if (captureOwner != null && checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED) launchCapture();
        captureObserver.run();
    }

    private void requestCapture(String owner, String id) {
        if (!visible) {
            send("window.campusGpsError?.('请在校园跑界面开始运动')");
            return;
        }
        if (!"stopped".equals(RunCaptureService.state(owner, id))) return;
        captureOwner = owner;
        captureId = id;
        ArrayList<String> permissions = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            permissions.add(Manifest.permission.ACCESS_FINE_LOCATION);
            permissions.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        }
        if (Build.VERSION.SDK_INT >= 29 && checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION)
                != PackageManager.PERMISSION_GRANTED) permissions.add(Manifest.permission.ACTIVITY_RECOGNITION);
        android.content.SharedPreferences settings = getSharedPreferences("capture-permissions", MODE_PRIVATE);
        if (Build.VERSION.SDK_INT >= 33 && !settings.getBoolean("notifications-asked", false)
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            settings.edit().putBoolean("notifications-asked", true).apply();
            permissions.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (permissions.isEmpty()) launchCapture();
        else requestPermissions(permissions.toArray(new String[0]), 21);
    }

    private void launchCapture() {
        String owner = captureOwner;
        String id = captureId;
        captureOwner = null;
        captureId = null;
        if (!location.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
            send("window.campusGpsError?.('请打开手机定位')");
            return;
        }
        if (!RunCaptureService.prepare(owner, id)) {
            send("window.campusGpsError?.('已有跑步记录正在采集')");
            return;
        }
        try {
            startForegroundService(new Intent(this, RunCaptureService.class)
                    .putExtra("owner", owner).putExtra("runId", id));
        } catch (SecurityException | IllegalStateException error) {
            RunCaptureService.stop(owner, id);
            send("window.campusGpsError?.('无法开启后台跑步记录，请检查定位权限后重试')");
        }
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
