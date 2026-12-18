# AVTR Logbook

A pilot logbook web app (PWA) — install it on your phone with "Add to Home Screen".

- **My aircraft**: choose the aircraft type from a list (C130H, C130H-30, PC-7 MK II, King Air 350i by default), shown with a top-view silhouette drawn to the real aircraft's proportions. The registration prefix (M30-, M50-, M101-) is filled in and numbers are kept two-digit (M101-01). Home shows your current aircraft and the types you flew before, by year. Add your own types in Settings.
- **Add flight**: total time + night time + role → hours are split into columns 1–6 automatically.
- **Logbook**: grouped by month with B/F, monthly summary and C/F.
- **Stats**: hours by month/year, aircraft no., captain, station, callsign, approaches.
- **Scan logbook**: photos, a PDF or a CSV (any column layout) are read into rows you check and import. Paper pages and other CSV layouts are read by AI (Claude); a CSV in this app's own format is imported directly.
- **Periodic summary** (Section 6): Annual (red) or End of course (blue) totals per class and type of aircraft for a period, with the CERTIFIED CORRECT lines; print or save as PDF.
- **Print PDF**: A4 landscape in logbook format (B/F & C/F on every page, monthly summary rows).
- **CSV import/export**, JSON backup, demo mode (`?demo`).

## How it works
- Static files (HTML/CSS/JS, no build step) served by GitHub Pages.
- Data and sign-in: Supabase (`config.js`). Every table has row level security — each user sees only their own rows.
- `supabase/functions/scan-logbook`: Supabase Edge Function that sends page images to the Claude API and returns structured rows.
- `sw.js` caches the app shell so it opens offline.

## One-time setup
1. Supabase → Authentication → URL Configuration: **Site URL** = this app's GitHub Pages address; add the same address to **Redirect URLs**.
2. Supabase → Edge Functions → Secrets:
   - `ANTHROPIC_API_KEY` — an Anthropic API key (console.anthropic.com).
   - `SCAN_ALLOWED_EMAILS` (optional) — emails allowed to scan, comma-separated. If not set, only the first account created in the project can scan, so strangers cannot use your API credit.
