// Reads photos / PDF pages of a paper pilot or aircrew logbook with Claude vision and returns the rows as JSON.
// Secrets (Supabase dashboard -> Edge Functions -> Secrets):
//   ANTHROPIC_API_KEY     your Anthropic API key
// Scanning uses scan credits (accounts.scan_credits, bought as SCAN- codes): 1 credit per page photo,
// 1 credit per 40 CSV rows. Admin accounts scan free. Credits are given back when a scan fails.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk@1.16.0";
import { createClient } from "npm:@supabase/supabase-js@2.99.3";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Plain numbers (0 = blank cell): the API allows at most 16 nullable/union fields per schema.
const num = { type: "number", description: "Hours, one decimal. 0 if the cell is blank" };
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["year", "brought_forward", "rows", "month_summaries", "notes"],
  properties: {
    year: { type: "string", description: "Year written in the page header, e.g. 2024; empty string if none" },
    brought_forward: {
      type: "object",
      additionalProperties: false,
      required: ["present", "d1", "d2", "dd", "n1", "n2", "nd", "total", "cap", "sim", "act"],
      properties: { present: { type: "boolean" }, d1: num, d2: num, dd: num, n1: num, n2: num, nd: num, total: num, cap: num, sim: num, act: num },
    },
    rows: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["date", "ac_type", "tail", "captain", "copilot", "callsign", "route", "d1", "d2", "dd", "n1", "n2", "nd", "total", "cap", "sim", "act", "approaches", "confidence", "issues"],
        properties: {
          date: { type: "string", description: "YYYY-MM-DD, or empty string if unreadable" },
          ac_type: { type: "string" }, tail: { type: "string" }, captain: { type: "string" }, copilot: { type: "string" },
          callsign: { type: "string" }, route: { type: "string", description: "Stations joined with '-', e.g. SZB-BKI-SZB" },
          d1: num, d2: num, dd: num, n1: num, n2: num, nd: num, total: num, cap: num, sim: num, act: num,
          approaches: {
            type: "array",
            items: { type: "object", additionalProperties: false, required: ["type", "count"], properties: { type: { type: "string" }, count: { type: "integer" } } },
          },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          issues: { type: "string", description: "What was hard to read or guessed; empty if nothing" },
        },
      },
    },
    month_summaries: {
      type: "array",
      description: "Monthly summary boxes (e.g. 'Ringkasan untuk bulan') with the totals written in them",
      items: {
        type: "object", additionalProperties: false,
        required: ["month", "d1", "d2", "dd", "n1", "n2", "nd", "total", "sim", "act"],
        properties: { month: { type: "string", description: "YYYY-MM" }, d1: num, d2: num, dd: num, n1: num, n2: num, nd: num, total: num, sim: num, act: num },
      },
    },
    notes: { type: "string" },
  },
};

