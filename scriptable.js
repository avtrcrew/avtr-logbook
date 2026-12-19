// AVTR Logbook widget for Scriptable (iPhone / iPad).
// Keep this script to yourself: the key below opens your currency summary.
// Sizes: small, medium, large on the Home Screen; circular, rectangular and inline on the Lock Screen.
const KEY = "__KEY__";
const API = "__API__/functions/v1/widget?t=" + KEY;
const APP = "__APP__#checks";

const COL = { over: new Color("#ff4d4f"), soon: new Color("#ffb020"), ok: new Color("#22c55e"), none: new Color("#8a8f98") };
const BG = new Color("#0f1a33"), FG = Color.white(), MUT = new Color("#ffffff", 0.6), TRACK = new Color("#ffffff", 0.14);
const cacheFile = FileManager.local().joinPath(FileManager.local().documentsDirectory(), "avtr-widget.json");

async function load() {
  try {
    const r = new Request(API); r.timeoutInterval = 15;
    const d = await r.loadJSON();
    if (!d.error) FileManager.local().writeString(cacheFile, JSON.stringify(d));
    return d;
  } catch (e) { // offline: show the last data we had
    if (FileManager.local().fileExists(cacheFile)) { const d = JSON.parse(FileManager.local().readString(cacheFile)); d.stale = true; return d; }
    return { error: "No connection" };
  }
}

const d = await load();
const fam = config.widgetFamily || "large";
const w = new ListWidget();
w.url = APP;
w.refreshAfterDate = new Date(Date.now() + 2 * 3600e3);

const txt = (st, s, size, color = FG, weight = "regular") => {
  const t = st.addText(String(s));
  t.font = weight === "bold" ? Font.boldSystemFont(size) : weight === "semi" ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color; t.lineLimit = 1; t.minimumScaleFactor = 0.7; return t;
};
const dot = (st, c, size = 8) => { const i = st.addImage(SFSymbol.named("circle.fill").image); i.imageSize = new Size(size, size); i.tintColor = COL[c] || COL.none; };
const left = i => i.days == null ? (i.st === "ok" ? "no expiry" : "not set") : i.days < 0 ? `${-i.days}d over` : i.days === 0 ? "due today" : `${i.days}d left`;
const dmy = s => s ? `${s.slice(8)}/${s.slice(5, 7)}/${s.slice(2, 4)}` : "–";
const h1 = x => (Math.round(x * 10) / 10).toFixed(1);
function bar(pct, st, width) {
  const dc = new DrawContext(); dc.size = new Size(width, 4); dc.opaque = false; dc.respectScreenScale = true;
  const p1 = new Path(); p1.addRoundedRect(new Rect(0, 0, width, 4), 2, 2); dc.addPath(p1); dc.setFillColor(TRACK); dc.fillPath();
  const fw = Math.max(st === "over" ? 0 : 3, width * pct);
  if (fw > 0) { const p2 = new Path(); p2.addRoundedRect(new Rect(0, 0, fw, 4), 2, 2); dc.addPath(p2); dc.setFillColor(COL[st] || COL.none); dc.fillPath(); }
  return dc.getImage();
}
function status(st, size) {
  const c = d.count, row = st.addStack(); row.centerAlignContent();
  const k = c.over ? "over" : c.soon ? "soon" : c.ok ? "ok" : "none";
  dot(row, k, size - 2); row.addSpacer(4);
  txt(row, c.over ? `${c.over} overdue` : c.soon ? `${c.soon} due soon` : c.ok ? "All current" : "Not set up", size, COL[k], "semi");
}
function itemRow(st, i, width, size, showBar) {
  const r = st.addStack(); r.centerAlignContent();
  dot(r, i.st, size - 4); r.addSpacer(5);
  txt(r, i.name, size, FG, "semi"); r.addSpacer(4);
  txt(r, left(i), size - 1, i.st === "over" ? COL.over : i.st === "soon" ? COL.soon : MUT);
  r.addSpacer();
  if (width > 200) txt(r, dmy(i.due), size - 2, MUT);
  if (showBar) { st.addSpacer(3); const b = st.addImage(bar(i.pct || 0, i.st, width)); b.imageSize = new Size(width, 4); }
}
const listItems = () => d.items.filter(i => i.st !== "none").concat(d.items.filter(i => i.st === "none"));

