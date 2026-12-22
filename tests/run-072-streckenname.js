#!/usr/bin/env node
// 072 - Streckenname in der Lauf-Auswertung: "Strecke: <Name oder #id> ✎" (streckeId oben im Dokument, sonst
// vergleich.streckeId; Laufband/ohne ID keine Zeile); ✎ öffnet App-Dialog (MODAL_IDS, Zurück schließt),
// Speichern schreibt users/{uid}/routeNames/{id} {name, updatedAt} (Write geblockt + protokolliert), Name sofort in
// allen offenen Auswertungen derselben Strecke; escHtml; 360 px; keine nativen Dialoge. Synthetische Daten.
const { chromium } = require('playwright');
const { installHarness, TEST_UID } = require('./stubs/harness.js');

const FIXED_TIME_ISO = '2026-12-22T20:00:00.000Z';
const U = `users/${TEST_UID}`;
const run = (id, startLocal, m) => ({ id, data: { startLocal, durationSec: 3600, distanceM: m, garminType: 'running', mappedTyp: 'laufen', steps: 9000, avgHr: 150, maxHr: 166, garminKcal: 800 } });
const base = (id, extra = {}) => ({
  v: 1, activityId: id, datum: '2026-12-22', startLocal: '2026-12-22T08:30:41', indoor: false,
  distanzM: 12774, timerSek: 3789, gesamtSek: 3793, bewegtSek: 3785, paceSekKm: 296.6,
  hfQuelle: 'brustgurt', hfVerwertbar: true, hfAvg: 152, hfMax: 166, kadenzAvg: 184.4, hmAuf: 112, hmAb: 110,
  effizienz: 1.302, drift: null, gehPhasen: 0, pausen: 0, pausenSek: 0, kmQuelle: 'runden', km: [], vergleich: null, ...extra,
});
const STORE = {
  [`${U}/settings`]: [{ id: 'main', data: { height: 180, age: 35, gender: 'male', weight: 80, tdee: 2700 } }],
  [`${U}/garminActivities`]: [
    run('8001', '2026-12-22T08:30:41+01:00', 12774),
    run('8002', '2026-12-17T08:30:41+01:00', 12828),
    run('8003', '2026-12-15T08:30:41+01:00', 12717),
    run('8004', '2026-12-12T08:30:41+01:00', 8000),
    run('8005', '2026-12-11T08:30:41+01:00', 10000),
  ],
  [`${U}/runAnalysis`]: [
    { id: '8001', data: base('8001', { streckeId: 26 }) },
    { id: '8002', data: base('8002', { streckeId: 901 }) },
    { id: '8003', data: base('8003', { vergleich: { streckeId: 26, laeufe: [], rangPace: null, rangVon: 1, paceDiffSek: null, effizienzDiffPct: null, effizienzAnzahl: 0 } }) },
    { id: '8004', data: base('8004', { indoor: true, streckeId: null }) },
    { id: '8005', data: base('8005', { streckeId: 77 }) },
  ],
  [`${U}/routeNames`]: [{ id: '26', data: { name: 'Hausrunde', updatedAt: '2026-12-01T10:00:00.000Z' } }, { id: '77', data: { name: '<b>x</b>', updatedAt: '2026-12-01T10:00:00.000Z' } }],
};

