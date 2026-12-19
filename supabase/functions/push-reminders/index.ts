// Phone notifications for checks & currency (Web Push).
//   {action:"key"}   -> the public push key (made on first use and kept in push_config, which only the server can read)
//   {action:"test"}  -> sends a test notification to the signed-in user's phones
//   {action:"run"}   -> daily job (pg_cron, 09:00 Malaysia time): sends due reminders to every user.
//                       Needs the x-cron-token header that matches push_config.cron_token.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

async function keys() {
  const { data, error } = await admin.from("push_config").select("*").eq("id", 1).single();
  if (error) throw error;
  if (data.vapid_public && data.vapid_private) return data;
  const k = webpush.generateVAPIDKeys();
  const { data: d2, error: e2 } = await admin.from("push_config").update({ vapid_public: k.publicKey, vapid_private: k.privateKey }).eq("id", 1).select().single();
  if (e2) throw e2;
  return d2;
}

// ---- dates (Malaysia time) ----
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const todayMY = () => ymd(new Date(Date.now() + 8 * 3600e3));
const P = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
function addMonths(s: string, n: number) { const d = P(s), day = d.getUTCDate(); d.setUTCMonth(d.getUTCMonth() + n); if (d.getUTCDate() !== day) d.setUTCDate(0); return d; }
function dueOf(c: any) {
  if (c.due) return c.due;
  if (!c.done || !c.months) return "";
  const t = addMonths(c.done, +c.months); t.setUTCDate(t.getUTCDate() - 1); return ymd(t);
}
function remindOf(c: any, due: string) {
  const n = +(c.rn ?? 1) || 0, u = c.ru || "m";
  if (u === "m") return ymd(addMonths(due, -n));
  const d = P(due); d.setUTCDate(d.getUTCDate() - n * (u === "w" ? 7 : 1)); return ymd(d);
}
const dmy = (s: string) => `${s.slice(8)}/${s.slice(5, 7)}/${s.slice(2, 4)}`;
const daysBetween = (a: string, b: string) => Math.round((P(b).getTime() - P(a).getTime()) / 864e5);

// what to send today for one check, or null. Each kind goes once per due date.
function reminderFor(c: any, today: string) {
  const due = dueOf(c); if (!due || !c.name) return null;
  const left = daysBetween(today, due), rem = remindOf(c, due);
  if (left < 0) return { k: `${c.name}|${due}|over`, title: `${c.name} is overdue`, body: `It was due ${dmy(due)} (${-left} day${left === -1 ? "" : "s"} ago).` };
  if (left === 0) return { k: `${c.name}|${due}|due`, title: `${c.name} is due today`, body: `Due ${dmy(due)}.` };
  if (today >= rem) return { k: `${c.name}|${due}|rem`, title: `${c.name} due in ${left} day${left === 1 ? "" : "s"}`, body: `Due ${dmy(due)}. Book it in.` };
  return null;
}

async function sendTo(userId: string, msgs: { title: string; body: string }[], cfg: any) {
  const { data: subs } = await admin.from("push_subs").select("endpoint, sub").eq("user_id", userId);
  let ok = 0;
  for (const s of subs || []) {
    for (const m of msgs) {
      try {
        await webpush.sendNotification(s.sub, JSON.stringify({ ...m, url: "#checks", tag: m.title }), { TTL: 86400, vapidDetails: { subject: "https://avtrcrew.github.io/avtr-logbook/", publicKey: cfg.vapid_public, privateKey: cfg.vapid_private } });
        ok++;
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) { await admin.from("push_subs").delete().eq("endpoint", s.endpoint); break; }
        console.error("push failed", e?.statusCode, e?.body);
      }
    }
  }
  return { phones: (subs || []).length, sent: ok };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    const action = body.action || "key";
    const cfg = await keys();
    if (action === "key") return json({ publicKey: cfg.vapid_public });

    if (action === "test") {
      const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      const { data: u } = await admin.auth.getUser(jwt);
      if (!u?.user) return json({ error: "Sign in first." }, 401);
      const r = await sendTo(u.user.id, [{ title: "AVTR Logbook", body: "Notifications are on. You will be reminded before each check is due." }], cfg);
      return json(r);
    }

    if (action === "run") {
      if (!cfg.cron_token || req.headers.get("x-cron-token") !== cfg.cron_token) return json({ error: "Not allowed." }, 403);
      const today = todayMY();
      const { data: rows } = await admin.from("settings").select("user_id, checks, quals");
      const { data: subUsers } = await admin.from("push_subs").select("user_id");
      const withPhones = new Set((subUsers || []).map((x: any) => x.user_id));
      let total = 0;
      for (const r of rows || []) {
        if (!withPhones.has(r.user_id)) continue;
        const list = Array.isArray(r.checks) ? [...r.checks] : [];
        // flying currency: fly at least every 28 days (CAT B) or 21 days (CAT C / D); reminder 7 days before
        const lim = ({ B: 28, C: 21, D: 21 } as Record<string, number>)[r.quals?.ops] || 0;
        if (lim) {
          const { data: lf } = await admin.from("flights").select("date").eq("user_id", r.user_id).order("date", { ascending: false }).limit(1);
          if (lf?.[0]?.date) { const t = P(lf[0].date); t.setUTCDate(t.getUTCDate() + lim); list.push({ name: "FLYING CURRENCY", due: ymd(t), rn: 7, ru: "d" }); }
        }
        const due = list.map((c: any) => reminderFor(c, today)).filter(Boolean) as any[];
        if (!due.length) continue;
        const { data: sent } = await admin.from("push_log").select("k").eq("user_id", r.user_id).in("k", due.map((d) => d.k));
        const done = new Set((sent || []).map((x: any) => x.k));
        const fresh = due.filter((d) => !done.has(d.k));
        if (!fresh.length) continue;
        const res = await sendTo(r.user_id, fresh, cfg);
        if (res.sent) { await admin.from("push_log").insert(fresh.map((d) => ({ user_id: r.user_id, k: d.k }))); total += fresh.length; }
      }
      return json({ today, reminders: total });
    }
    return json({ error: "Unknown action." }, 400);
  } catch (e: any) {
    console.error(e);
    return json({ error: String(e?.message || e) }, 500);
  }
});
