#!/usr/bin/env node
// 066c: Snapshot-Test fuer die Refactors von renderFoodLog, buildDailyCheckPayload, renderDailyCheckCard,
// renderPlanWeek. Rendert mit festen Fixtures (synthetisch, Auth/Firestore gestubbt, Writes geblockt+protokolliert)
// und schreibt alle Ausgaben (DOM-HTML, Payload-JSON, geblockte Writes) in eine JSON-Datei.
// Aufruf: node snap-066c.js <out.json>     -> Vorher (git stash/HEAD~) und Nachher vergleichen (cmp/diff).
// Optional: STORE_JSON=<datei> (read-only gezogene Echttage) ersetzt den synthetischen Store.
// Funktionen liegen im Modul-Scope: es wird eine Kopie der index.html mit `window.__T_EVAL = s => eval(s)` erzeugt.
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SRC = process.env.SRC_HTML || path.join(__dirname, '..', 'index.html');
const OUT = process.argv[2];
if (!OUT) { console.error('usage: node snap-066c.js <out.json>'); process.exit(2); }

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'snap066c-'));
let html = fs.readFileSync(SRC, 'utf8');
const modEnd = html.indexOf('</script>', html.indexOf('<script type="module">'));
html = html.slice(0, modEnd) + '\nwindow.__T_EVAL = s => eval(s);\n' + html.slice(modEnd);
const tmpHtml = path.join(tmpDir, 'index.html');
fs.writeFileSync(tmpHtml, html);
process.env.INDEX_HTML = tmpHtml;
const { installHarness, TEST_UID } = require('./stubs/harness.js');

const U = p => `users/${TEST_UID}/${p}`;
function synthStore() {
  return {
    [U('settings')]: [{ id: 'main', data: { height: 180, age: 35, gender: 'male', weight: 75, tdee: 2700 } }],
    [U('logEntries')]: [], [U('entries')]: [], foods: [], [U('trainingplans')]: [], [U('oura_daily')]: [],
  };
}

