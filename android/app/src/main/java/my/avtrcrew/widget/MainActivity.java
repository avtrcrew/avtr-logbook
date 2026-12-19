package my.avtrcrew.widget;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

/** Links the widget to the logbook (key from the app's Phone widget page) and shows how to add it. */
public class MainActivity extends Activity {
    private static final String KEY_RE = "[0-9a-f]{48}";

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        handle(getIntent());
        draw();
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        handle(i);
        draw();
    }

    // avtrlogbook://widget?t=KEY  (only the key is read: the server and app addresses are fixed)
    private void handle(Intent i) {
        Uri u = i == null ? null : i.getData();
        if (u == null || !"avtrlogbook".equals(u.getScheme())) return;
        String t = u.getQueryParameter("t");
        if (t != null && t.matches(KEY_RE)) save(t);
    }

    private void save(String key) {
        AvtrWidget.prefs(this).edit().putString("key", key).remove("last").apply();
        Toast.makeText(this, "Linked ✓ Updating your widget…", Toast.LENGTH_SHORT).show();
        refresh();
    }

    private void refresh() {
        new Thread(() -> AvtrWidget.update(getApplicationContext())).start();
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private TextView text(LinearLayout parent, String s, int sp, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setPadding(0, dp(6), 0, dp(6));
        parent.addView(t);
        return t;
    }

    private Button button(LinearLayout parent, String s, Runnable onClick) {
        Button b = new Button(this);
        b.setText(s);
        b.setAllCaps(false);
        b.setOnClickListener(v -> onClick.run());
        parent.addView(b, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return b;
    }

    private void draw() {
        boolean linked = !AvtrWidget.prefs(this).getString("key", "").isEmpty();
        ScrollView sv = new ScrollView(this);
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding(dp(24), dp(32), dp(24), dp(24));
        sv.addView(l);

        text(l, "AVTR Logbook widget", 24, true);
        text(l, linked ? "✓ Linked to your logbook." : "Not linked yet.", 16, true)
                .setTextColor(linked ? 0xFF22A35A : 0xFFD32F2F);
        text(l, linked
                ? "Add the widget: touch and hold an empty spot on your Home Screen → Widgets → AVTR Logbook. Drag it to your Home Screen and resize it to see more items."
                : "1. Open AVTR Logbook in Chrome and sign in.\n2. Menu → Phone widget → Android → Link this phone.\n3. Then add the widget: touch and hold the Home Screen → Widgets → AVTR Logbook.", 15, false);

        button(l, "Open AVTR Logbook", () -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(AvtrWidget.APP + "#widget"))));
        if (linked) button(l, "Refresh widget now", () -> { refresh(); Toast.makeText(this, "Updating…", Toast.LENGTH_SHORT).show(); });

        text(l, "Link did not open this app? Copy the Android key on the Phone widget page and paste it here:", 14, false);
        EditText in = new EditText(this);
        in.setHint("Widget key");
        in.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        l.addView(in);
        button(l, "Save key", () -> {
            String t = in.getText().toString().trim().toLowerCase();
            if (!t.matches(KEY_RE)) { Toast.makeText(this, "That is not a widget key", Toast.LENGTH_SHORT).show(); return; }
            save(t);
            draw();
        });
        if (linked) button(l, "Unlink this phone", () -> {
            AvtrWidget.prefs(this).edit().clear().apply();
            refresh();
            draw();
        });
        text(l, "The widget shows only your currency summary and flying hours. It refreshes about every 30 minutes; tap ⟳ on the widget to refresh now.", 13, false)
                .setAlpha(0.7f);
        setContentView(sv);
    }
}
