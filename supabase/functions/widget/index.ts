// Data for the phone widget (Scriptable on iPhone): GET /functions/v1/widget?t=<widget key>
// The key comes from the app (Widget page) and only opens this summary: currency items and flying hours.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

// ---- dates (Malaysia time), same rules as the app ----
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const P = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
function addMonths(s: string, n: number) { const d = P(s), day = d.getUTCDate(); d.setUTCMonth(d.getUTCMonth() + n); if (d.getUTCDate() !== day) d.setUTCDate(0); return d; }
function addDays(s: string, n: number) { const d = P(s); d.setUTCDate(d.getUTCDate() + n); return ymd(d); }
function dueOf(c: any) { if (c.due) return c.due; if (!c.done || !c.months) return ""; const t = addMonths(c.done, +c.months); t.setUTCDate(t.getUTCDate() - 1); return ymd(t); }
function remindOf(c: any, due: string) { const n = +(c.rn ?? 1) || 0, u = c.ru || "m"; if (u === "m") return ymd(addMonths(due, -n)); return addDays(due, -n * (u === "w" ? 7 : 1)); }
const daysBetween = (a: string, b: string) => Math.round((P(b).getTime() - P(a).getTime()) / 864e5);
const COLS = ["d1", "d2", "dd", "n1", "n2", "nd"];
const r1 = (x: number) => Math.round(x * 10) / 10;
const INST_T: Record<string, string> = { pilot: "QTFI", navigator: "QNI", fe: "QFEI", lm: "QCI", steward: "QCI" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const t = new URL(req.url).searchParams.get("t") || "";
  if (!/^[0-9a-f]{48}$/.test(t)) return json({ error: "bad key" }, 400);
  const { data: w } = await admin.from("widget_tokens").select("user_id").eq("token", t).maybeSingle();
  if (!w) return json({ error: "This widget key was reset. Copy the new script from the app (Menu → Widget)." }, 401);
  const today = ymd(new Date(Date.now() + 8 * 3600e3)), yearAgo = ymd(addMonths(today, -12));
  const [{ data: s }, { data: fl }, { data: lastF }] = await Promise.all([
    admin.from("settings").select("rank,short_name,full_name,crew_role,quals,checks").eq("user_id", w.user_id).maybeSingle(),
    admin.from("flights").select("date," + COLS.join(",")).eq("user_id", w.user_id).gte("date", yearAgo),
    admin.from("flights").select("date").eq("user_id", w.user_id).order("date", { ascending: false }).limit(1),
  ]);
  const q = s?.quals || {}, role = s?.crew_role || "pilot";
  const items = (Array.isArray(s?.checks) ? s.checks : []).filter((c: any) => c?.name).map((c: any) => {
    const due = dueOf(c);
    if (!due) return { name: c.name, grp: c.grp || "gen", due: "", days: null, pct: c.done && !+c.months ? 1 : 0, st: c.done && !+c.months ? "ok" : "none" };
    const days = daysBetween(today, due), span = c.done && !c.due ? daysBetween(c.done, due) : (+c.months || 12) * 30.44;
    const pct = Math.max(0, Math.min(1, days / Math.max(1, span)));
    return { name: c.name, grp: c.grp || "gen", due, days, pct: Math.round(pct * 100) / 100, st: days < 0 ? "over" : days === 0 || today >= remindOf(c, due) ? "soon" : "ok" };
  });
  // flying currency: fly at least every 28 days (CAT B) or 21 days (CAT C / D); none for CONV / NIL
  const lim = ({ B: 28, C: 21, D: 21 } as Record<string, number>)[q.ops] || 0;
  if (lim) {
    const last = lastF?.[0]?.date || "";
    if (!last) items.push({ name: "FLYING CURRENCY", grp: "fly", due: "", days: null, pct: 0, st: "none" });
    else {
      const due = addDays(last, lim), days = daysBetween(today, due);
      items.push({ name: "FLYING CURRENCY", grp: "fly", due, days, pct: Math.round(Math.max(0, Math.min(1, days / lim)) * 100) / 100, st: days < 0 ? "over" : days <= 7 ? "soon" : "ok" });
    }
  }
  items.sort((a: any, b: any) => (a.days ?? 1e9) - (b.days ?? 1e9));
  const hrs = (from: string) => { const l = (fl || []).filter((f: any) => f.date >= from); return { h: r1(l.reduce((a: number, f: any) => a + COLS.reduce((x, k) => x + (+f[k] || 0), 0), 0)), n: l.length }; };
  const name = s?.short_name || (s?.full_name || "").split(/\s+/)[0] || "";
  return json({
    name: [s?.rank, name].filter(Boolean).join(" "),
    cat: q.ops ? "CAT " + q.ops + (q.inst ? ` · ${q.inst}-${INST_T[role] || ""}` : "") : "",
    today,
    count: { over: items.filter((i: any) => i.st === "over").length, soon: items.filter((i: any) => i.st === "soon").length, ok: items.filter((i: any) => i.st === "ok").length, all: items.length },
    items,
    hours: { d28: hrs(addDays(today, -28)), d90: hrs(addDays(today, -90)), m12: hrs(yearAgo) },
  });
});