// Fixtures, im App-Scope per eval gesetzt (feste Werte, keine Zufallswerte)
const SETUP = `(() => {
  const T = '2026-12-09';
  foodDB = [
    { id: 'f1', name: 'Haferflocken', kcal: 370, protein: 13, carbs: 60, fat: 7 },
    { id: 'f2', name: 'Milch <b>3,5%</b>', kcal: 64, protein: 3.4, carbs: 4.8, fat: 3.6 },
    { id: 'f3', name: 'Banane', kcal: 89, protein: 1.1, carbs: 22.8, fat: 0.3 },
  ];
  recipes = [{ id: 'r1', name: 'Porridge', ingredients: [{ foodId: 'f1', amount: 60 }, { foodId: 'f2', amount: 200 }, { foodId: 'fX', amount: 10 }], portions: 1 }];
  const mk = (id, datum, meal, time, name, kcal, p, c, f, extra) => ({ id, datum, date: datum, meal, time, name, kcal, protein: p, carbs: c, fat: f, amount: 100, ...extra });
  foodLog = {
    '2026-12-09': [
      mk('e1', T, 'Morgens', '07:30', 'Porridge', 400, 20, 60, 10, { foodId: 'r1', unit: 'portions', amount: 1 }),
      mk('e2', T, 'Morgens', '07:10', 'Kaffee <i>x</i>', 20, 1, 1, 1, { serving: { name: 'Tasse "gross"', count: 2 }, amount: 300 }),
      mk('e3', T, 'Mittags', '12:30', 'Banane (120g)', 107, 1.3, 27, 0.4, { amount: 120 }),
      mk('e4', T, 'Abends', '19:00', 'Nudeln', 900, 30, 120, 30, { amount: 250, _fromRecipe: 'Pasta <x>' }),
      mk('e5', T, 'Nachts', '22:00', 'Eis', 300, 4, 30, 18, { amount: 80 }),
    ],
    '2026-12-08': [
      mk('d1', '2026-12-08', 'Morgens', '08:00', 'Haferflocken', 500, 20, 70, 14, { foodId: 'f1' }),
      mk('d2', '2026-12-08', 'Abends', '20:00', 'Pizza', 1500, 50, 150, 80, { amount: 400 }),
    ],
    '2026-12-07': [],
  };
  const tr = (id, datum, typ, extra) => ({ id, datum, typ, source: 'manual', ...extra });
  trainingEntries = [
    tr('t1', T, 'laufen', { distanz: '8.5', zeit: '00:45:00', sets: '8,50 km · 45:00', schritte: 9000, garminTime: '06:15', kalorien: 650, source: 'garmin', garminActivityId: 'g1', garminLive: true }),
    tr('t2', T, 'kraft', { zeit: '00:30:00', sets: '3x10', notiz: 'Oberkörper <b>', kalorien: 200, garminTime: '17:00' }),
    tr('t3', T, 'kraft', { zeit: '00:20:00', sets: '3x8', kalorien: 120, garminTime: '18:00' }),
    tr('t4', T, 'gehen', { distanz: '3', zeit: '00:35:00', kalorien: 150 }),
    tr('t5', '2026-12-08', 'rad', { distanz: '12', zeit: '00:40:00', kalorien: 300, schritte: 1000 }),
    tr('t9', '2026-12-07', 'schwimmen', { distanz: '0.8', zeit: '00:30:00', kalorien: 250, source: 'garmin', garminLive: true, garminActivityId: 'g9' }),
    tr('t12', '2026-12-08', 'wandern', { distanz: '5', zeit: '01:30:00', kalorien: 300, schritte: 7000 }),
    tr('t13', '2026-12-09', 'rad', { distanz: '10', zeit: '00:30:00', kalorien: 200, source: 'garmin', garminLive: true, garminActivityId: 'g13', variantLabel: 'E-Bike' }),
    tr('t14', '2026-12-11', 'pushups', { sets: '3x15', variantLabel: 'Weit', kalorien: 40, source: 'plan', distanz: '2', zeit: '00:10:00' }),
    tr('t15', '2026-12-10', 'tennis', { zeit: '01:00:00', kalorien: 400, source: 'garmin', garminLive: true, garminActivityId: 'g15' }),
    tr('t10', T, 'kraft', { zeit: '00:25:00', source: 'plan', planUnitId: 'u3b', kalorien: 130 }),
    tr('t11', '2026-12-08', 'kraft', { zeit: '00:25:00', source: 'plan', planUnitId: 'u2b', kalorien: 130 }),
    tr('t6', '2026-12-06', 'laufen', { distanz: '12.51', zeit: '01:10:00', kalorien: 900, source: 'garmin', garminLive: true, garminActivityId: 'g2', garminTime: '09:00' }),
    tr('t7', '2026-12-03', 'schwimmen', { distanz: '1', zeit: '00:40:00', kalorien: 300 }),
    tr('t8', '2026-12-09', 'tageslog', { schritte: 12000 }),
  ];
  const od = (d, o) => ({ date: d, ...o });
  ouraDaily = {};
  for (let i = 1; i <= 30; i++) {
    const dt = new Date(2026, 11, 9 - i); const ds = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
    ouraDaily[ds] = od(ds, { sleepDurationSec: 25000 + i * 100, sleepScore: 70 + (i % 9), readinessScore: 65 + (i % 11), hrvAvg: 45 + (i % 7), restingHr: 52 + (i % 4), tempDeviation: (i % 5) / 10 - 0.2, respiratoryRate: 14 + (i % 3) / 2 });
  }
  ouraDaily[T] = od(T, { sleepDurationSec: 22000, sleepScore: 66, readinessScore: 61, hrvAvg: 38, restingHr: 58, tempDeviation: 0.45, deepSleepSec: 4000, remSleepSec: 5000, lightSleepSec: 12000, awakeSec: 1500, sleepEfficiency: 88, sleepLatencySec: 600, bedtimeStart: '2026-12-08T23:12:00+01:00', respiratoryRate: 15.5 });
  ouraDaily['2026-12-08'].sleepScore = null; ouraDaily['2026-12-08'].sleepDurationSec = 3000;
  window.ouraDaily = ouraDaily;
  exerciseSettings = { kraft: { pausedUntil: '2026-12-20' }, pushups: { pausedUntil: '2026-12-01' } };
  subjectiveStatusHistory = [{ von: '2026-12-09', bis: null, status: 'angeschlagen', notiz: 'Husten <b>' }];
  const unit = (id, typ, extra) => ({ id, typ, typLabel: '', variant: '', ...extra });
  const wk = (mon, o) => ({ datum: mon, mo: [], di: [], mi: [], do: [], fr: [], sa: [], so: [], ...o });
  const week1 = wk('2026-12-07', {
    mo: [unit('u1', 'ruhetag', {})],
    di: [unit('u2', 'rad', { distanzKm: 20 }), unit('u2b', 'kraft', { notiz: 'Notiz <script>' })],
    mi: [unit('u3', 'laufen', { distanzKm: 8, variant: 'Easy' }), unit('u3b', 'kraft', {}), unit('u3c', 'zirkel', { runden: 3, dauerMin: 30, pauseSec: 45, uebungen: [{ typ: 'kraft', mode: 'reps', wdh: 12 }, { typ: 'pushups', mode: 'time', holdSec: 30, perSide: true }] })],
    do: [unit('u4', 'laufen', { distanzKm: 10 }), unit('u4b', 'zirkel', { runden: 2, dauerMin: 20, uebungen: [] })],
    fr: [unit('u5', 'schwimmen', { dauerMin: 40 })],
    sa: [unit('u6', 'laufen', { distanzKm: 12.5 })],
    so: [unit('u7', 'kraft', { dauerMin: 30 })],
  });
  trainingPlan = week1;
  planWeekPlans = { '2026-11-30': { plan: wk('2026-11-30', { mo: [unit('v1', 'laufen', { distanzKm: 5 })], do: [unit('v2', 'schwimmen', { distanzKm: 1 })] }), from: null }, '2026-12-14': { plan: wk('2026-12-14', {}), from: null } };
  for (const k in dailyCheckPastCache) delete dailyCheckPastCache[k];
  bumpDataVersion();
})()`;

