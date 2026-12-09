#!/usr/bin/env node
// 066b: Vollstart + Szenarien (Start, Uebersicht, Tagebuch, Plan, Lauf-Auswertung, Tagescheck) mit
// index.html (SDK-13.4.0-Stand), Auth/Firestore gestubbt (Harness), Schreibzugriffe geblockt + mit Payload
// protokolliert, Viewport 360, Lesezaehler je Pfad (window.__TEST_READS__).
// Standard: synthetische Daten (npm test). Echtdaten-Lauf (nicht committet): STORE_JSON=<datei> (Store mit
// Test-uid-Pfaden, read-only aus Firestore-REST gezogen), optional INDEX_HTML=<datei>, SHOT_DIR=<dir>.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { installHarness, TEST_UID } = require('./stubs/harness.js');
const FIXED_TIME_ISO = '2026-12-09T11:30:00.000Z';
const U = p => `users/${TEST_UID}/${p}`;
const SHOT_DIR = process.env.SHOT_DIR || null;
let ok = true;
function check(name, cond, detail) { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''}`); if (!cond) ok = false; }

function synthStore() {
  const ds = n => { const d = new Date(2026, 11, 9 - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const log = [], tr = [];
  for (let i = 0; i < 10; i++) {
    log.push({ id: 'l' + i, data: { id: 'l' + i, datum: ds(i), date: ds(i), name: 'Haferflocken', mahlzeit: 'fruehstueck', kcal: 350, protein: 12, carbs: 60, fat: 6, portion: 100 } });
    if (i % 2 === 0) tr.push({ id: 't' + i, data: { id: 't' + i, datum: ds(i), typ: 'laufen', source: 'manual', distanz: '8', zeit: '45:00' } });
  }
  return {
    [U('settings')]: [{ id: 'main', data: { height: 180, age: 35, gender: 'male', weight: 75, tdee: 2700 } }],
    [U('logEntries')]: log, [U('entries')]: tr,
    foods: Array.from({ length: 20 }, (_, i) => ({ id: 'f' + i, data: { id: 'f' + i, name: 'Food ' + i, kcal: 100 + i, protein: 5, carbs: 10, fat: 3 } })),
    [U('runAnalysis')]: [{ id: '123', data: { activityId: '123', datum: ds(2) } }],
    [U('trainingplans')]: [], [U('oura_daily')]: [],
  };
}

async function main() {
  const real = !!process.env.STORE_JSON;
  const store = real ? JSON.parse(fs.readFileSync(process.env.STORE_JSON, 'utf8')) : synthStore();
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.__DIALOGS__ = 0;
    for (const n of ['alert', 'confirm', 'prompt']) window[n] = () => { window.__DIALOGS__++; return true; };
  });
  const t0 = Date.now();
  const h = await installHarness(page, { fixedTimeIso: FIXED_TIME_ISO, store });
  const shot = async name => { if (SHOT_DIR) { fs.mkdirSync(SHOT_DIR, { recursive: true }); await page.screenshot({ path: path.join(SHOT_DIR, `066b-${name}.png`), fullPage: false }); } };
  const tab = async name => { await page.evaluate(n => window.switchTab(n), name); await page.waitForTimeout(500); };

  // 1 Start
  check('Start: App-Container sichtbar, Tagesziel gerendert', await page.$eval('#daily-kcal-goal', e => e.textContent.trim().length > 0));
  check('Viewport 360 px', (await page.viewportSize()).width === 360);
  await shot('1-start');
  // 2 Uebersicht
  await tab('uebersicht');
  check('Uebersicht: aktiver Tab', await page.evaluate(() => document.getElementById('uebersicht-tab').classList.contains('active')));
  const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  check('Uebersicht: kein horizontaler Overflow', noOverflow);
  await shot('2-uebersicht');
  // 3 Tagebuch
  await tab('ernaehrung');
  const diary = await page.$eval('#diary-kcal-line', e => e.textContent.trim());
  check('Tagebuch: Kalorienzeile gerendert', diary.length > 0, diary.slice(0, 60));
  await shot('3-tagebuch');
  // 4 Plan
  await tab('training');
  await page.evaluate(() => window.renderTrainingPlan(true));
  await page.waitForTimeout(300);
  check('Plan: Training-Tab sichtbar, Plan-Container nicht leer', await page.evaluate(() => { const t = document.getElementById('training-tab'); return !!t && t.classList.contains('active') && t.innerText.length > 20; }));
  await shot('4-plan');
  // 5 Lauf-Auswertung (read-only getDoc auf runAnalysis)
  await tab('uebersicht');
  const before = await page.evaluate(() => (window.__TEST_DOC_READS__ || []).filter(p => p.includes('/runAnalysis/')).length);
  const clicked = await page.evaluate(() => { const t = document.querySelector('.run-analysis-toggle'); if (t) { t.click(); return true; } if (window.toggleRunAnalysis) { window.toggleRunAnalysis('123'); return 'direct'; } return false; });
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => (window.__TEST_DOC_READS__ || []).filter(p => p.includes('/runAnalysis/')).length);
  check('Lauf-Auswertung: Aufklappen liest runAnalysis-Dokument', clicked && after === before + 1, { clicked, before, after });
  await shot('5-lauf-auswertung');
  // 6 Tagescheck-Karte
  await tab('uebersicht');
  const card = await page.evaluate(() => { const c = document.getElementById('daily-check-card'); return c ? c.textContent.trim().length : -1; });
  check('Tagescheck: Karte gerendert (nicht leer)', card > 0, card);
  await shot('6-tagescheck');

  // Auswertung
  const reads = await page.evaluate(() => window.__TEST_READS__ || {});
  const docReads = await page.evaluate(() => (window.__TEST_DOC_READS__ || []).length);
  const queryDocs = Object.values(reads).reduce((a, r) => a + r.docs, 0);
  const queryCalls = Object.values(reads).reduce((a, r) => a + r.calls, 0);
  console.log('READS ' + JSON.stringify({ queryCalls, docsReturned: queryDocs, docReadsGetDoc: docReads, perPath: Object.fromEntries(Object.entries(reads).map(([k, v]) => [k.replace(TEST_UID, '{uid}'), v])) }));
  const writes = await page.evaluate(() => window.__TEST_WRITES__.map(w => ({ type: w.type, path: w.path.replace(/users\/[^/]+/, 'users/{uid}'), keys: Object.keys(w.data || {}) })));
  console.log('WRITES_BLOCKED ' + JSON.stringify(writes));
  console.log('ELAPSED_MS ' + (Date.now() - t0));
  check('Konsolenfehler = 0', h.consoleErrors.length === 0, h.consoleErrors.slice(0, 3));
  check('Kein window.alert/confirm/prompt', (await page.evaluate(() => window.__DIALOGS__)) === 0);
  await browser.close();
  console.log(ok ? 'PASS' : 'FAIL'); if (!ok) process.exit(1);
}
main().catch(e => { console.error(e); process.exit(1); });