if (d.error) {
  w.backgroundColor = BG; w.setPadding(12, 14, 12, 14);
  txt(w, "AVTR LOGBOOK", 11, MUT, "bold"); w.addSpacer(6); const t = txt(w, d.error, 12); t.lineLimit = 4;
} else if (fam === "accessoryCircular") {
  const n = listItems()[0]; w.addAccessoryWidgetBackground = true;
  const s = w.addStack(); s.layoutVertically(); s.centerAlignContent();
  const a = txt(s, d.count.over ? d.count.over : n && n.days != null ? n.days : "✓", 18, FG, "bold"); a.centerAlignText();
  const b = txt(s, d.count.over ? "OVER" : n && n.days != null ? "DAYS" : "OK", 8, FG, "semi"); b.centerAlignText();
} else if (fam === "accessoryRectangular") {
  txt(w, d.count.over ? `${d.count.over} OVERDUE` : "CURRENCY", 11, FG, "bold");
  listItems().slice(0, 2).forEach(i => txt(w, `${i.name} · ${left(i)}`, 11));
} else if (fam === "accessoryInline") {
  const n = listItems()[0]; txt(w, d.count.over ? `✈ ${d.count.over} overdue` : n ? `✈ ${n.name} ${left(n)}` : "✈ All current", 12);
} else {
  w.backgroundColor = BG;
  const head = w.addStack(); head.centerAlignContent();
  if (fam === "small") {
    w.setPadding(12, 12, 12, 12);
    txt(head, "CURRENCY", 10, MUT, "bold"); head.addSpacer(); txt(head, `${d.count.ok}/${d.count.all}`, 10, MUT, "semi");
    w.addSpacer(4); status(w, 13); w.addSpacer(6);
    listItems().slice(0, 4).forEach(i => { const r = w.addStack(); r.centerAlignContent(); dot(r, i.st, 6); r.addSpacer(4); txt(r, i.name, 10, FG, "semi"); r.addSpacer(); txt(r, i.days == null ? "–" : i.days < 0 ? `-${-i.days}d` : `${i.days}d`, 10, i.st === "over" ? COL.over : i.st === "soon" ? COL.soon : MUT); w.addSpacer(2); });
  } else {
    w.setPadding(14, 16, 14, 16);
    const nm = head.addStack(); nm.layoutVertically();
    txt(nm, d.name || "AVTR LOGBOOK", 13, FG, "bold"); if (d.cat && fam === "large") txt(nm, d.cat, 10, MUT);
    head.addSpacer(); status(head, 12);
    w.addSpacer(fam === "large" ? 10 : 6);
    const hrs = w.addStack();
    [["28 DAYS", d.hours.d28], ["90 DAYS", d.hours.d90], ["12 MONTHS", d.hours.m12]].forEach(([l, x], k) => {
      if (k) hrs.addSpacer();
      const c = hrs.addStack(); c.layoutVertically(); txt(c, h1(x.h), fam === "large" ? 20 : 16, FG, "bold"); txt(c, `${l} · ✈${x.n}`, 9, MUT);
    });
    w.addSpacer(fam === "large" ? 12 : 6);
    const width = fam === "large" ? 300 : 290, n = fam === "large" ? 8 : 3, big = fam === "large";
    listItems().slice(0, n).forEach((i, k) => { if (k) w.addSpacer(big ? 7 : 3); itemRow(w, i, width, big ? 12 : 11, big); });
  }
  w.addSpacer();
  if (d.stale) txt(w, "Offline · last update", 8, MUT);
}

if (config.runsInWidget) Script.setWidget(w);
else await w.presentLarge();
Script.complete();
