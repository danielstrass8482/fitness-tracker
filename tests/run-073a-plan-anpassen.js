#!/usr/bin/env node
// 073a - Plan anpassen (verschieben, auslassen, Vorgaben, Wochen tauschen, Renntempo) und Knie-Check.
// Echte index.html, Auth/Firestore gestubbt, nur synthetische Eintraege, gestellte Uhr, 360 px,
// Schreibzugriffe blockiert und mit Payload geprueft. SNAP_DIR=<Ordner> legt Bildschirmfotos ab.
const { chromium } = require('playwright');
const { installHarness, TEST_UID } = require('./stubs/harness.js');
const { buildHmPlan } = require('./stubs/hm-plan-fixture.js');

const U = `users/${TEST_UID}`, PLAN_ID = 'hm-2027', PLAN_PATH = `${U}/plans/${PLAN_ID}`;
let failed = 0;
const { AsyncLocalStorage } = require('async_hooks');
const section = new AsyncLocalStorage();
const log = line => section.getStore().push(line);
function check(name, ok, detail) {
  log(`${ok ? '  OK  ' : '  ROT '} ${name}${detail === undefined ? '' : ' -> ' + JSON.stringify(detail)}`);
  if (!ok) failed++;
}
const uebung = { typ: 'pushups', variant: '', mode: 'reps', wdh: 11, holdSec: 0, pauseSec: 10, perSide: false };
const MEIN = { datum: '2026-12-14', mo: [], di: [{ id: 'm-lauf-di', typ: 'laufen', distanzKm: 12, notiz: '', variant: '' }], mi: [], do: [], fr: [], sa: [],
  so: [{ id: 'm-core', typ: 'zirkel', runden: 4, pauseSec: 60, prepSec: 0, sideSwitchSec: 5, notiz: '', uebungen: [uebung] }] };
const run = (id, datum, km) => ({ id: String(id), data: { startLocal: `${datum}T09:00:00+01:00`, garminType: 'running', mappedTyp: 'laufen',
  distanceM: km * 1000, durationSec: km * 300, avgHr: 150, maxHr: 170, steps: 1000, garminKcal: 700 } });
const zEntry = (id, datum, planUnitId) => ({ id, data: { id, datum, typ: 'zirkel', zeit: '00:30:00', source: 'plan', ...(planUnitId ? { planUnitId } : {}), runden: 3, pauseSec: 150, prepSec: 10, sideSwitchSec: 5,
  uebungen: [{ ...uebung, wdh: 25, metClass: 'intensiv' }], timestamp: `${datum}T06:31:00` } });
const knee = (date, antwort, notiz = '') => ({ id: date, data: { date, antwort, notiz, updatedAt: date + 'T07:00:00.000Z' } });

async function open(browser, day, { garmin = [], entries = [], plan = buildHmPlan(), knees = [] } = {}) {
  const context = await browser.newContext({ timezoneId: 'Europe/Berlin' });
  const page = await context.newPage();
  const { consoleErrors } = await installHarness(page, { fixedTimeIso: day + 'T07:00:00.000Z', store: {
    [`${U}/settings`]: [{ id: 'main', data: { height: 180, age: 35, gender: 'male', weight: 80, tdee: 2700 } }],
    [`${U}/trainingplans`]: [{ id: MEIN.datum, data: MEIN }], [`${U}/entries`]: entries, [`${U}/garminActivities`]: garmin,
    [`${U}/plans`]: [{ id: PLAN_ID, data: plan }], [`${U}/kneeChecks`]: knees } });
  await page.click('.tab[data-tab="training"]');
  await page.waitForTimeout(200);
  return { context, page, consoleErrors };
}
const norm = s => s.replace(/\s+/g, ' ').trim();
const text = async (page, sel = '#training-plan-container') => norm(await page.evaluate(s => [...document.querySelectorAll(s)].map(e => e.innerText).join(' | '), sel));
const week = async (page, m) => { await page.evaluate(([p, x]) => window.openXpWeek(p, x), [PLAN_ID, m]); await page.waitForTimeout(150); };
const gesamt = async page => { await page.evaluate(() => window.setXpTab('gesamt')); await page.waitForTimeout(100); };
// { unitId: { ds, status, text } } der angezeigten Woche
const units = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.xp-unit')].map(el => [el.dataset.unitId,
  { ds: el.closest('.xp-day')?.dataset.date, status: el.dataset.status, text: el.textContent.replace(/\s+/g, ' ') }])));