// Aircrew logbook (Section 3: navigator, flight engineer, loadmaster, air steward/ess)
const CREW_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["year", "brought_forward", "rows", "month_summaries", "notes"],
  properties: {
    year: { type: "string", description: "Year written in the page header, e.g. 2024; empty string if none" },
    brought_forward: { type: "object", additionalProperties: false, required: ["present", "day", "night", "total"], properties: { present: { type: "boolean" }, day: num, night: num, total: num } },
    rows: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["date", "ac_type", "tail", "pilot", "duty", "callsign", "route", "code", "day", "night", "total", "spare", "confidence", "issues"],
        properties: {
          date: { type: "string", description: "YYYY-MM-DD, or empty string if unreadable" },
          ac_type: { type: "string" }, tail: { type: "string" }, pilot: { type: "string" }, duty: { type: "string", description: "Aircrew duty, e.g. NAV, FE, LM, AS" },
          callsign: { type: "string" }, route: { type: "string", description: "Stations joined with '-', e.g. SZB-KUA-SZB" }, code: { type: "string", description: "Short sortie code written at the right of Flight details, e.g. MCT, ACT, CS; empty if none" },
          day: num, night: num, total: num, spare: { type: "string", description: "Whatever is written in column (4), as written; empty if blank" },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          issues: { type: "string", description: "What was hard to read or guessed; empty if nothing" },
        },
      },
    },
    month_summaries: {
      type: "array",
      description: "Monthly summary boxes (e.g. 'Ringkasan untuk bulan') with the totals written in them",
      items: { type: "object", additionalProperties: false, required: ["month", "day", "night", "total"], properties: { month: { type: "string", description: "YYYY-MM" }, day: num, night: num, total: num } },
    },
    notes: { type: "string" },
  },
};
const CREW_PROMPT = `These images are pages of a handwritten military AIRCREW logbook, Section 3 (navigator, flight engineer, loadmaster or air steward/ess), as a two-page spread or one page per image, a left page followed by its right page.

Columns, left page: Year / Month | Date | Aircraft Type & Mk. | No. (tail) | Pilot (the captain's name) | Aircrew Duty (e.g. NAV, FE, LM, AS).
Right page: Flight Details, usually written as a callsign at the left (e.g. "MEGA 06", "RMF 198", "TEGUH SAKTI 2"), the route in the middle (e.g. "SZB - KUA (LOC) - SZB") and a short sortie code at the right (e.g. MCT, ACT, CS) | Day (1) | Night (2) | Total (3) | (4) spare column.

Return one row per flight, in page order. Rules:
- Match each right-page line to the left-page line at the same height. Rows keep the same vertical order on both pages.
- Skip lines that are not flights: "Totals brought forward", "Totals carried forward", monthly or quarterly summary boxes ("Ringkasan untuk bulan", "Ringkasan untuk suku tahun", "Pegawai Laksana", signatures, stamps), "Intentionally left blank".
- Put "Totals brought forward" in brought_forward (present=false if not on these pages), and each monthly summary box's day / night / total in month_summaries (not the quarterly ones).
- Route: stations joined with '-' with no spaces, keeping notes in brackets, e.g. "SZB-KUA (LOC)-SZB".
- Date: combine the row's month and day with the page's Year header into YYYY-MM-DD. Ditto marks repeat the value above.
- Names, callsigns and codes in UPPER CASE as written (e.g. "MEJ ZULHILMI TUDM").
- Hours are decimals with one place. Blank cells and dashes are 0. If total (3) is blank, use day + night.
- Never invent a value. If a cell is unreadable, use 0 or "" and say so in issues, and lower confidence.`;
const CREW_CSV_PROMPT = `The CSV below is an aircrew member's flight log (navigator, flight engineer, loadmaster or air steward/ess) exported from a spreadsheet or another app. Columns may have any names or order, in English or Malay.
Map every flight row into the schema: date, aircraft type, aircraft no./tail, pilot (captain), aircrew duty, callsign, route (or from/to joined with '-'), sortie code, day hours, night hours, total, and anything for a spare/extra column in spare.
Rules: hours as decimals (1:30 -> 1.5); if only total and night are given, day = total - night; dates as YYYY-MM-DD (day usually first); skip total, summary and blank rows; put a "brought forward" row in brought_forward; names and codes in UPPER CASE; never invent a value, use 0 or "" and explain in issues.`;