// Szenarien; jede liefert String. Zustand wird je Szenario neu gesetzt.
const SCENARIOS = {
  foodlog: [
    ['2026-12-09', 'collapsed', 'expandedMeals = new Set(); expandedActivityGroups = new Set(); settings.recipeDisplay = "collapsed";'],
    ['2026-12-09', 'expanded-recipes', 'expandedMeals = new Set(["Morgens (0-11h)","Abends (14-21h)"]); expandedActivityGroups = new Set(["2026-12-09|kraft"]); settings.recipeDisplay = "expanded";'],
    ['2026-12-08', 'yesterday', 'expandedMeals = new Set(["Abends (14-21h)"]); expandedActivityGroups = new Set(); settings.recipeDisplay = "collapsed";'],
    ['2026-12-07', 'empty-day', 'expandedMeals = new Set(); settings.recipeDisplay = "collapsed";'],
    ['2026-12-10', 'future', 'expandedMeals = new Set(); settings.recipeDisplay = "collapsed";'],
    ['2026-12-05', 'old-no-data', 'expandedMeals = new Set(); settings.recipeDisplay = "collapsed";'],
  ],
  payload: ['2026-12-09', '2026-12-08', '2026-12-05'],
  card: [
    ['future', '2026-12-10', ''],
    ['today-nostate', '2026-12-09', 'dailyCheckState = null; dailyCheckGenerating = false; subjectiveStatusHistory = [];'],
    ['today-nostate-cur', '2026-12-09', 'dailyCheckState = null; dailyCheckGenerating = false;'],
    ['today-generating', '2026-12-09', 'dailyCheckState = null; dailyCheckGenerating = true;'],
    ['today-pending', '2026-12-09', 'dailyCheckState = { date: "2026-12-09", statusPending: true }; dailyCheckGenerating = false; ouraAutoSyncInProgress = false; dailyCheckExpanded = true;'],
    ['today-pending-sync', '2026-12-09', 'dailyCheckState = { date: "2026-12-09", statusPending: true }; ouraAutoSyncInProgress = true; dailyCheckExpanded = false;'],
    ['today-error', '2026-12-09', 'dailyCheckState = { date: "2026-12-09", error: true, lastError: { reason: "Timeout <x>" } }; ouraAutoSyncInProgress = false; dailyCheckExpanded = true;'],
    ['today-error-collapsed', '2026-12-09', 'dailyCheckState = { date: "2026-12-09", error: true, errorMessage: "m" }; dailyCheckExpanded = false;'],
    ['today-ok', '2026-12-09', 'dailyCheckState = { date: "2026-12-09", status: "gelb", headline: "Etwas müde <b>", actions: ["Locker laufen", "Viel trinken <i>"], reason: "HRV niedrig", confidence: "mittel", flags: { illness: true, alcohol: true }, createdAtMs: 1765260000000, planSuggestion: { x: 1 } }; dailyCheckExpanded = true;'],
    ['today-ok-incomplete', '2026-12-09', 'dailyCheckState = { date: "2026-12-09", status: "gruen", headline: "Gut", actions: [], reason: "ok", confidence: "hoch", flags: {}, incompleteOura: true }; dailyCheckExpanded = true; subjectiveStatusHistory = [];'],
    ['today-ok-collapsed', '2026-12-09', 'dailyCheckState = { date: "2026-12-09", status: "rot", headline: "Pause", actions: ["Ruhe"], reason: "r", confidence: "niedrig", flags: { alcohol: true } }; dailyCheckExpanded = false;'],
    ['past-undefined', '2026-12-07', 'for (const k in dailyCheckPastCache) delete dailyCheckPastCache[k];'],
    ['past-null', '2026-12-07', 'for (const k in dailyCheckPastCache) delete dailyCheckPastCache[k]; Object.assign(dailyCheckPastCache, { "2026-12-07": null });'],
    ['past-ok', '2026-12-08', 'for (const k in dailyCheckPastCache) delete dailyCheckPastCache[k]; Object.assign(dailyCheckPastCache, { "2026-12-08": { date: "2026-12-08", status: "gruen", headline: "Top", actions: ["a"], reason: "r", confidence: "mittel", flags: { alcohol: true }, createdAtMs: 1765170000000, planSuggestion: { x: 1 } } }); dailyCheckExpanded = true; subjectiveStatusHistory = [{ von: "2026-12-08", bis: "2026-12-08", status: "krank", notiz: "Fieber <b>" }];'],
    ['past-error', '2026-12-08', 'for (const k in dailyCheckPastCache) delete dailyCheckPastCache[k]; Object.assign(dailyCheckPastCache, { "2026-12-08": { date: "2026-12-08", error: true, errorMessage: "weg" } }); dailyCheckExpanded = true;'],
  ],
  plan: [-1, 0, 1, 2],
};

