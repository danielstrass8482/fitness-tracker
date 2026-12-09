#!/usr/bin/env node
// 066a K2/K12: Memo fuer getEffectiveTrainingEntries/calcHistoricalKcalGoal ohne Stale-Werte,
// ein einziger visibilitychange-Handler aus index.html. Synthetische Daten.
// Bench-Modus (Vorher/Nachher mit echten Daten-Snapshot): SNAP=<json> INDEX_HTML=<datei> node run-066a-memo.js --bench
const { chromium } = require('playwright');
const fs = require('fs');
const { installHarness, TEST_UID } = require('./stubs/harness.js');
const FIXED_TIME_ISO = '2026-12-09T10:50:00.000Z';
const U = p => `users/${TEST_UID}/${p}`;
let ok = true;
function check(name, cond, detail) { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : ' :: ' + JSON.stringify(detail)}`); if (!cond) ok = false; }
const DAYS = ['2026-11-28','2026-11-29','2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-06','2026-12-07'];

async function start(browser, st) {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.__VIS_LISTENERS__ = 0;
    const orig = document.addEventListener.bind(document);
    document.addEventListener = function (type, ...rest) { if (type === 'visibilitychange' && /index\.html/.test(new Error().stack || '')) window.__VIS_LISTENERS__++; return orig(type, ...rest); };
  });
  const h = await installHarness(page, { fixedTimeIso: FIXED_TIME_ISO, store: st });
  return { page, h };
}

async function bench(browser) {
  const snap = JSON.parse(fs.readFileSync(process.env.SNAP, 'utf8'));
  const st = {}; for (const [k, v] of Object.entries(snap)) st[U(k)] = v;
  const { page, h } = await start(browser, st);
  await page.waitForTimeout(1500);
  const r = await page.evaluate((days) => {
    const goals = {}; days.forEach(d => { goals[d] = window.calcHistoricalKcalGoal(d); });
    const t = []; for (let i = 0; i < 15; i++) { const a = performance.now(); window.renderTrainingPlan(); window.changeDate(0); t.push(performance.now() - a); }
    t.sort((a, b) => a - b);
    const b2 = performance.now(); for (let i = 0; i < 200; i++) { window.calcHistoricalKcalGoal(days[i % 10]); window.getEffectiveTrainingEntries(); } const direct = performance.now() - b2;
    return { goals, renderMedianMs: t[7], renderMinMs: t[0], direct200Ms: direct, nEff: window.getEffectiveTrainingEntries().length };
  }, DAYS);
  console.log(JSON.stringify(r)); console.log('errors', h.consoleErrors.length);
  await browser.close();
}

async function main() {
  const browser = await chromium.launch();
  if (process.argv.includes('--bench')) return bench(browser);
  const E = (id, datum, extra) => ({ id, data: { id, datum, typ: 'laufen', source: 'manual', distanz: '10', zeit: '60:00', ...extra } });
  const st = { [U('settings')]: [{ id: 'main', data: { height: 180, age: 35, gender: 'male', weight: 75, tdee: 2700 } }], [U('entries')]: [E('e1', '2026-12-07')] };
  const { page, h } = await start(browser, st);
  await page.waitForTimeout(800);
  const D = '2026-12-07';
  // (1) Memo trifft: gleiche Werte, Kopie statt gemeinsamer Referenz
  const r1 = await page.evaluate((D) => { const a = window.calcHistoricalKcalGoal(D), b = window.calcHistoricalKcalGoal(D); const x = window.getEffectiveTrainingEntries(), y = window.getEffectiveTrainingEntries(); return { a, b, same: x === y, copy: a !== b }; }, D);
  check('Memo: zwei Aufrufe im selben Task liefern gleiche Werte, Ziel als Kopie, Eintragsliste gleiche Referenz', r1.a.total === r1.b.total && r1.a.activity > 0 && r1.copy && r1.same, r1);
  // (2) Eintrag hinzufuegen im selben Task -> Ziel neu (Signatur)
  const r2 = await page.evaluate((D) => { const before = window.calcHistoricalKcalGoal(D); window.trainingEntries.push({ id: 'e2', datum: D, typ: 'laufen', source: 'manual', distanz: '5', zeit: '30:00' }); const after = window.calcHistoricalKcalGoal(D); return { before, after }; }, D);
  check('Eintrag per push im selben Task -> Aktivitaet hoeher, kein Stale', r2.after.activity > r2.before.activity, r2);
  // (3) In-place-Bearbeitung nach Microtask-Leerung -> neu
  await page.waitForTimeout(50);
  const r3 = await page.evaluate((D) => { const before = window.calcHistoricalKcalGoal(D); window.trainingEntries.find(e => e.id === 'e1').distanz = '20'; return { before }; }, D);
  await page.waitForTimeout(50);
  const r3b = await page.evaluate((D) => window.calcHistoricalKcalGoal(D), D);
  check('In-place-Edit (naechster Task) -> Aktivitaet neu berechnet', r3b.activity > r3.before.activity, { r3, r3b });
  // (4) In-place + bumpDataVersion im selben Task
  const r4 = await page.evaluate((D) => { const before = window.calcHistoricalKcalGoal(D); window.trainingEntries.find(e => e.id === 'e1').distanz = '5'; window.bumpDataVersion(); return { before, after: window.calcHistoricalKcalGoal(D) }; }, D);
  check('In-place-Edit + bumpDataVersion im selben Task -> neu', r4.after.activity < r4.before.activity, r4);
  // (5) ein visibilitychange-Handler aus index.html
  const vis = await page.evaluate(() => window.__VIS_LISTENERS__);
  check('Genau ein visibilitychange-Listener aus index.html registriert', vis === 1, vis);
  // (6) Verhalten: hidden/visible ohne Fehler
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(300);
  check('Konsole sauber nach hidden/visible', h.consoleErrors.length === 0, h.consoleErrors.slice(0, 3));
  await browser.close();
  if (!ok) { console.log('FAIL'); process.exit(1); }
  console.log('PASS');
}
main().catch(e => { console.error(e); process.exit(1); });
