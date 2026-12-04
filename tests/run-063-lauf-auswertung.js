#!/usr/bin/env node
// 063 - Lauf-Auswertung unter jedem Garmin-Lauf in "Letzte Einträge": zugeklappt "Auswertung ▸" ohne
// Firestore-Read, aufgeklappt genau ein getDoc users/{uid}/runAnalysis/{activityId}; Kennzahlen, km-Tabelle,
// Hälften, Vergleich, 1-2 Sätze nach festen Regeln; fehlendes Dokument -> "Auswertung folgt nach dem
// Garmin-Abgleich"; Handgelenk-HF -> Hinweis statt HF; keine Writes, Kalorien unverändert, 360 px ohne
// horizontalen Überlauf, escHtml. Synthetische Daten, Auth/Firestore gestubbt.
const { chromium } = require('playwright');
const { installHarness, TEST_UID } = require('./stubs/harness.js');

const FIXED_TIME_ISO = '2026-11-24T20:00:00.000Z';
const U = `users/${TEST_UID}`;
const run = (id, startLocal, m, extra = {}) => ({ id, data: { startLocal, durationSec: 3600, distanceM: m, garminType: 'running', mappedTyp: 'laufen', steps: 9000, avgHr: 150, maxHr: 166, garminKcal: 800, ...extra } });
const half = (pace, hf, up, dn) => ({ distM: 5700, sek: 1735, paceSekKm: pace, hf, hmAuf: up, hmAb: dn });
const km = (nr, sek, hf, up, dn, dist = 1000) => ({ nr, distM: dist, sek, paceSekKm: sek / dist * 1000, hf, hmAuf: up, hmAb: dn, rest: dist < 950 });
const RA1 = {
  v: 1, activityId: '7001', datum: '2026-11-24', startLocal: '2026-11-24T08:30:41', indoor: false,
  distanzM: 12497, timerSek: 3789, gesamtSek: 3793, bewegtSek: 3785, paceSekKm: 303.2,
  hfQuelle: 'brustgurt', hfVerwertbar: true, hfAvg: 152, hfMax: 166, kadenzAvg: 184.4, hmAuf: 108, hmAb: 106,
  effizienz: 1.302, drift: { pct: -0.7, h1: half(304.0, 152.4, 66, 29), h2: half(300.0, 153.4, 22, 75) },
  gehPhasen: 0, pausen: 1, pausenSek: 4, kmQuelle: 'runden',
  km: [km(1, 320.7, 141, 20, 0), km(2, 311.1, 157, 28, 0), km(3, 148.9, 149, 0, 9, 497)],
  vergleich: { streckeId: 26, laeufe: [{ datum: '2026-11-05', distM: 12401, timerSek: 3823, paceSekKm: 308.3, hf: 154, effizienz: 1.264 }, { datum: '2026-11-03', distM: 12314, timerSek: 3824, paceSekKm: 310.5, hf: 148, effizienz: 1.306 }],
    rangPace: 1, rangVon: 3, paceDiffSek: -6.2, effizienzDiffPct: 1.5, effizienzAnzahl: 2 },
};
const RA3 = { ...RA1, activityId: '7004', hfQuelle: 'handgelenk', hfVerwertbar: false, hfAvg: null, hfMax: null, effizienz: null,
  drift: { pct: null, h1: { ...half(284.7, null, 68, 34) }, h2: { ...half(279.2, null, 25, 78) } },
  km: [km(1, 290, null, 20, 0)], vergleich: { ...RA1.vergleich, effizienzDiffPct: null, effizienzAnzahl: 0, laeufe: [{ ...RA1.vergleich.laeufe[0], hf: null, effizienz: null }], rangVon: 2 } };
