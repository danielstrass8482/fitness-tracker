#!/usr/bin/env node
// 070 - Diagnose-Build: Fehlercode in "Speichern fehlgeschlagen"-Meldungen und Notschalter ?cache=off
// (Firestore nur im Arbeitsspeicher + lokalen Firestore-Speicher leeren, Merker im localStorage, ?cache=on zurück).
// Echte index.html, Auth/Firestore gestubbt, nur synthetische Daten, Schreibzugriffe nur protokolliert.
const path = require('path');
const { chromium } = require('playwright');
const { installHarness, TEST_UID } = require('./stubs/harness.js');

const INDEX = 'file://' + (process.env.INDEX_HTML || path.join(__dirname, '..', 'index.html'));
const TIME = '2026-12-17T05:20:00.000Z';
const store = {
  foods: [{ id: 'food0', data: { id: 'food0', name: 'Testfood', kcal: 150, protein: 10, carbs: 15, fat: 4, kategorie: 'sonstiges' } }],
  [`users/${TEST_UID}/settings`]: [{ id: 'main', data: { height: 180, age: 35, gender: 'male', weight: 80, tdee: 2700 } }],
};
let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? '  OK  ' : '  ROT '} ${name}${detail === undefined ? '' : ' -> ' + JSON.stringify(detail)}`);
  if (!ok) failed++;
}
const lastToast = p => p.evaluate(() => [...document.querySelectorAll('.toast,.fo-toast,#toast')].map(t => t.textContent.trim()).filter(Boolean).pop() || '');
const writes = p => p.evaluate(() => window.__TEST_WRITES__.map(w => ({ ...w, path: w.path })));
const initLog = p => p.evaluate(() => ({ init: window.__TEST_FS_INIT__ || [], clear: window.__TEST_FS_CLEAR__ || 0, marker: (document.getElementById('app-build-marker') || {}).textContent || '' }));
async function saveFood(page) {
  await page.evaluate(() => window.openAddFood());
  await page.evaluate(() => window.selectFood('food0'));
  await page.fill('#food-amount', '100');
  return page.evaluate(() => window.saveFood().then(() => 'resolved', e => 'rejected ' + e));
}
async function saveTraining(page) {
  await page.evaluate(() => window.closeAddFood && window.closeAddFood());
  await page.evaluate(() => window.switchTab('training'));
  await page.evaluate(() => [...document.querySelectorAll('[data-subtab]')].find(b => b.textContent.trim() === 'Loggen')?.click());
  await page.waitForTimeout(200);
  await page.selectOption('#training-type', 'pushups');
  await page.fill('#set-reps-0', '10');
  return page.evaluate(() => window.saveTrainingEntry().then(() => 'resolved', e => 'rejected ' + e));
}
async function reopen(page, query) {
  await page.goto(INDEX + query);
  await page.waitForSelector('#app-container.show', { timeout: 15000 });
  await page.waitForFunction(() => (document.getElementById('daily-kcal-goal') || {}).textContent?.trim().length > 0, null, { timeout: 15000 });
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ timezoneId: 'Europe/Berlin' });
  const page = await ctx.newPage();
  const { consoleErrors } = await installHarness(page, { fixedTimeIso: TIME, store });

  // (c) Normalstart: persistenter Cache, Speichern protokolliert korrekte Payloads
  let l = await initLog(page);
  check('Normalstart: initializeFirestore mit persistentem Cache', l.init.length === 1 && l.init[0].localCache === 'persistent' && l.clear === 0, l);
  check('Normalstart: Build-Marker ohne "Cache aus"', /^Build: /.test(l.marker) && !/Cache aus/.test(l.marker), l.marker);
  let n = (await writes(page)).length;
  let r = await saveFood(page);
  let w = (await writes(page)).slice(n);
  const food = w.find(x => /\/logEntries\//.test(x.path));
  check('Normal: Essen gespeichert (logEntries, kcal 150, datum+date 2026-12-17)', r === 'resolved' && food && food.data.kcal === 150 && food.data.datum === '2026-12-17' && food.data.date === '2026-12-17', { r, n: w.length, data: food && { kcal: food.data.kcal, datum: food.data.datum, date: food.data.date } });
  n = (await writes(page)).length;
  r = await saveTraining(page);
  w = (await writes(page)).slice(n);
  const tr = w.find(x => /\/entries\//.test(x.path));
  check('Normal: Training gespeichert (entries, pushups, 2026-12-17)', r === 'resolved' && tr && tr.data.typ === 'pushups' && tr.data.datum === '2026-12-17', { r, n: w.length, typ: tr && tr.data.typ, datum: tr && tr.data.datum });
  check('Normal: Erfolgsmeldung', /gespeichert/.test(await lastToast(page)), await lastToast(page));

  // (a) erzwungene Ablehnung mit Firestore-Code -> Code in der Meldung
  await page.evaluate(() => { window.__TEST_SETDOC_REJECT__ = { code: 'failed-precondition' }; });
  r = await saveFood(page);
  check('Fehler Essen: Meldung mit Code', (await lastToast(page)) === 'Speichern fehlgeschlagen (failed-precondition)', await lastToast(page));
  await page.evaluate(() => { window.__TEST_SETDOC_REJECT__ = { code: 'resource-exhausted' }; });
  r = await saveTraining(page);
  check('Fehler Training: Meldung mit Code', (await lastToast(page)) === 'Speichern fehlgeschlagen (resource-exhausted)', await lastToast(page));
  await page.evaluate(() => { window.__TEST_SETDOC_REJECT__ = { name: 'TypeError' }; });
  r = await saveFood(page);
  check('Fehler ohne code: Meldung mit err.name', (await lastToast(page)) === 'Speichern fehlgeschlagen (TypeError)', await lastToast(page));
  await page.evaluate(() => { window.__TEST_SETDOC_REJECT__ = null; });

  // (b) ?cache=off -> Arbeitsspeicher-Cache + lokaler Speicher geleert, Merker bleibt über Neustart, ?cache=on zurück
  await reopen(page, '?cache=off');
  l = await initLog(page);
  check('?cache=off: initializeFirestore mit memoryLocalCache, clearIndexedDbPersistence aufgerufen', l.init.length === 1 && l.init[0].localCache === 'memory' && l.clear === 1, l);
  check('?cache=off: Build-Marker zeigt "Cache aus"', /Cache aus/.test(l.marker), l.marker);
  n = (await writes(page)).length;
  r = await saveFood(page);
  w = (await writes(page)).slice(n);
  check('?cache=off: Essen speichern funktioniert', r === 'resolved' && w.some(x => /\/logEntries\//.test(x.path)), { r, n: w.length });
  await reopen(page, '');
  l = await initLog(page);
  check('Neustart ohne Parameter: Schalter bleibt aus (memory)', l.init.length === 1 && l.init[0].localCache === 'memory', l);
  await reopen(page, '?cache=on');
  l = await initLog(page);
  check('?cache=on: wieder persistenter Cache', l.init.length === 1 && l.init[0].localCache === 'persistent' && l.clear === 0 && !/Cache aus/.test(l.marker), l);
  await reopen(page, '');
  l = await initLog(page);
  check('Neustart nach ?cache=on: persistent', l.init.length === 1 && l.init[0].localCache === 'persistent', l);

  const unexpected = consoleErrors.filter(e => !/test-forced rejection/.test(e));
  check('keine unbekannten Konsolenfehler (erzwungene Ablehnungen ausgenommen)', unexpected.length === 0, unexpected.slice(0, 3));
  await browser.close();
  console.log(failed ? `\n${failed} ROT` : '\nalle OK');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
