#!/usr/bin/env node
// 063a - Lauf-Auswertung zusätzlich in der Übersicht (Aktivitäten des Tages, auch in der Typ-Gruppe) und im
// Plan unter der erledigten Lauf-Einheit; Loggen bleibt. Gleiche Funktion (runAnalysisHtml), geteilter
// Auf-Zustand, Umschalten tauscht nur den Block (Gruppe/Plan-Tag/Scroll bleiben). Kein Read zugeklappt,
// keine Writes, 360 px. Synthetische Daten, Auth/Firestore gestubbt.
const { chromium } = require('playwright');
const { installHarness, TEST_UID } = require('./stubs/harness.js');

const FIXED_TIME_ISO = '2026-12-04T19:00:00.000Z';
const U = `users/${TEST_UID}`;
const run = (id, startLocal, m, extra = {}) => ({ id, data: { startLocal, durationSec: 3600, distanceM: m, garminType: 'running', mappedTyp: 'laufen', steps: 9000, avgHr: 150, maxHr: 166, garminKcal: 800, ...extra } });
const lauf = id => ({ id, typ: 'laufen', typLabel: '', variant: '', distanzKm: 10, dauerMin: null, sets: null, pauseSec: null, notiz: '' });
const ra = id => ({ id, data: { v: 1, activityId: id, indoor: false, distanzM: 10000, timerSek: 3000, paceSekKm: 300, hfQuelle: 'brustgurt', hfVerwertbar: true, hfAvg: 150, hfMax: 165, kadenzAvg: 180, hmAuf: 50, hmAb: 50, effizienz: 1.3, drift: null, gehPhasen: 0, pausen: 0, pausenSek: 0,
  km: [{ nr: 1, distM: 1000, sek: 300, paceSekKm: 300, hf: 150, hmAuf: 5, hmAb: 5, rest: false }], vergleich: null } });
const STORE = {
  [`${U}/settings`]: [{ id: 'main', data: { height: 180, age: 35, gender: 'male', weight: 80, tdee: 2700 } }],
  [`${U}/trainingplans`]: [{ id: '2026-11-30', data: { datum: '2026-11-30', mo: [lauf('u_mo')], di: [lauf('u_di')], mi: [], do: [lauf('u_do')], fr: [], sa: [lauf('u_sa')], so: [] } }],
  [`${U}/entries`]: [{ id: 'p1', data: { typ: 'laufen', datum: '2026-11-30', source: 'plan', planUnitId: 'u_mo', distanz: 10, zeit: '00:50:00' } }],
  [`${U}/garminActivities`]: [
    run('8001', '2026-11-30T08:00:00+01:00', 10100),   // Mo: Einheit von Hand abgehakt + Garmin-Lauf
    run('8002', '2026-12-01T08:00:00+01:00', 10050),   // Di: zwei Läufe, eine Einheit (längerer erfüllt)
    run('8003', '2026-12-01T18:00:00+01:00', 4000),
    run('8004', '2026-12-02T08:00:00+01:00', 8000),    // Mi: Lauf ohne Plan-Einheit
    run('8005', '2026-12-03T08:00:00+01:00', 10000),   // Do: erledigt via Garmin
    { id: '8006', data: { startLocal: '2026-12-03T17:00:00+01:00', durationSec: 1800, distanceM: 9000, garminType: 'e_bike_fitness', mappedTyp: 'rad_ebike', steps: 0 } },
  ],
  [`${U}/runAnalysis`]: ['8001', '8002', '8003', '8004', '8005'].map(ra),
};