const STORE = {
  [`${U}/settings`]: [{ id: 'main', data: { height: 180, age: 35, gender: 'male', weight: 80, tdee: 2700 } }],
  [`${U}/garminActivities`]: [
    run('7001', '2026-11-24T08:30:41+01:00', 12497),
    run('7002', '2026-11-19T11:02:33+01:00', 12500),
    run('7004', '2026-11-21T08:00:00+01:00', 12700),
    { id: '7003', data: { startLocal: '2026-11-24T07:00:00+01:00', durationSec: 1800, distanceM: 9000, garminType: 'e_bike_fitness', mappedTyp: 'rad_ebike', steps: 0, avgHr: 100, maxHr: 120 } },
  ],
  [`${U}/runAnalysis`]: [{ id: '7001', data: RA1 }, { id: '7004', data: RA3 }],
};

let ok = true;
function check(n, c, d) { console.log(`${c ? 'OK  ' : 'FAIL'} ${n}` + (!c && d !== undefined ? ` (${JSON.stringify(d)})` : '')); if (!c) ok = false; }
const raReads = p => p.evaluate(u => (window.__TEST_DOC_READS__ || []).filter(x => x.startsWith(u + '/runAnalysis')), U);
const box = (p, aid) => p.$eval(`#training-history .run-analysis[data-activity-id="${aid}"]`, el => el.innerText).catch(() => null);
const goalText = p => p.$eval('#daily-kcal-goal', el => el.textContent.trim());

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

  const ids = await page.$$eval('#training-history .run-analysis', b => b.map(x => x.dataset.activityId).sort());
  check('Auswertung-Zeile nur unter Läufen (nicht E-Bike)', ids.join() === '7001,7002,7004', ids);
  check('Zugeklappt: "Auswertung ▸", kein Inhalt', (await box(page, '7001')).trim() === 'Auswertung ▸');
  check('Zugeklappt: kein runAnalysis-Read', (await raReads(page)).length === 0, await raReads(page));
  if (process.env.SHOT) await page.locator('#training-history').screenshot({ path: process.env.SHOT + '-zu.png' });

  await page.click('#training-history .run-analysis[data-activity-id="7001"] .run-analysis-toggle');
  await page.waitForSelector('#training-history .run-analysis[data-activity-id="7001"] .ra-km');
  const t1 = await box(page, '7001');
  check('Aufgeklappt: genau 1 Read runAnalysis/7001', JSON.stringify(await raReads(page)) === JSON.stringify([`${U}/runAnalysis/7001`]), await raReads(page));
  check('Kopf "Auswertung ▾"', t1.startsWith('Auswertung ▾'));
  check('Satz Effizienz-Vergleich', t1.includes('Effizienz 1,5 % besser als Ø der letzten 2 Läufe auf dieser Runde.'), t1);
  check('Satz Drift (stabil, ohne km 1, Hm-Hinweis)', t1.includes('Puls blieb stabil (HF-Drift −0,7 %, ohne km 1) – 2. Hälfte mit 44 m weniger Anstieg.'), t1);
  check('Kennzahlen', t1.includes('12,50 km · 1:03:09 · 5:03 /km') && t1.includes('Ø-HF 152 · max 166 (Brustgurt)') && t1.includes('Kadenz 184 · Hm +108/−106') && t1.includes('Effizienz 1,302') && t1.includes('Pausen 1 (0:04) · Gehphasen 0'), t1);
  const kmRows = await page.$$eval('#training-history .run-analysis[data-activity-id="7001"] .ra-km tr', r => r.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
  check('km-Tabelle inkl. Rest-km', kmRows.length === 4 && kmRows[1] === '1 5:21 141 +20/−0' && kmRows[3] === '0,50 5:00 149 +0/−9', kmRows);
  const halves = await page.$$eval('#training-history .run-analysis[data-activity-id="7001"] .ra-drift tr', r => r.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
  check('Hälften mit Hm', halves[1] === '1. Hälfte 5:04 152 +66/−29' && halves[2] === '2. Hälfte 5:00 153 +22/−75', halves);
  const vg = await page.$$eval('#training-history .run-analysis[data-activity-id="7001"] .ra-vergleich tr', r => r.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
  check('Vergleichstabelle heute + 2', vg.length === 4 && vg[1] === 'heute 1:03:09 5:03 152 1,302' && vg[2] === '05.11. 1:03:43 5:08 154 1,264', vg);
  check('Pace-Platz im Titel', t1.includes('Gleiche Runde – letzte 2 · Pace-Platz 1 von 3'), t1);
  const ov = await page.$eval('#training-history', el => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  check('360 px: kein horizontaler Überlauf', ov.sw <= ov.cw, ov);
  if (process.env.SHOT) {
    await page.$eval('#training-history .run-analysis[data-activity-id="7001"]', el => el.scrollIntoView());
    await page.locator('#training-history').screenshot({ path: process.env.SHOT + '-auf.png' });
  }

  // zu und wieder auf: kein zweiter Read (Cache)
  await page.click('#training-history .run-analysis[data-activity-id="7001"] .run-analysis-toggle');
  check('Wieder zugeklappt', (await box(page, '7001')).trim() === 'Auswertung ▸');
  await page.click('#training-history .run-analysis[data-activity-id="7001"] .run-analysis-toggle');
  await page.waitForSelector('#training-history .run-analysis[data-activity-id="7001"] .ra-km');
  check('Erneut auf: kein zweiter Read', (await raReads(page)).length === 1);

  // fehlendes Dokument
  await page.click('#training-history .run-analysis[data-activity-id="7002"] .run-analysis-toggle');
  await page.waitForFunction(() => /Garmin-Abgleich/.test(document.querySelector('#training-history .run-analysis[data-activity-id="7002"]').innerText));
  check('Ohne Dokument: Hinweis', (await box(page, '7002')).includes('Auswertung folgt nach dem Garmin-Abgleich'));

  // Handgelenk
  await page.click('#training-history .run-analysis[data-activity-id="7004"] .run-analysis-toggle');
  await page.waitForSelector('#training-history .run-analysis[data-activity-id="7004"] .ra-km');
  const t3 = await box(page, '7004');
  check('Handgelenk: Hinweis-Satz, keine Effizienz', t3.includes('Puls vom Handgelenk – HF-Werte, Effizienz und Drift nicht ausgewertet.') && t3.includes('HF: Handgelenk, nicht ausgewertet') && !t3.includes('Effizienz 1,') && t3.includes('Pace: Platz 1 von 2 auf dieser Runde (letzter Lauf + heute).'), t3);

  // Fehlerfall Read
  await page.evaluate(u => { window.__TEST_FAIL_PATHS__ = [u + '/runAnalysis/7002']; }, U);
  await page.click('#training-history .run-analysis[data-activity-id="7002"] .run-analysis-toggle');
  await page.click('#training-history .run-analysis[data-activity-id="7002"] .run-analysis-toggle');
  await page.waitForFunction(() => /nicht geladen/.test(document.querySelector('#training-history .run-analysis[data-activity-id="7002"]').innerText));
  check('Lesefehler: Hinweis statt Absturz', (await box(page, '7002')).includes('Auswertung konnte nicht geladen werden.'));

  check('Keine Writes durch die Auswertung', (await page.evaluate(() => window.__TEST_WRITES__)).length === writes0);
  check('Kalorienziel unverändert', (await goalText(page)) === goal0, [goal0, await goalText(page)]);
  check('Kein window.alert/confirm/prompt', (await page.evaluate(() => window.__NATIVE_DIALOGS__)).length === 0);
  const errs = h.consoleErrors.filter(e => !/getDoc gestubbt als fehlgeschlagen/.test(e) && !/runAnalysis load error/.test(e));
  check('Keine unbekannten Konsolenfehler', errs.length === 0, errs);
  await browser.close();
  console.log(ok ? '\n063: alle Prüfungen grün' : '\n063: FEHLGESCHLAGEN');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