let ok = true;
function check(n, c, d) { console.log(`${c ? 'OK  ' : 'FAIL'} ${n}` + (!c && d !== undefined ? ` (${JSON.stringify(d)})` : '')); if (!c) ok = false; }
const sel = aid => `#training-history .run-analysis[data-activity-id="${aid}"]`;
const strecke = (p, aid) => p.$eval(`${sel(aid)} .ra-strecke`, el => el.innerText.trim()).catch(() => null);
const goalText = p => p.$eval('#daily-kcal-goal', el => el.textContent.trim());
async function open(page, aid) {
  await page.click(`${sel(aid)} .run-analysis-toggle`);
  await page.waitForFunction(s => { const e = document.querySelector(s + ' .run-analysis-body'); return e && !/Lädt/.test(e.innerText); }, sel(aid));
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.__NATIVE_DIALOGS__ = [];
    window.alert = m => window.__NATIVE_DIALOGS__.push(['alert', m]);
    window.confirm = m => { window.__NATIVE_DIALOGS__.push(['confirm', m]); return false; };
    window.prompt = m => { window.__NATIVE_DIALOGS__.push(['prompt', m]); return null; };
  });
  const h = await installHarness(page, { fixedTimeIso: FIXED_TIME_ISO, store: STORE });
  const goal0 = await goalText(page);
  const writes0 = (await page.evaluate(() => window.__TEST_WRITES__)).length;
  await page.evaluate(() => window.switchTab('training'));
  await page.click('button.sub-tab[data-subtab="training-log"]');
  await page.waitForTimeout(150);
  for (const a of ['8001', '8002', '8003', '8004', '8005']) await open(page, a);

  check('streckeId 26 mit Name -> "Strecke: Hausrunde ✎"', (await strecke(page, '8001')) === 'Strecke: Hausrunde ✎', await strecke(page, '8001'));
  check('ohne Namen -> "#901"', (await strecke(page, '8002')) === 'Strecke: #901 ✎', await strecke(page, '8002'));
  check('alte Dokumente ohne streckeId -> vergleich.streckeId', (await strecke(page, '8003')) === 'Strecke: Hausrunde ✎', await strecke(page, '8003'));
  check('Laufband -> keine Streckenzeile', (await strecke(page, '8004')) === null);
  const raw77 = await page.$eval(`${sel('8005')} .ra-strecke-name`, el => ({ html: el.innerHTML, b: el.querySelectorAll('b').length }));
  check('Name escaped (kein HTML)', raw77.b === 0 && raw77.html.includes('&lt;b&gt;'), raw77);

  // Dialog öffnen, Zurück schließt
  await page.click(`${sel('8002')} .ra-strecke`);
  const vis = () => page.$eval('#route-name-modal', el => el.style.display);
  check('✎ öffnet App-Dialog', (await vis()) === 'flex');
  check('Dialog in MODAL_IDS (Zurück schließt)', await page.evaluate(() => new Promise(r => { history.back(); setTimeout(() => r(document.getElementById('route-name-modal').style.display === 'none'), 300); })));
  // umbenennen 26 über 8001
  await page.click(`${sel('8001')} .ra-strecke`);
  check('Feld mit aktuellem Namen vorbelegt', (await page.inputValue('#route-name-text')) === 'Hausrunde');
  check('Untertitel Strecke #26', (await page.$eval('#route-name-sub', el => el.textContent)) === 'Strecke #26');
  const ov = await page.$eval('#route-name-modal .fo-sheet', el => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  check('360 px: Dialog ohne horizontalen Überlauf', ov.sw <= ov.cw, ov);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-dialog.png' });
  await page.fill('#route-name-text', '  Weissach Standard  ');
  await page.click('#route-name-modal button.fo-btn--primary');
  await page.waitForFunction(() => document.getElementById('route-name-modal').style.display === 'none');
  const w = (await page.evaluate(() => window.__TEST_WRITES__)).slice(writes0);
  check('genau 1 Write routeNames/26', w.length === 1 && w[0].path === `${U}/routeNames/26` && w[0].type === 'set' && !w[0].merge, w);
  check('Payload {name getrimmt, updatedAt ISO}', w[0] && Object.keys(w[0].data).sort().join() === 'name,updatedAt' && w[0].data.name === 'Weissach Standard' && /^\d{4}-\d{2}-\d{2}T/.test(w[0].data.updatedAt), w[0] && w[0].data);
  check('Name sofort in beiden Läufen der Strecke 26', (await strecke(page, '8001')) === 'Strecke: Weissach Standard ✎' && (await strecke(page, '8003')) === 'Strecke: Weissach Standard ✎', [await strecke(page, '8001'), await strecke(page, '8003')]);
  check('andere Strecke unverändert', (await strecke(page, '8002')) === 'Strecke: #901 ✎');
  // leerer Name -> wieder #id, Länge begrenzt
  await page.click(`${sel('8002')} .ra-strecke`);
  await page.fill('#route-name-text', '');
  await page.click('#route-name-modal button.fo-btn--primary');
  await page.waitForTimeout(100);
  const w2 = (await page.evaluate(() => window.__TEST_WRITES__)).slice(writes0);
  check('leerer Name -> Write name "" und Anzeige #901', w2.length === 2 && w2[1].path === `${U}/routeNames/901` && w2[1].data.name === '' && (await strecke(page, '8002')) === 'Strecke: #901 ✎', w2[1]);
  check('maxlength 60', (await page.$eval('#route-name-text', el => el.maxLength)) === 60);
  const ovh = await page.$eval('#training-history', el => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  check('360 px: Liste ohne horizontalen Überlauf', ovh.sw <= ovh.cw, ovh);
  if (process.env.SHOT) { await page.$eval(sel('8001'), el => el.scrollIntoView()); await page.locator('#training-history').screenshot({ path: process.env.SHOT + '-liste.png' }); }
  check('Kalorienziel unverändert', (await goalText(page)) === goal0, [goal0, await goalText(page)]);
  check('Kein window.alert/confirm/prompt', (await page.evaluate(() => window.__NATIVE_DIALOGS__)).length === 0);
  check('Keine unbekannten Konsolenfehler', h.consoleErrors.length === 0, h.consoleErrors);
  await browser.close();
  console.log(ok ? '\n072: alle Prüfungen grün' : '\n072: FEHLGESCHLAGEN');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
