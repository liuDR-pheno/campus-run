package cn.edu.campusrunning;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.location.Location;
import org.json.JSONArray;

final class RunSampleStore extends SQLiteOpenHelper {
    private static RunSampleStore instance;

    static synchronized RunSampleStore get(Context context) {
        if (instance == null) instance = new RunSampleStore(context.getApplicationContext());
        return instance;
    }

    private RunSampleStore(Context context) {
        super(context, "run-samples.db", null, 2);
        setWriteAheadLoggingEnabled(true);
    }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE samples (owner TEXT, run_id TEXT, millis INTEGER, latitude REAL, "
                + "longitude REAL, steps INTEGER, accuracy REAL, PRIMARY KEY(owner, run_id, millis))");
        createDrafts(db);
    }

    @Override public void onUpgrade(SQLiteDatabase db, int from, int to) {
        if (from == 1 && to == 2) createDrafts(db);
        else throw new IllegalStateException("Unexpected sample database version");
    }

    private static void createDrafts(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE run_drafts (origin TEXT NOT NULL, owner TEXT NOT NULL, "
                + "snapshot TEXT, PRIMARY KEY(origin, owner))");
    }

    String draft(String origin, String owner) {
        try (Cursor rows = getReadableDatabase().query("run_drafts", new String[]{"snapshot"},
                "origin=? AND owner=?", new String[]{origin, owner}, null, null, null)) {
            if (!rows.moveToFirst()) return null;
            // A cleared row prevents an older WebView copy from being migrated again.
            return rows.isNull(0) ? "null" : rows.getString(0);
        }
    }

    void saveDraft(String origin, String owner, String snapshot) {
        ContentValues values = new ContentValues();
        values.put("origin", origin);
        values.put("owner", owner);
        values.put("snapshot", snapshot);
        getWritableDatabase().replaceOrThrow("run_drafts", null, values);
    }

    void clearDraft(String origin, String owner, String snapshot) {
        ContentValues values = new ContentValues();
        values.putNull("snapshot");
        getWritableDatabase().update("run_drafts", values,
                "origin=? AND owner=? AND snapshot=?", new String[]{origin, owner, snapshot});
    }

    void add(String owner, String runId, Location point, int steps) {
        getWritableDatabase().execSQL("INSERT INTO samples VALUES(?,?,?,?,?,?,?)",
                new Object[]{owner, runId, point.getTime(), point.getLatitude(), point.getLongitude(),
                        steps, point.getAccuracy()});
    }

    JSONArray after(String owner, String runId, long millis) {
        JSONArray result = new JSONArray();
        try (Cursor rows = getReadableDatabase().rawQuery(
                "SELECT millis,latitude,longitude,steps,accuracy FROM samples "
                        + "WHERE owner=? AND run_id=? AND millis>? ORDER BY millis",
                new String[]{owner, runId, Long.toString(millis)})) {
            while (rows.moveToNext()) {
                JSONArray point = new JSONArray();
                point.put(rows.getLong(0));
                // These finite values were checked before insertion.
                point.put(rows.getString(1));
                point.put(rows.getString(2));
                point.put(rows.getInt(3));
                point.put(rows.getString(4));
                result.put(point);
            }
        }
        return result;
    }

    void clear(String owner, String runId) {
        getWritableDatabase().delete("samples", "owner=? AND run_id=?",
                new String[]{owner, runId});
    }
}
