package my.avtrcrew.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.RelativeSizeSpan;
import android.text.style.StyleSpan;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** Home screen widget: currency items and flying hours from the logbook's widget function. */
public class AvtrWidget extends AppWidgetProvider {
    static final String API = "https://ydrumjacfpvolmkwhxxa.supabase.co/functions/v1/widget?t=";
    static final String APP = "https://avtrcrew.github.io/avtr-logbook/";
    static final String REFRESH = "my.avtrcrew.widget.REFRESH";
    static final int OVER = 0xFFFF4D4F, SOON = 0xFFFFB020, OK = 0xFF22C55E, NONE = 0xFF8A8F98, MUT = 0x99FFFFFF;
    static final int[] ROW = {R.id.r0, R.id.r1, R.id.r2, R.id.r3, R.id.r4, R.id.r5};
    static final int[] DOT = {R.id.d0, R.id.d1, R.id.d2, R.id.d3, R.id.d4, R.id.d5};
    static final int[] NAME = {R.id.n0, R.id.n1, R.id.n2, R.id.n3, R.id.n4, R.id.n5};
    static final int[] LEFT = {R.id.l0, R.id.l1, R.id.l2, R.id.l3, R.id.l4, R.id.l5};
    static final int[] DUE = {R.id.u0, R.id.u1, R.id.u2, R.id.u3, R.id.u4, R.id.u5};

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) { refreshAsync(c); }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { refreshAsync(c); }

    @Override
    public void onReceive(Context c, Intent i) {
        super.onReceive(c, i);
        if (REFRESH.equals(i.getAction())) refreshAsync(c);
    }

    private void refreshAsync(Context c) {
        final PendingResult pr = goAsync();
        final Context app = c.getApplicationContext();
        new Thread(() -> {
            try { update(app); } finally { pr.finish(); }
        }).start();
    }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("avtr", Context.MODE_PRIVATE); }

    /** Fetches the summary and redraws every AVTR widget. Call off the main thread. */
    static void update(Context c) {
        SharedPreferences p = prefs(c);
        String key = p.getString("key", "");
        JSONObject d = null;
        String err = null;
        boolean stale = false;
        if (key.isEmpty()) {
            err = "Open AVTR Widget and link your logbook.";
        } else {
            try {
                d = fetch(API + key);
                if (d.has("error")) { err = d.optString("error"); d = null; }
                else p.edit().putString("last", d.toString()).apply();
            } catch (Exception e) {
                String last = p.getString("last", null);
                if (last != null) { try { d = new JSONObject(last); stale = true; } catch (Exception ignored) { } }
                if (d == null) err = "No connection. Tap ⟳ to try again.";
            }
        }
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, AvtrWidget.class));
        for (int id : ids) m.updateAppWidget(id, views(c, d, err, stale, m.getAppWidgetOptions(id)));
    }

    static JSONObject fetch(String url) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(15000);
        h.setReadTimeout(15000);
        try {
            int code = h.getResponseCode();
            InputStream in = code >= 400 ? h.getErrorStream() : h.getInputStream();
            if (in == null) throw new Exception("HTTP " + code);
            StringBuilder sb = new StringBuilder();
            try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
                String line;
                while ((line = r.readLine()) != null) sb.append(line);
            }
            return new JSONObject(sb.toString());
        } finally {
            h.disconnect();
        }
    }

    static int color(String st) {
        switch (st) {
            case "over": return OVER;
            case "soon": return SOON;
            case "ok": return OK;
            default: return NONE;
        }
    }

    static String left(JSONObject i) {
        if (i.isNull("days")) return "ok".equals(i.optString("st")) ? "no expiry" : "not set";
        int d = i.optInt("days");
        if (d < 0) return (-d) + "d over";
        if (d == 0) return "due today";
        return d + "d left";
    }

    static String dmy(String s) {
        if (s == null || s.length() < 10) return "";
        return s.substring(8, 10) + "/" + s.substring(5, 7) + "/" + s.substring(2, 4);
    }

    static CharSequence hours(JSONObject x, String label) {
        double h = x == null ? 0 : x.optDouble("h", 0);
        int n = x == null ? 0 : x.optInt("n", 0);
        SpannableStringBuilder b = new SpannableStringBuilder();
        String num = String.format(java.util.Locale.US, "%.1f", h);
        b.append(num);
        b.setSpan(new StyleSpan(Typeface.BOLD), 0, num.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        b.setSpan(new RelativeSizeSpan(1.5f), 0, num.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        int s = b.length();
        b.append("\n").append(label).append(" · ✈").append(String.valueOf(n));
        b.setSpan(new RelativeSizeSpan(0.8f), s, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        b.setSpan(new ForegroundColorSpan(MUT), s, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return b;
    }

    static RemoteViews views(Context c, JSONObject d, String err, boolean stale, Bundle o) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        // tap: open the Currency page, or this app to link the logbook first
        boolean linked = !prefs(c).getString("key", "").isEmpty();
        Intent open = linked ? new Intent(Intent.ACTION_VIEW, Uri.parse(APP + "#checks")) : new Intent(c, MainActivity.class);
        v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(c, 0, open, flags));
        Intent rf = new Intent(c, AvtrWidget.class).setAction(REFRESH);
        v.setOnClickPendingIntent(R.id.refresh, PendingIntent.getBroadcast(c, 1, rf, flags));

        for (int k = 0; k < ROW.length; k++) v.setViewVisibility(ROW[k], View.GONE);
        if (d == null) {
            v.setTextViewText(R.id.name, "AVTR LOGBOOK");
            v.setTextViewText(R.id.status, "");
            v.setViewVisibility(R.id.hours, View.GONE);
            v.setViewVisibility(R.id.msg, View.VISIBLE);
            v.setTextViewText(R.id.msg, err == null ? "" : err);
            return v;
        }
        v.setViewVisibility(R.id.msg, View.GONE);
        String name = d.optString("name", "");
        v.setTextViewText(R.id.name, name.isEmpty() ? "AVTR LOGBOOK" : name);

        JSONObject cnt = d.optJSONObject("count");
        int over = cnt == null ? 0 : cnt.optInt("over"), soon = cnt == null ? 0 : cnt.optInt("soon"), ok = cnt == null ? 0 : cnt.optInt("ok");
        String st = over > 0 ? over + " overdue" : soon > 0 ? soon + " due soon" : ok > 0 ? "All current" : "Not set up";
        v.setTextViewText(R.id.status, "● " + st + (stale ? " · offline" : ""));
        v.setTextColor(R.id.status, over > 0 ? OVER : soon > 0 ? SOON : ok > 0 ? OK : NONE);

        int h = o == null ? 180 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 180);
        boolean showHours = h >= 110;
        v.setViewVisibility(R.id.hours, showHours ? View.VISIBLE : View.GONE);
        JSONObject hr = d.optJSONObject("hours");
        if (showHours && hr != null) {
            v.setTextViewText(R.id.h28, hours(hr.optJSONObject("d28"), "28 DAYS"));
            v.setTextViewText(R.id.h90, hours(hr.optJSONObject("d90"), "90 DAYS"));
            v.setTextViewText(R.id.h12, hours(hr.optJSONObject("m12"), "12 MONTHS"));
        }

        // items with a date first (soonest first, as the server sorts them), then the ones not entered
        List<JSONObject> items = new ArrayList<>(), unset = new ArrayList<>();
        JSONArray a = d.optJSONArray("items");
        if (a != null) for (int k = 0; k < a.length(); k++) {
            JSONObject i = a.optJSONObject(k);
            if (i == null) continue;
            if ("none".equals(i.optString("st"))) unset.add(i); else items.add(i);
        }
        items.addAll(unset);
        int rows = Math.max(0, Math.min(ROW.length, (h - (showHours ? 96 : 44)) / 22));
        if (rows == 0 && h >= 60) rows = 1;
        for (int k = 0; k < rows && k < items.size(); k++) {
            JSONObject i = items.get(k);
            String s = i.optString("st");
            v.setViewVisibility(ROW[k], View.VISIBLE);
            v.setTextColor(DOT[k], color(s));
            v.setTextViewText(NAME[k], i.optString("name"));
            v.setTextViewText(LEFT[k], left(i));
            v.setTextColor(LEFT[k], "over".equals(s) ? OVER : "soon".equals(s) ? SOON : MUT);
            v.setTextViewText(DUE[k], dmy(i.optString("due")));
        }
        return v;
    }
}