const PROMPT = `These images are pages of a handwritten military pilot logbook (two-page spread; each image may show the whole spread or one page, in order: a left page is followed by its right page).

Columns, left page: Month | Date | Aircraft Type and Mark | No. (tail) | Captain or 1st Pilot | Co-pilot / 2nd Pilot / Pupil or Crew | Duty.
Right page: Day flying 1st Pilot (1), 2nd Pilot (2), Dual (3) | Night flying 1st Pilot (4), 2nd Pilot (5), Dual (6) | Flight time Total cols 1-6 (7), Captain (8) | Instrument flying Sim (9), Act (10) | I/F approaches Type (11), No (12) | Spare (13)(14).

Return one row per flight, in page order. Rules:
- Match each right-page line to the left-page line at the same height. Rows keep the same vertical order on both pages.
- Skip lines that are not flights: "Totals brought forward", "Totals carried forward", monthly summary boxes (e.g. "Ringkasan untuk bulan", "Pegawai Laksana", "Pegawai Memerintah", signatures, stamps), "Intentionally left blank".
- Put the "Totals brought forward" figures in brought_forward (present=false if not on these pages), and each monthly summary box's totals in month_summaries.
- Duty is usually "CALLSIGN (ROUTE)", e.g. "RMF 182A (SZB-BKI-LBU-SZB)": callsign = "RMF 182A", route = "SZB-BKI-LBU-SZB". Keep anything else in callsign.
- Date: combine the row's month and day with the page's Year header into YYYY-MM-DD. Ditto marks repeat the value above.
- Names, callsigns and codes in UPPER CASE as written (e.g. "MEJ SHAHRIL", "SELF"). Several names separated by " / ".
- Hours are decimals with one place (e.g. 9.1). Blank cells are 0. If total (7) is blank, use 0.
- Approaches: each type with its count, e.g. ILS 01 -> {type:"ILS",count:1}; several lines in one cell are several entries.
- Never invent a value. If a cell is unreadable, use 0 or "" and say so in issues, and lower confidence.`;