let ok = true;
function check(n, c, d) { console.log(`${c ? 'OK  ' : 'FAIL'} ${n}` + (!c && d !== undefined ? ` (${JSON.stringify(d)})` : '')); if (!c) ok = false; }
const raReads = p => p.evaluate(u => (window.__TEST_DOC_READS__ || []).filter(x => x.startsWith(u + '/runAnalysis')).map(x => x.split('/').pop()), U);
const idsIn = (p, sel) => p.$$eval(`${sel} .run-analysis`, b => b.map(x => x.dataset.activityId));
const OV = '#daily-activity-summary', PLAN = '#training-plan-container', LOG = '#training-history';
const toggle = (sel, id) => `${sel} .run-analysis[data-activity-id="${id}"] .run-analysis-toggle`;
const text = (p, sel, id) => p.$eval(`${sel} .run-analysis[data-activity-id="${id}"]`, el => el.textContent.replace(/\s+/g, ' ').trim());
const overflow = (p, sel) => p.$eval(sel, el => ({ sw: el.scrollWidth, cw: el.clientWidth, doc: document.documentElement.scrollWidth }));
const shot = async (p, sel, name) => { if (process.env.SHOT) await p.locator(sel).screenshot({ path: `${process.env.SHOT}-${name}.png` }); };
const goDay = (p, n) => p.evaluate(n => window.changeDate(n), n);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.__NATIVE_DIALOGS__ = [];
    window.alert = m => window.__NATIVE_DIALOGS__.push(m);
    window.confirm = m => { window.__NATIVE_DIALOGS__.push(m); return false; };
  });
  const h = await installHarness(page, { fixedTimeIso: FIXED_TIME_ISO, store: STORE });
  const writes0 = (await page.evaluate(() => window.__TEST_WRITES__)).length;

  // Übersicht 03.12.
  await goDay(page, -1);
  await page.waitForSelector(`${OV} .run-analysis`);
  check('Übersicht 03.12.: Auswertung nur beim Lauf (nicht E-Bike)', (await idsIn(page, OV)).join() === '8005', await idsIn(page, OV));
  check('Zugeklappt: kein Read', (await raReads(page)).length === 0, await raReads(page));
  await shot(page, OV, 'uebersicht-zu');
  await page.click(toggle(OV, '8005'));
  await page.waitForSelector(`${OV} .ra-km`);
  check('Übersicht: aufgeklappt, genau 1 Read', (await raReads(page)).join() === '8005', await raReads(page));
  check('Übersicht: Inhalt', (await text(page, OV, '8005')).includes('10,00 km · 50:00 · 5:00 /km'), await text(page, OV, '8005'));
  let o = await overflow(page, OV); check('Übersicht 360 px: kein Überlauf', o.sw <= o.cw && o.doc <= 360, o);
  await shot(page, OV, 'uebersicht-auf');
  await page.click(toggle(OV, '8005'));
  check('Übersicht: wieder zu', (await text(page, OV, '8005')) === 'Auswertung ▸');
  await page.click(toggle(OV, '8005'));

  // Übersicht 01.12.: zwei Läufe in zugeklappter Gruppe
  await goDay(page, -2);
  await page.waitForSelector(`${OV} .activity-group-header`);
  check('Gruppe zugeklappt: Auswertung unsichtbar', !(await page.isVisible(toggle(OV, '8002'))));
  await page.click(`${OV} .activity-group-header`);
  check('Gruppe offen: je Lauf eine Zeile', (await idsIn(page, OV)).join() === '8002,8003' && await page.isVisible(toggle(OV, '8003')), await idsIn(page, OV));
  await page.evaluate(() => { window.__MARK__ = document.querySelector('#daily-activity-summary .activity-group'); });
  await page.click(toggle(OV, '8003'));
  await page.waitForSelector(`${OV} .run-analysis[data-activity-id="8003"] .ra-km`);
  check('Gruppe: Umschalten ohne Neuzeichnen, Gruppe bleibt offen', await page.evaluate(() => window.__MARK__.isConnected) && await page.isVisible(toggle(OV, '8002')));
  await shot(page, OV, 'uebersicht-gruppe');
  o = await overflow(page, OV); check('Gruppe 360 px: kein Überlauf', o.sw <= o.cw && o.doc <= 360, o);

  // Plan
  await page.evaluate(() => { window.switchTab('training'); window.shiftPlanWeek(0); window.renderTrainingPlan(true); });
  const planIds = await idsIn(page, PLAN);
  check('Plan: Mo (abgehakt), Di (nur längster), Do; ohne Einheit (Mi) und offene Einheit (Sa) nichts', planIds.join() === '8001,8002,8005', planIds);
  const dayOf = id => page.$eval(`${PLAN} .run-analysis[data-activity-id="${id}"]`, el => el.closest('[id^="plan-day-"]').id);
  check('Plan: Blöcke im richtigen Tag', [await dayOf('8001'), await dayOf('8002'), await dayOf('8005')].join() === 'plan-day-2026-11-30,plan-day-2026-12-01,plan-day-2026-12-03');
  await page.click('button[data-plan-day="2026-12-03"]');
  check('Plan: geteilter Auf-Zustand (aus Übersicht offen)', (await text(page, PLAN, '8005')).startsWith('Auswertung ▾'));
  o = await overflow(page, PLAN); check('Plan 360 px: kein Überlauf', o.sw <= o.cw && o.doc <= 360, o);
  await shot(page, '#plan-day-2026-12-03', 'plan-auf');
  await page.click('button[data-plan-day="2026-12-01"]');
  await page.evaluate(() => window.scrollTo(0, 120));
  await page.evaluate(() => { window.__MARK__ = document.querySelector('#plan-day-2026-12-01'); });
  const y0 = await page.evaluate(() => window.scrollY);
  await page.evaluate(s => document.querySelector(s).click(), toggle(PLAN, '8002'));
  await page.waitForSelector(`${PLAN} .run-analysis[data-activity-id="8002"] .ra-km`);
  check('Plan: Umschalten ohne Neuzeichnen, Tage bleiben offen, Scroll bleibt', await page.evaluate(() => window.__MARK__.isConnected && !window.__MARK__.hidden && !document.getElementById('plan-day-2026-12-03').hidden) && await page.evaluate(() => window.scrollY) === y0);
  await shot(page, '#plan-day-2026-12-01', 'plan-zwei-laeufe');
  await page.click(toggle(PLAN, '8005'));
  check('Plan: zuklappen', (await text(page, PLAN, '8005')) === 'Auswertung ▸');
  check('Zugeklappt in allen Ansichten', await page.evaluate(() => [...document.querySelectorAll('.run-analysis[data-activity-id="8005"]')].every(e => !e.querySelector('.run-analysis-body'))));

  check('Öffnen im Plan wirkt auch auf den (verdeckten) Übersicht-Block', (await text(page, OV, '8002')).startsWith('Auswertung ▾'));

  // Loggen unverändert
  await page.click('button.sub-tab[data-subtab="training-log"]');
  await page.waitForTimeout(150);
  const logIds = (await idsIn(page, LOG)).sort();
  check('Loggen: alle 5 Läufe (auch ohne Plan-Einheit), nicht E-Bike', logIds.join() === '8001,8002,8003,8004,8005', logIds);
  await page.click(toggle(LOG, '8004'));
  await page.waitForSelector(`${LOG} .run-analysis[data-activity-id="8004"] .ra-km`);
  check('Loggen: Umschalten funktioniert', (await text(page, LOG, '8004')).startsWith('Auswertung ▾'));
  check('Loggen: offen aus Übersicht/Plan geteilt', (await text(page, LOG, '8002')).startsWith('Auswertung ▾'));
  const reads = await raReads(page);
  check('Je Lauf höchstens ein Read', reads.sort().join() === '8002,8003,8004,8005', reads);

  check('Keine Writes', (await page.evaluate(() => window.__TEST_WRITES__)).length === writes0);
  check('Kein window.alert/confirm', (await page.evaluate(() => window.__NATIVE_DIALOGS__)).length === 0);
  check('Keine unbekannten Konsolenfehler', h.consoleErrors.length === 0, h.consoleErrors);
  await browser.close();
  console.log(ok ? '\n063a: alle Prüfungen grün' : '\n063a: FEHLGESCHLAGEN');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