const writes = (page, path) => page.evaluate(p => window.__TEST_WRITES__.filter(w => w.path.startsWith(p)), path);
const planWrites = async page => (await writes(page, PLAN_PATH)).filter(w => !w.data.stand);
const adjust = async (page, id) => { await page.evaluate(([p, i]) => window.openPlanAdjust(p, i), [PLAN_ID, id]); await page.waitForTimeout(100); };
const visible = (page, sel) => page.isVisible(sel);
const toast = page => page.evaluate(() => document.getElementById('toast')?.innerText || '');
const snap = async (page, name) => { if (process.env.SNAP_DIR) await page.screenshot({ path: `${process.env.SNAP_DIR}/${name}.png` }); };
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= 360
  && [...document.querySelectorAll('.fo-sheet__body')].every(e => e.scrollWidth <= e.clientWidth));
const end = async ({ context, consoleErrors }) => { check('keine Konsolenfehler', consoleErrors.length === 0, consoleErrors); await context.close(); };

(async () => {
  const browser = await chromium.launch();
  const sections = [
  async () => {
    log('A) Verschieben');
    const t = await open(browser, '2027-01-05', { garmin: [run(1, '2027-01-07', 8)], entries: [zEntry('z1', '2027-01-04', 'hm27_w01_mo')] }), { page } = t;
    await week(page, '2027-01-04');
    check('erledigter Zirkel ohne "Anpassen", offener Lauf mit', !(await page.$('.xp-unit[data-unit-id="hm27_w01_mo"] .xp-adjust')) && !!(await page.$('.xp-unit[data-unit-id="hm27_w01_di"] .xp-adjust')));
    await page.click('.xp-unit[data-unit-id="hm27_w01_di"] .xp-adjust'); await page.waitForTimeout(100);
    check('Dialog offen, 360 px', await visible(page, '#plan-adjust-modal') && await noOverflow(page));
    await snap(page, 'anpassen');
    await page.goBack(); await page.waitForTimeout(100);
    check('Zurück-Taste schließt, nichts geschrieben', !(await visible(page, '#plan-adjust-modal')) && (await planWrites(page)).length === 0);
    await adjust(page, 'hm27_w01_di');
    await page.fill('#plan-adjust-date', '2027-01-06'); await page.click('#plan-adjust-save'); await page.waitForTimeout(150);
    let u = await units(page), w = await planWrites(page);
    check('Di -> Mi: genau ein Write, nur betroffene Tage, merge', w.length === 1 && w[0].merge && Object.keys(w[0].data).sort().join() === 'updatedAt,wochen'
      && JSON.stringify(Object.keys(w[0].data.wochen)) === '["2027-01-04"]' && Object.keys(w[0].data.wochen['2027-01-04']).sort().join() === 'di,mi', w[0]?.data);
    check('ursprungsDatum gesetzt, Zirkel am Mi bleibt', w[0].data.wochen['2027-01-04'].mi.map(x => x.id).join() === 'hm27_w01_mi,hm27_w01_di' && w[0].data.wochen['2027-01-04'].mi[1].ursprungsDatum === '2027-01-05');
    check('Anzeige am Mi mit "verschoben von Di"', u.hm27_w01_di.ds === '2027-01-06' && /verschoben von Di.*05\.01/.test(u.hm27_w01_di.text), u.hm27_w01_di);
    check('Do unverändert', u.hm27_w01_do.ds === '2027-01-07');
    await adjust(page, 'hm27_w01_di');
    await page.fill('#plan-adjust-date', '2027-01-05'); await page.click('#plan-adjust-save'); await page.waitForTimeout(150);
    w = await planWrites(page);
    check('zurück auf Di: ursprungsDatum entfernt', !('ursprungsDatum' in w[1].data.wochen['2027-01-04'].di[0]) && w[1].data.wochen['2027-01-04'].mi.length === 1);
    await adjust(page, 'hm27_w01_mi');
    check('Zirkel: nur Tag und Auslassen', await visible(page, '#plan-adjust-date') && !(await page.$('#plan-adjust-km')));
    await page.fill('#plan-adjust-date', '2027-01-12'); await page.click('#plan-adjust-save'); await page.waitForTimeout(150);
    await week(page, '2027-01-11'); u = await units(page);
    check('Zirkel in die nächste Woche verschoben', u.hm27_w01_mi?.ds === '2027-01-12' && u.hm27_w02_mi.ds === '2027-01-13');
    await adjust(page, 'hm27_w02_di');
    await page.fill('#plan-adjust-date', '2027-04-20'); await page.click('#plan-adjust-save'); await page.waitForTimeout(100);
    check('außerhalb des Plans: abgelehnt', (await planWrites(page)).length === 3 && await visible(page, '#plan-adjust-modal'));
    await end(t);
  },
  async () => {
    log('B) Auslassen, nichts automatisch');
    const t = await open(browser, '2027-01-05'), { page } = t;
    const get = () => page.evaluate(() => ({ goal: window.calcHistoricalKcalGoal('2027-01-05'), runs: window.plannedOpenUnitsKcal('2027-01-05').geplant.filter(g => g.typ === 'laufen').length }));
    const vor = await get();
    await adjust(page, 'hm27_w01_di'); await page.click('#plan-adjust-skip'); await page.waitForTimeout(150);
    const w = await planWrites(page), nach = await get();
    check('Status von Hand gespeichert', w.length === 1 && JSON.stringify(w[0].data.manuell) === '{"hm27_w01_di":{"entryId":null,"status":"ausgelassen"}}' && !w[0].data.wochen, w[0]?.data);
    check('Anzeige ausgelassen', /Ausgelassen/.test(await text(page)));
    check('Prognose ohne den Lauf, Kalorienziel unverändert', vor.runs === 1 && nach.runs === 0 && JSON.stringify(vor.goal) === JSON.stringify(nach.goal), { vor, nach });
    await page.clock.runFor(4000); await page.waitForTimeout(100);
    const st = (await writes(page, PLAN_PATH)).filter(x => x.data.stand);
    check('stand: ausgelassen', st.length === 1 && st[0].data.stand.hm27_w01_di.status === 'ausgelassen', st[0]?.data);
    await adjust(page, 'hm27_w01_di'); await page.click('#plan-adjust-skip'); await page.waitForTimeout(150);
    check('zurückgenommen: wieder offen', (await get()).runs === 1 && (await planWrites(page))[1].data.manuell.hm27_w01_di === null);
    await end(t);
    const plan = buildHmPlan(); plan.manuell = { hm27_w01_di: { entryId: null, status: 'ausgelassen' }, hm27_w01_mo: { entryId: null, status: 'ausgelassen' } };
    const b = await open(browser, '2027-01-06', { plan, garmin: [run(2, '2027-01-05', 5)], entries: [zEntry('z2', '2027-01-04', 'hm27_w01_mo')] });
    await week(b.page, '2027-01-04');
    const u = await units(b.page);
    check('ausgelassen + Lauf am Tag: Lauf zählt "zusätzlich"', u.hm27_w01_di.status === 'ausgelassen' && /5 km – zusätzlich/.test(await text(b.page)));
    check('ausgelassen, dann doch gestartet: erledigt', u.hm27_w01_mo.status === 'erledigt', u.hm27_w01_mo.status);
    await end(b);
    // ausgelassen (verpasst), danach verschoben: wieder offen, stand wird nachgezogen
    const p2 = buildHmPlan(); p2.stand = { hm27_w01_di: { status: 'ausgelassen', entryId: null, istKm: null } };
    const c = await open(browser, '2027-01-08', { plan: p2 });
    await adjust(c.page, 'hm27_w01_di');
    check('vergangener Lauf: verschieben ja, Vorgaben nein', await visible(c.page, '#plan-adjust-date') && !(await c.page.$('#plan-adjust-km')));
    await c.page.fill('#plan-adjust-date', '2027-01-12'); await c.page.click('#plan-adjust-save'); await c.page.waitForTimeout(100);
    await c.page.clock.runFor(4000); await c.page.waitForTimeout(100);
    const s2 = (await writes(c.page, PLAN_PATH)).filter(x => x.data.stand).pop();
    check('stand der verschobenen Einheit wieder offen', s2?.data.stand.hm27_w01_di?.status === 'offen', s2?.data);
    await end(c);
  },
  async () => {
    log('C) Vorgaben einer künftigen Einheit');
    const t = await open(browser, '2027-01-05'), { page } = t;
    await adjust(page, 'hm27_w03_di');
    check('Summe der Teile', /zusammen 11 km/.test(await text(page, '#plan-adjust-sum')) && !(await visible(page, '#plan-adjust-km')));
    await page.fill('#xpt-1-wdh', '3'); await page.fill('#xpt-1-pace', '4:5'); await page.click('#plan-adjust-save'); await page.waitForTimeout(50);
    check('ungültige Pace: abgelehnt', (await planWrites(page)).length === 0 && await visible(page, '#plan-adjust-modal'));
    await page.fill('#xpt-1-pace', '4:32'); await page.fill('#xpt-1-trabKm', '0,5');
    await page.selectOption('#xpt-2-art', 'RT');
    check('Summe folgt (2 + 3×3 + 2×0,5 + 2 = 14)', /zusammen 14 km/.test(await text(page, '#plan-adjust-sum')), await text(page, '#plan-adjust-sum'));
    check('360 px', await noOverflow(page)); await snap(page, 'teile');
    await page.click('#plan-adjust-save'); await page.waitForTimeout(150);
    const w = await planWrites(page), di = w[0]?.data.wochen['2027-01-18'].di[0];
    check('gespeichert: Distanz + Teile, nur dieser Tag', w.length === 1 && di.distanzKm === 14 && JSON.stringify(di.teile) === '[{"km":2,"pace":"L"},{"wdh":3,"km":3,"pace":"4:32","trabKm":0.5},{"km":2,"pace":"RT"}]'
      && Object.keys(w[0].data.wochen['2027-01-18']).join() === 'di' && di.id === 'hm27_w03_di' && di.vorgabe.pulsMax === 170, di);
    await week(page, '2027-01-18');
    check('Anzeige mit neuen Teilen, Wochensumme 38', /3 × 3 km @ 4:32, dazwischen 0,5 km Trab · 2 km @ 4:30 \(Renntempo\)/.test((await units(page)).hm27_w03_di.text) && /Soll 38 km/.test(await text(page)));
    await adjust(page, 'hm27_w03_do');
    await page.fill('#plan-adjust-km', '6,5'); await page.fill('#plan-adjust-von', '5:30'); await page.fill('#plan-adjust-bis', '5:20'); await page.click('#plan-adjust-save'); await page.waitForTimeout(50);
    check('Pace von > bis: abgelehnt', (await planWrites(page)).length === 1);
    await page.fill('#plan-adjust-bis', '5:40'); await page.click('#plan-adjust-save'); await page.waitForTimeout(150);
    const d = (await planWrites(page))[1].data.wochen['2027-01-18'].do[0];
    check('lockerer Lauf: 6,5 km, 5:30–5:40, keine Teile', d.distanzKm === 6.5 && d.vorgabe.paceVon === '5:30' && d.vorgabe.paceBis === '5:40' && !('teile' in d), d);
    await adjust(page, 'hm27_w03_sa');
    await page.click('text=Teil hinzufügen'); await page.fill('#xpt-0-km', '12'); await page.click('text=Teil hinzufügen'); await page.fill('#xpt-1-km', '3'); await page.selectOption('#xpt-1-art', 'fest'); await page.fill('#xpt-1-pace', '4:40');
    await page.click('#plan-adjust-save'); await page.waitForTimeout(150);
    const s = (await planWrites(page))[2].data.wochen['2027-01-18'].sa[0];
    check('Teile ergänzt: Distanz = Summe', s.distanzKm === 15 && s.teile.length === 2, s);
    await adjust(page, 'hm27_w13_so');
    check('Rennen: weder Tag noch Vorgaben', !(await page.$('#plan-adjust-date')) && !(await page.$('#plan-adjust-km')) && !(await visible(page, '#plan-adjust-save')));
    await end(t);
  },
  async () => {
    log('D) Wochen tauschen');
    const t = await open(browser, '2027-01-17'), { page } = t;
    await gesamt(page); await page.click('text=Wochen tauschen'); await page.waitForTimeout(100);
    await page.selectOption('#plan-swap-a', '2027-01-18'); await page.selectOption('#plan-swap-b', '2027-01-25');
    check('Vorschau: 6 Läufe, 360 px', (await page.$$('.xp-swap-row')).length === 6 && !(await page.$('.xp-swap-keep')) && await noOverflow(page), await text(page, '#plan-swap-preview'));
    check('Rennwoche nicht wählbar', !(await page.$('#plan-swap-a option[value="2027-03-29"]')) && !!(await page.$('#plan-swap-a option[value="2027-03-22"]')));
    await snap(page, 'tauschen');
    await page.click('#plan-swap-save'); await page.waitForTimeout(150);
    const w = await planWrites(page), a = w[0]?.data.wochen['2027-01-18'], b = w[0]?.data.wochen['2027-01-25'];
    check('ein Write, nur Di/Do/Sa + Phase', w.length === 1 && [a, b].every(x => Object.keys(x).sort().join() === 'di,do,phase,sa'));
    check('Läufe getauscht, Ausgangsdatum gemerkt', a.di[0].id === 'hm27_w04_di' && a.di[0].ursprungsDatum === '2027-01-26' && b.sa[0].id === 'hm27_w03_sa' && b.sa[0].ursprungsDatum === '2027-01-23' && a.phase === 'Entlastung' && b.phase === 'Basis');
    await week(page, '2027-01-18');
    let u = await units(page);
    check('Woche 3: 27 km, Zirkel unverändert', /Woche 3 · Entlastung/.test(await text(page)) && /Soll 27 km/.test(await text(page)) && ['mo', 'mi', 'fr'].every(k => u['hm27_w03_' + k]));
    await gesamt(page);
    check('Gesamtsumme bleibt 418 km', /Soll 418 km/.test(await text(page)));
    await page.evaluate(id => window.openPlanSwap(id, 3, 4), PLAN_ID); await page.click('#plan-swap-save'); await page.waitForTimeout(150);
    const back = (await planWrites(page))[1].data.wochen, soll = buildHmPlan().wochen;
    check('zurückgetauscht = Ausgangsplan', ['2027-01-18', '2027-01-25'].every(m => ['di', 'do', 'sa', 'phase'].every(k => JSON.stringify(back[m][k]) === JSON.stringify(soll[m][k]))));
    await end(t);
    // laufende Woche: Di erledigt, Do heute offen, Sa kommt
    const c = await open(browser, '2027-01-21', { garmin: [run(3, '2027-01-19', 11)] });
    await gesamt(c.page); await c.page.evaluate(id => window.openPlanSwap(id, 3, 4), PLAN_ID);
    const keep = await text(c.page, '.xp-swap-keep');
    check('erledigter Lauf und Gegenstück bleiben', (await c.page.$$('.xp-swap-keep')).length === 2 && /19\.01/.test(keep) && /26\.01/.test(keep) && (await c.page.$$('.xp-swap-row')).length === 4, keep);
    await c.page.click('#plan-swap-save'); await c.page.waitForTimeout(150);
    const cw = (await planWrites(c.page))[0].data.wochen;
    check('Di und Phase nicht geschrieben', !('di' in cw['2027-01-18']) && !('di' in cw['2027-01-25']) && !('phase' in cw['2027-01-18']) && cw['2027-01-18'].do[0].id === 'hm27_w04_do');
    await week(c.page, '2027-01-18'); u = await units(c.page);
    check('Di weiter erledigt', u.hm27_w03_di.status === 'erledigt' && u.hm27_w03_di.ds === '2027-01-19');
    await end(c);
  },
  async () => {
    log('E) Renntempo');
    const t = await open(browser, '2027-03-18'), { page } = t;
    await gesamt(page); await page.click('text=/Renntempo: 4:30/'); await page.waitForTimeout(100);
    check('Hinweis nennt die drei Einheiten', /23\.03.*30\.03.*04\.04/.test(await text(page, '#plan-pace-help')), await text(page, '#plan-pace-help'));
    await page.fill('#plan-pace-input', '4.25'); await page.evaluate(() => window.savePlanPace()); await page.waitForTimeout(50);
    check('ungültig: abgelehnt', (await planWrites(page)).length === 0);
    await page.fill('#plan-pace-input', '4:25'); await page.evaluate(() => window.savePlanPace()); await page.waitForTimeout(150);
    const w = await planWrites(page);
    check('nur renntempo geschrieben', w.length === 1 && Object.keys(w[0].data).sort().join() === 'renntempo,updatedAt' && w[0].data.renntempo === '4:25');
    await week(page, '2027-03-22'); const w12 = (await units(page)).hm27_w12_di.text;
    await week(page, '2027-03-29'); const u13 = await units(page);
    await week(page, '2027-03-01'); const w9 = (await units(page)).hm27_w09_di.text;
    check('alle RT-Einheiten 4:25, feste 4:30 bleibt', /@ 4:25 \(Renntempo\)/.test(w12) && /@ 4:25 \(Renntempo\)/.test(u13.hm27_w13_di.text) && /Renntempo 4:25 min\/km/.test(u13.hm27_w13_so.text) && /@ 4:30/.test(w9) && !/4:25/.test(w9));
    await end(t);
  },
  async () => {
    log('F) Knie-Check');
    const t = await open(browser, '2027-01-06', { garmin: [run(4, '2027-01-05', 10)] }), { page } = t;
    check('Morgen nach dem Lauf: Frage, keine Vorauswahl', /Knie heute Morgen: Wie immer Schlechter Deutlich schlechter/.test(await text(page, '.xp-knee')) && !(await page.$('[data-knee][aria-pressed="true"]')) && !(await page.$('.xp-knee-hint')));
    check('360 px', await noOverflow(page)); await snap(page, 'knie-frage');
    await page.click('[data-knee="wie_immer"]'); await page.waitForTimeout(100);
    check('"wie immer": kein Hinweis', !(await page.$('.xp-knee-hint')));
    await page.click('[data-knee="schlechter"]'); await page.waitForTimeout(100);
    check('geändert: Hinweis im Wortlaut', await text(page, '.xp-knee-hint') === 'Nächsten Lauf locker und kürzer oder streichen, Split Squats ohne Gewicht.');
    await page.click('text=Notiz hinzufügen'); await page.fill('#knee-note-text', 'Treppe <b>ab</b>'); await page.evaluate(() => window.saveKneeNote()); await page.waitForTimeout(100);
    const w = await writes(page, `${U}/kneeChecks`);
    check('ein Dokument je Tag, Notiz ergänzt, Antwort bleibt', w.length === 3 && w.every(x => x.path === `${U}/kneeChecks/2027-01-06`) && w[2].data.antwort === 'schlechter' && w[2].data.notiz === 'Treppe <b>ab</b>' && Object.keys(w[2].data).sort().join() === 'antwort,date,notiz,updatedAt', w[2]?.data);
    check('Notiz als Text (kein HTML)', await text(page, '.xp-knee-note') === 'Treppe <b>ab</b>');
    check('Plan nicht verändert', (await planWrites(page)).length === 0);
    await snap(page, 'knie-hinweis');
    await end(t);
    const b = await open(browser, '2027-01-07', { garmin: [run(4, '2027-01-05', 10)] });
    check('Vortag ohne Training: keine Frage', !(await b.page.$('.xp-knee')));
    await week(b.page, '2027-01-04');
    check('06.01. in der Woche nachtragbar', !!(await b.page.$('.xp-knee[data-date="2027-01-06"]')) && (await b.page.$$('.xp-knee')).length === 1);
    await b.page.click('[data-plan-day="2027-01-06"]'); await b.page.click('.xp-knee[data-date="2027-01-06"] [data-knee="deutlich_schlechter"]'); await b.page.waitForTimeout(100);
    check('nachgetragen auf den 06.01.', (await writes(b.page, `${U}/kneeChecks`))[0]?.path.endsWith('/2027-01-06'));
    await end(b);
    const c = await open(browser, '2027-01-05', { entries: [zEntry('z5', '2027-01-04', 'hm27_w01_mo')] });
    check('auch nach einem Zirkel', !!(await c.page.$('.xp-knee')));
    await end(c);
  },
  async () => {
    log('G) Rückblick 17.01.');
    const garmin = [run(5, '2027-01-05', 10), run(6, '2027-01-09', 14), run(7, '2027-01-16', 15)];
    const gut = [knee('2027-01-06', 'wie_immer')], schlecht = [...gut, knee('2027-01-10', 'schlechter', 'nach dem langen Lauf')];
    const t = await open(browser, '2027-01-17', { garmin, knees: schlecht }), { page } = t;
    const r = await text(page, '.xp-knee-review');
    check('Liste: 3 Morgen, fehlende Antwort nicht als "wie immer"', (await page.$$('.xp-knee-row')).length === 3 && /06\.01\. Wie immer/.test(r) && /10\.01\. Schlechter – nach dem langen Lauf/.test(r) && /17\.01\. keine Antwort/.test(r), r);
    await snap(page, 'rueckblick');
    await page.click('text=Woche 3 und 4 tauschen'); await page.waitForTimeout(100);
    check('Tausch vorbelegt mit 3 und 4, noch nichts geschrieben', await page.inputValue('#plan-swap-a') === '2027-01-18' && await page.inputValue('#plan-swap-b') === '2027-01-25' && (await planWrites(page)).length === 0);
    await page.click('#plan-swap-save'); await page.waitForTimeout(150);
    check('danach kein zweites Angebot', /Woche 3 und 4 sind getauscht/.test(await text(page, '.xp-knee-review')) && (await planWrites(page)).length === 1);
    await end(t);
    const b = await open(browser, '2027-01-17', { garmin, knees: gut });
    check('kein schlechter Morgen: kein Angebot', !!(await b.page.$('.xp-knee-review')) && !/tauschen/.test(await text(b.page, '.xp-knee-review')));
    await end(b);
    for (const day of ['2027-01-16', '2027-01-18']) { const c = await open(browser, day, { garmin, knees: schlecht }); check(`${day}: kein Rückblick`, !(await c.page.$('.xp-knee-review'))); await c.context.close(); }
  },
  ];
  let next = 0;
  const worker = async () => {
    while (next < sections.length) {
      const fn = sections[next++], lines = [];
      try { await section.run(lines, fn); } catch (e) { failed++; lines.push('  ROT  Abbruch: ' + e.stack); }
      console.log(lines.join('\n'));
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  await browser.close();
  console.log(failed ? `\n${failed} Pruefung(en) ROT` : '\nOK: alle Pruefungen gruen');
  process.exit(failed ? 1 : 0);
})();
