# AVTR Logbook

Web app logbook juruterbang (PWA) — boleh dipasang di phone melalui "Add to Home Screen".

- **Tambah penerbangan**: jumlah masa + masa malam + peranan → jam diagih ke kolum 1–6 secara automatik.
- **Buku log**: susun ikut bulan dengan B/F, ringkasan bulan dan C/F.
- **Statistik**: jam ikut bulan/tahun, no. pesawat, captain, stesen, callsign, approach.
- **Cetak PDF**: A4 landskap ikut format logbook (B/F & C/F setiap muka, kotak ringkasan bulan).
- **Import/eksport CSV**, backup JSON, mod demo (`?demo`).

## Teknikal
- Fail statik (HTML/CSS/JS tanpa build), dihoskan di GitHub Pages.
- Data & login: Supabase (`config.js`). Setiap table dilindungi Row Level Security — user hanya nampak data sendiri.
- `sw.js` cache app shell supaya boleh dibuka tanpa internet.

## Setup Supabase (sekali sahaja)
Authentication → URL Configuration → **Site URL** = alamat GitHub Pages app ini, dan tambah alamat yang sama dalam **Redirect URLs**.