async function main() {
  const real = process.env.STORE_JSON;
  const store = real ? JSON.parse(fs.readFileSync(real, 'utf8')) : synthStore();
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.addInitScript(() => { for (const n of ['alert', 'confirm', 'prompt']) window[n] = () => true; });
  const h = await installHarness(page, { fixedTimeIso: '2026-12-09T11:30:00.000Z', store });
  await page.waitForTimeout(800);
  const ev = (code) => page.evaluate(c => window.__T_EVAL(c), code);
  const out = {};
  const body = () => page.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('script, #toast').forEach(x => x.remove()); return c.innerHTML; });
  if (!real) await ev(SETUP);
  const keep = async (name, code) => {
    // Seiteneffekte (async Fetches) ausschliessen: nach dem Aufruf kurz warten, dann Body und geblockte Writes erfassen
    await ev('window.__TEST_WRITES__.length = 0');
    let ret;
    try { ret = await ev(code); } catch (e) { ret = 'EXC ' + String(e).slice(0, 200); }
    await page.waitForTimeout(60);
    out[name] = { ret: typeof ret === 'string' ? ret : JSON.stringify(ret), body: await body(), writes: JSON.stringify(await page.evaluate(() => window.__TEST_WRITES__)) };
  };

  for (const [date, name, pre] of SCENARIOS.foodlog) {
    await keep('foodlog:' + name, `${pre} currentDate = "${date}"; renderFoodLog(); ""`);
  }
  await ev('currentDate = "2026-12-09"; settings.recipeDisplay = "collapsed";');
  for (const d of SCENARIOS.payload) {
    await keep('payload:' + d, `JSON.stringify(buildDailyCheckPayload("${d}"), null, 1)`);
  }
  for (const [name, date, pre] of SCENARIOS.card) {
    await keep('card:' + name, `${pre} currentDate = "${date}"; renderDailyCheckCard(); ""`);
  }
  await ev('currentDate = "2026-12-09"; dailyCheckState = null; dailyCheckExpanded = false;');
  for (const off of SCENARIOS.plan) {
    for (const withSug of [false, true, 'rest']) {
      const pre = withSug === 'rest' ? 'dailyCheckState = { date: "2026-12-09", status: "rot", headline: "h", actions: [], reason: "r", confidence: "mittel", flags: {}, planSuggestion: { originalUnitId: "u3", unit: { id: "s2", typ: "ruhetag" } }, suggestionStatus: "gewaehlt" };' : withSug ? 'dailyCheckState = { date: "2026-12-09", status: "gelb", headline: "h", actions: [], reason: "r", confidence: "mittel", flags: {}, planSuggestion: { originalUnitId: "u3", unit: { id: "s1", typ: "laufen", distanzKm: 5, variant: "", notiz: "locker" } }, suggestionStatus: "offen" };' : 'dailyCheckState = null;';
      await keep(`plan:${off}:${withSug}`, `${pre} planWeekOffset = ${off}; planExpandedDaysWeek = null; const c = document.createElement("div"); renderPlanWeek(c); c.innerHTML`);
    }
  }
  // Konsole: Fehler ausgeben, damit Exceptions nicht still als Gleichheit durchgehen
  out.__consoleErrors = h.consoleErrors;
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  const empties = Object.entries(out).filter(([k, v]) => k !== '__consoleErrors' && (!v.body || (v.ret || '').startsWith('EXC')));
  console.log('Szenarien:', Object.keys(out).length - 1, 'Fehler/EXC:', empties.map(([k, v]) => k + ' ' + (v.ret || '').slice(0, 80)));
  console.log('Konsolenfehler:', h.consoleErrors.length);
  await browser.close();
}
main().catch(e => { console.error(e); process.exit(1); });