const CSV_PROMPT = `The CSV below is a pilot's flight log exported from a spreadsheet or another logbook app. Its columns may have any names or order, and may be in English or Malay.
Map every flight row into the schema. Column meanings to look for: date, aircraft type, aircraft no./tail/registration, captain or 1st pilot, co-pilot, duty/callsign, route (or from/to: join stations with '-'), day and night hours as 1st pilot (1)(4), 2nd pilot/co-pilot (2)(5), dual (3)(6), total (7), captain (8), simulated (9) and actual (10) instrument time, approaches.
Rules:
- If only a total and a night time are given, put night hours in the night column for the pilot's role and the rest in the matching day column. If the role is unknown, use 2nd pilot (2)/(5) and say so in issues.
- Hours as decimals; convert H:MM to decimals (1:30 -> 1.5).
- Dates as YYYY-MM-DD (day usually comes first: 05/08/2024 is 5 August 2024).
- Skip total, summary and blank rows. Put a "brought forward" row in brought_forward if there is one.
- Blank hours are 0. Names and codes in UPPER CASE. Never invent a value; use 0 or "" and explain in issues.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json({ error: "Scanning is not set up: add the ANTHROPIC_API_KEY secret in Supabase." }, 503);

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return json({ error: "Please sign in again." }, 401);
  let body: { images?: { media_type: string; data: string }[]; csv?: string; year_hint?: string; layout?: string };
  try { body = await req.json(); } catch { return json({ error: "Bad request body" }, 400); }
  const images = (body.images ?? []).filter((i) => ["image/jpeg", "image/png", "image/webp"].includes(i.media_type) && i.data);
  const csv = typeof body.csv === "string" ? body.csv : "";
  if (csv.length > 300_000) return json({ error: "CSV file is too big (max 300 KB). Split it into smaller files." }, 400);
  if (!csv && (!images.length || images.length > 4)) return json({ error: "Send 1 to 4 page images per scan." }, 400);
  const yearLine = body.year_hint ? `\nIf no year is given, use ${String(body.year_hint).slice(0, 4)}.` : "";
  // charge first, give back on failure
  const pages = csv ? Math.max(1, Math.ceil((csv.split(/\r?\n/).filter((l) => l.trim()).length - 1) / 40)) : images.length;
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: charge, error: cErr } = await admin.rpc("use_scan_credits", { p_user: user.id, p_pages: pages });
  if (cErr) return json({ error: "Could not check your scan credits: " + cErr.message }, 500);
  if (!charge?.ok) return json({ error: `Not enough scan credits: this scan needs ${pages}, you have ${charge?.balance ?? 0}. Buy credits under Licence & credits.`, code: "credits", need: pages, balance: charge?.balance ?? 0 }, 402);
  const fail = async (body: unknown, status: number) => { await admin.rpc("refund_scan_credits", { p_user: user.id, p_pages: pages }); return json(body, status); };
  const crew = body.layout === "crew";
  const content = csv
    ? [{ type: "text" as const, text: (crew ? CREW_CSV_PROMPT : CSV_PROMPT) + yearLine + "\n\n<csv>\n" + csv + "\n</csv>" }]
    : [
      ...images.map((i) => ({ type: "image" as const, source: { type: "base64" as const, media_type: i.media_type as "image/jpeg", data: i.data } })),
      { type: "text" as const, text: (crew ? CREW_PROMPT : PROMPT) + yearLine },
    ];

  const client = new Anthropic({ apiKey });
  try {
    const stream = client.beta.messages.stream({
      model: "claude-opus-5-5",
      max_tokens: 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: crew ? CREW_SCHEMA : SCHEMA } },
      messages: [{ role: "user", content }],
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") return await fail({ error: "The page could not be read (request declined). Try a clearer photo." }, 422);
    if (msg.stop_reason === "max_tokens") return await fail({ error: "Too many rows in one scan. Send fewer pages at a time." }, 422);
    const text = msg.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("");
    let result = JSON.parse(text);
    if (crew) { // same shape as a pilot result for the app: day in d1, night in n1
      const z = { d2: 0, dd: 0, n2: 0, nd: 0, cap: 0, sim: 0, act: 0 };
      const bf = result.brought_forward ?? {};
      result = {
        ...result,
        brought_forward: { present: !!bf.present, d1: bf.day ?? 0, n1: bf.night ?? 0, total: bf.total ?? 0, ...z },
        rows: (result.rows ?? []).map((r: Record<string, unknown>) => ({ date: r.date, ac_type: r.ac_type, tail: r.tail, captain: r.pilot, copilot: "", duty: r.duty, callsign: r.callsign, route: r.route, sortie: r.code, spare: r.spare,
          d1: r.day, n1: r.night, total: r.total, ...z, approaches: [], confidence: r.confidence, issues: r.issues })),
        month_summaries: (result.month_summaries ?? []).map((m: Record<string, unknown>) => ({ month: m.month, d1: m.day, n1: m.night, total: m.total, ...z })),
      };
    }
    // 0 means blank: send null so the app shows empty cells and skips the total check for a blank total
    const HOURS = ["d1", "d2", "dd", "n1", "n2", "nd", "total", "cap", "sim", "act"];
    const blank = (o: Record<string, unknown>) => { for (const k of HOURS) if (o[k] === 0) o[k] = null; };
    (result.rows ?? []).forEach(blank);
    (result.month_summaries ?? []).forEach(blank);
    await admin.from("scan_cost").insert({ user_id: user.id, pages, tokens_in: msg.usage.input_tokens, tokens_out: msg.usage.output_tokens, model: msg.model });
    return json({ result, charged: charge.admin ? 0 : pages, balance: charge.balance, usage: { input: msg.usage.input_tokens, output: msg.usage.output_tokens } });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return await fail({ error: "The Anthropic API key is not valid." }, 502);
    if (e instanceof Anthropic.RateLimitError) return await fail({ error: "Too many scans right now. Wait a minute and try again." }, 429);
    if (e instanceof Anthropic.BadRequestError) return await fail({ error: "The AI service rejected the request: " + e.message }, 400);
    if (e instanceof Anthropic.APIError) return await fail({ error: `AI service error (${e.status}). Try again.` }, 502);
    if (e instanceof SyntaxError) return await fail({ error: "Could not understand the result. Try again." }, 502);
    return await fail({ error: "Scan failed: " + String((e as Error)?.message ?? e) }, 500);
  }
});
