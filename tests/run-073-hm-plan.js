#!/usr/bin/env node
// 073 - Zweiter Plan (Halbmarathon-Vorbereitung): Plandaten, Ansichten, Zuordnung, Makro-Prognose, Zusammenspiel
// mit "Mein Plan". Echte index.html, Auth/Firestore gestubbt, nur synthetische Eintraege, gestellte Uhr, 360 px.
// SNAP_DIR=<Ordner> legt zusaetzlich Bildschirmfotos ab.
const { chromium } = require('playwright');
const { installHarness, TEST_UID } = require('./stubs/harness.js');
const { buildHmPlan, WOCHEN } = require('./stubs/hm-plan-fixture.js');

const U = `users/${TEST_UID}`;
const PLAN_ID = 'hm-2027';
let failed = 0;
// Abschnitte laufen nebeneinander (je eigener Browser-Kontext); Ausgabe je Abschnitt gesammelt
const { AsyncLocalStorage } = require('async_hooks');
const section = new AsyncLocalStorage();
const log = line => section.getStore().push(line);
function check(name, ok, detail) {
  log(`${ok ? '  OK  ' : '  ROT '} ${name}${detail === undefined ? '' : ' -> ' + JSON.stringify(detail)}`);
  if (!ok) failed++;
}

const uebung = (typ, wdh) => ({ typ, variant: '', mode: 'reps', wdh, holdSec: 0, pauseSec: 10, perSide: false });
const zirkel = (id, wdh = 11) => ({ id, typ: 'zirkel', runden: 4, pauseSec: 60, prepSec: 0, sideSwitchSec: 5, notiz: '', uebungen: [uebung('pushups', wdh)] });
const kraft = (id, typ) => ({ id, typ, sets: '10-9-8', pauseSec: 90, notiz: '', variant: '' });
const lauf = (id, distanzKm) => ({ id, typ: 'laufen', distanzKm, notiz: '', variant: '' });
const MEIN = { datum: '2026-12-14', mo: [zirkel('m-mo')], di: [kraft('m-pull-di', 'pullups'), lauf('m-lauf-di', 12)], mi: [zirkel('m-mi')],
  do: [kraft('m-pull-do', 'pullups'), lauf('m-lauf-do', 12)], fr: [zirkel('m-fr')], sa: [kraft('m-pull-sa', 'pullups')], so: [zirkel('m-core')] };

const run = (id, datum, km, zeitSek = km * 300, time = '09:00:00') => ({ id: String(id), data: { startLocal: `${datum}T${time}+01:00`, garminType: 'running', mappedTyp: 'laufen',
  distanceM: km * 1000, durationSec: zeitSek, avgHr: 150, maxHr: 170, steps: 1000, garminKcal: 700 } });
const strength = (id, datum) => ({ id: String(id), data: { startLocal: `${datum}T06:00:00+01:00`, garminType: 'strength_training', mappedTyp: 'unmapped',
  distanceM: 0, durationSec: 1800, avgHr: 110, maxHr: 140, steps: 0, garminKcal: 220 } });
const zEntry = (id, datum, planUnitId) => ({ id, data: { id, datum, typ: 'zirkel', zeit: '00:30:00', source: 'plan', ...(planUnitId ? { planUnitId } : {}), runden: 3, pauseSec: 150, prepSec: 10, sideSwitchSec: 5,
  uebungen: [{ ...uebung('pushups', 25), metClass: 'intensiv' }], timestamp: `${datum}T06:31:00` } });

function store({ garmin = [], entries = [], plan = buildHmPlan(), analysis = [] } = {}) {
  return {
    [`${U}/settings`]: [{ id: 'main', data: { height: 180, age: 35, gender: 'male', weight: 80, tdee: 2700 } }],
    [`${U}/trainingplans`]: [{ id: MEIN.datum, data: MEIN }],
    [`${U}/entries`]: entries, [`${U}/garminActivities`]: garmin, [`${U}/runAnalysis`]: analysis,
    ...(plan ? { [`${U}/plans`]: [{ id: PLAN_ID, data: plan }] } : {}),
  };
}
async function open(browser, day, opts, time = 'T11:00:00.000Z') {
  const context = await browser.newContext({ timezoneId: 'Europe/Berlin' });
  const page = await context.newPage();
  const { consoleErrors } = await installHarness(page, { fixedTimeIso: day + time, store: store(opts) });
  await page.click('.tab[data-tab="training"]');
  await page.waitForTimeout(200);
  return { context, page, consoleErrors };
}
const text = page => page.evaluate(() => document.getElementById('training-plan-container').innerText.replace(/\s+/g, ' '));
const units = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.xp-unit')].map(el => [el.dataset.unitId, el.dataset.status + '|' + el.querySelector('.xp-status').innerText])));
const tab = async (page, t) => { await page.evaluate(x => window.setXpTab(x), t); await page.waitForTimeout(150); };
const week = async (page, m) => { await page.evaluate(([p, x]) => window.openXpWeek(p, x), [PLAN_ID, m]); await page.waitForTimeout(200); };
const snap = async (page, name) => { if (process.env.SNAP_DIR) await page.screenshot({ path: `${process.env.SNAP_DIR}/${name}.png`, fullPage: true }); };
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= 360);
const timer = async (page, ds, id) => {
  await page.evaluate(([d, i]) => window.openZirkelTimer(d, i), [ds, id]);
  await page.waitForTimeout(150);
  return page.evaluate(() => document.getElementById('zirkel-timer-body').innerText.replace(/\s+/g, ' '));
};

(async () => {
  const browser = await chromium.launch();
  const sections = [
  async () => {
    log('A) Ohne zweiten Plan: Ansicht wie bisher');
    {
      const { context, page, consoleErrors } = await open(browser, '2027-01-05', { plan: null });
      const t = await text(page);
      check('kein Umschalter, 12-km-Lauf sichtbar, kein "optional"', !(await page.isVisible('#plan-switch')) && /12 km/.test(t) && !/optional/.test(t));
      check('keine Konsolenfehler', consoleErrors.length === 0, consoleErrors);
      await context.close();
    }
  },
  async () => {
    log('B) 13 Wochen, Summen, 03.01. und 05.04.');
    {
      const { context, page, consoleErrors } = await open(browser, '2027-01-03');
      let t = await text(page);
      check('03.01.: "Mein Plan" aktiv, Core-Zirkel ohne "optional"', /4 Runden/.test(t) && !/optional/.test(t) && await page.getAttribute('[data-plan-view="mein"]', 'aria-selected') === 'true');
      await page.click(`[data-plan-view="${PLAN_ID}"]`);
      check('03.01.: Hinweis auf Start', /Start am .*04\.01\.2027 \(morgen\)/.test(await text(page)), await text(page));
      await page.click('[data-xp-tab="gesamt"]');
      const rows = await page.$$eval('.xp-week-row', els => els.map(e => Number(e.innerText.match(/Soll ([\d,]+) km/)[1].replace(',', '.'))));
      check('13 Wochen, Summen wie Vorgabe', rows.length === 13 && rows.every((s, i) => s === WOCHEN[i][5]), rows);
      check('418 km ohne Rennen, 91 Tage', /Soll 418 km ohne Rennen/.test(await text(page)) && /Noch 91 Tage/.test(await text(page)), (await text(page)).slice(0, 170));
      check('Breite 360 px', await noOverflow(page));
      check('keine Konsolenfehler', consoleErrors.length === 0, consoleErrors);
      await context.close();
      const b = await open(browser, '2027-04-05');
      t = await text(b.page);
      check('05.04.: "Mein Plan" wieder vollständig', /4 Runden/.test(t) && !/optional/.test(t) && !/Halbmarathon/.test(t));
      const ids = await b.page.evaluate(async () => { await window.openZirkelPicker(); return document.getElementById('zirkel-adhoc-select').innerText; });
      check('05.04.: Zirkelauswahl nur "Mein Plan"', !/Halbmarathon/.test(ids) && /Montag/.test(ids), ids);
      await b.context.close();
    }
  },
  async () => {
    log('C) Heute-Ansicht und Zirkelvorlagen');
    {
      const { context, page, consoleErrors } = await open(browser, '2027-01-05');
      const t = await text(page);
      check('05.01.: 10 km, 4 km @ 4:40', /Tempolauf · 10 km/.test(t) && /3 km locker · 4 km @ 4:40 · 3 km locker/.test(t));
      check('Klimmzüge optional, 12-km-Lauf ausgeblendet', /Mein Plan · optional/.test(t) && /Pull-ups/.test(t) && !/12 km/.test(t));
      await snap(page, 'heute'); check('Breite 360 px', await noOverflow(page));
      await page.click('[data-plan-view="mein"]');
      const m = await text(page);
      check('"Mein Plan" zeigt den Lauf mit Plan-Namen', /Halbmarathon-Vorbereitung Tempolauf · 10 km/.test(m) && !/12 km/.test(m), m.slice(0, 300));
      await snap(page, 'mein-plan');
      await week(page, '2027-01-04');
      check('09.01.: 14 km', /Samstag Langer Lauf · 14 km/.test(await text(page)), (await text(page)).slice(0, 700));
      await snap(page, 'woche'); check('Breite 360 px (Woche)', await noOverflow(page));
      check('keine Konsolenfehler', consoleErrors.length === 0, consoleErrors);
      await context.close();
    }
    for (const [day, id, titel, soll, nicht] of [
      ['2027-01-04', 'hm27_w01_mo', 'Mittel mit Gewicht', [/16×.*14 kg/, /25×/, /3 Runden|Runde 1 (von|\/) 3/], null],
      ['2027-01-06', 'hm27_w01_mi', 'Schwer', [/16×.*14 kg/, /24×/, /5 Runden|Runde 1 (von|\/) 5/], null],
      ['2027-01-08', 'hm27_w01_fr', 'Leicht', [/25×/, /24×/, /5 Runden|Runde 1 (von|\/) 5/], /16×|14 kg/],
      ['2027-02-01', 'hm27_w05_mo', 'Mittel ohne Gewicht', [/16×/, /3 Runden|Runde 1 (von|\/) 3/], /14 kg/],
      ['2027-03-24', 'hm27_w12_mi', 'Schwer', [/14 kg/], null],
      ['2027-03-29', 'hm27_w13_mo', 'Nur Oberkörper', [/25×/, /3 Runden|Runde 1 (von|\/) 3/], /24×|16×/],
    ]) {
      const { context, page } = await open(browser, day);
      const t = await text(page), z = await timer(page, day, id);
      check(`${day}: ${titel}`, t.includes('Zirkel · ' + titel) && soll.every(r => r.test(z)) && !(nicht && nicht.test(z)), z.slice(0, 160));
      await context.close();
    }
    {
      const { context, page } = await open(browser, '2027-04-02');
      check('02.04. (Fr Rennwoche): kein Zirkel', !/Zirkel/.test(await text(page)));
      await context.close();
      const r = await open(browser, '2027-04-04', { garmin: [run(1, '2027-04-04', 21.2)] });
      const t = await text(r.page);
      check('04.04.: Rennen erledigt, Wochen-km getrennt', /Halbmarathon · 21,1 km/.test(t) && /Ist 0 km · Soll 12 km \+ Rennen \(Ist 21,2 km\)/.test(t), t.slice(0, 260));
      await r.context.close();
    }
  },
  async () => {
    log('D) Zuordnung Läufe');
    {
      // Di 10 geplant: 2 Läufe am Tag; Do 8 geplant, erst Fr gelaufen; Sa 14: 11,8 km (84 %)
      const garmin = [run(11, '2027-01-05', 3), run(12, '2027-01-05', 10.2), run(13, '2027-01-08', 8.1), run(14, '2027-01-09', 11.8)];
      const { context, page, consoleErrors } = await open(browser, '2027-01-10', { garmin });
      await week(page, '2027-01-04');
      let u = await units(page);
      check('Di: ähnlichste Distanz gewinnt', u.hm27_w01_di.startsWith('erledigt|Erledigt · 10,2 km'), u.hm27_w01_di);
      check('Do: Lauf am Fr zugeordnet', u.hm27_w01_do.startsWith('erledigt|Erledigt · am Fr') && /8,1 km/.test(u.hm27_w01_do), u.hm27_w01_do);
      check('Sa: unter 85 % = teilweise', u.hm27_w01_sa.startsWith('teilweise'), u.hm27_w01_sa);
      const t = await text(page);
      check('Zusatzlauf "zusätzlich", Ist-km 33,1', /Lauf 3 km – zusätzlich/.test(t) && /Ist 33,1 km · Soll 32 km/.test(t), t.slice(0, 200));
      // erneuter Sync: gleiche Daten neu geladen
      await page.evaluate(() => window.retryLoadAfterError()); await page.waitForTimeout(500);
      const u2 = await units(page);
      check('nach erneutem Sync unverändert, jeder Lauf höchstens einmal', JSON.stringify(u2) === JSON.stringify(u));
      await page.clock.runFor(4000); await page.waitForTimeout(100);
      const w = (await page.evaluate(() => window.__TEST_WRITES__)).filter(x => /\/plans\//.test(x.path));
      const stand = w[0]?.data?.stand || {};
      const ids = Object.values(stand).map(x => x.entryId).filter(Boolean);
      check('Status-Abzug: ein Schreibzugriff, entry_id eindeutig, nur "stand"', w.length === 1 && w[0].merge && Object.keys(w[0].data).join() === 'stand' && new Set(ids).size === ids.length && stand.hm27_w01_do.entryId === 'garmin_13', stand);
      await page.evaluate(() => window.retryLoadAfterError()); await page.waitForTimeout(300);
      check('keine Konsolenfehler', consoleErrors.length === 0, consoleErrors);
      await context.close();
    }
    for (const [name, today, garmin, want] of [
      ['Vortag offen', '2027-01-06', [], 'offen'],
      ['nach zwei Tagen ausgelassen', '2027-01-07', [], 'ausgelassen'],
      ['später eingetroffen: korrigiert', '2027-01-07', [run(21, '2027-01-05', 10)], 'erledigt'],
      ['Mi-Lauf gehört zum Di', '2027-01-06', [run(22, '2027-01-06', 9.6)], 'erledigt'],
      ['Grenze 8,5 km = 85 %', '2027-01-05', [run(23, '2027-01-05', 8.5)], 'erledigt'],
      ['8,49 km', '2027-01-05', [run(24, '2027-01-05', 8.49)], 'teilweise'],
      ['Lauf mit 2 Tagen Abstand nicht zugeordnet', '2027-01-07', [run(25, '2027-01-07', 8), run(26, '2027-01-07', 10)], 'ausgelassen'],
      ['Sonntag der Vorwoche nicht zugeordnet', '2027-01-05', [run(27, '2027-01-03', 10)], 'offen'],
    ]) {
      const { context, page } = await open(browser, today, { garmin });
      await week(page, '2027-01-04');
      const u = await units(page);
      check(name, u.hm27_w01_di.split('|')[0] === want, u.hm27_w01_di);
      await context.close();
    }
  },
  async () => {
    log('E) Zirkel nicht doppelt, Abhaken + Garmin');
    {
      const { context, page } = await open(browser, '2027-01-04', { entries: [zEntry('z1', '2027-01-04', 'hm27_w01_mo')], garmin: [strength(31, '2027-01-04')] });
      const t = await text(page), u = await units(page);
      const n = await page.evaluate(() => window.getEffectiveTrainingEntries().filter(e => e.datum === '2027-01-04').length);
      check('Zirkel erledigt, Garmin-Kraft verschmolzen (1 Eintrag), keine Zusatzzeile', u.hm27_w01_mo.startsWith('erledigt') && n === 1 && !/zusätzlich|Kraft/.test(t), { u, n });
      await page.click('[data-plan-view="mein"]');
      const m = await text(page);
      check('"Mein Plan": nur Hinweiszeile, Zirkel nicht zusätzlich', (m.match(/Zirkel/g) || []).length === 1, m.slice(0, 250));
      await context.close();
    }
    {
      const { context, page } = await open(browser, '2027-01-04', { entries: [zEntry('z2', '2027-01-04')] });
      check('Zirkel ohne Planbezug am selben Tag zählt', (await units(page)).hm27_w01_mo.startsWith('erledigt'));
      await context.close();
      const c = await open(browser, '2027-01-10', { entries: [zEntry('z3', '2027-01-10', 'm-core')] });
      const t = await text(c.page);
      check('Core-Zirkel am So bleibt bei "Mein Plan", optional', /optional/.test(t) && /abgehakt/.test(t), t);
      await c.context.close();
      const planRun = { id: 'p1', data: { id: 'p1', datum: '2027-01-05', typ: 'laufen', distanz: 10, zeit: '00:50:00', source: 'plan', planUnitId: 'hm27_w01_di', timestamp: '2027-01-05T10:00:00' } };
      const d = await open(browser, '2027-01-05', { entries: [planRun], garmin: [run(41, '2027-01-05', 10.1)] });
      check('abgehakt + Garmin-Lauf: km nur einmal', /Ist 10,1 km/.test(await text(d.page)), (await text(d.page)).slice(0, 200));
      await d.context.close();
    }
  },
  async () => {
    log('F) Kalorienziel und Makro-Prognose');
    {
      const get = page => page.evaluate(() => ({ goal: window.calcHistoricalKcalGoal('2027-01-05'), open: window.plannedOpenUnitsKcal('2027-01-05'), m: window.calcMacroGoals('2027-01-05') }));
      const a = await open(browser, '2027-01-05', { plan: null }), ohne = await get(a.page); await a.context.close();
      const b = await open(browser, '2027-01-05'), mit = await get(b.page); await b.context.close();
      check('Kalorienziel mit offener Planeinheit unverändert', JSON.stringify(ohne.goal) === JSON.stringify(mit.goal), mit.goal);
      const rest = x => JSON.stringify(x.open.geplant.filter(g => g.typ !== 'laufen'));
      const l = x => x.open.geplant.filter(g => g.typ === 'laufen').map(g => g.distanz_km);
      check('Prognose: genau ein Lauf (12 km -> 10 km), übrige Einheiten unverändert', l(ohne).join() === '12' && l(mit).join() === '10' && rest(ohne) === rest(mit), { ohne: ohne.open, mit: mit.open });
      const c = await open(browser, '2027-01-05', { garmin: [run(51, '2027-01-04', 10)] }), vortag = await get(c.page);
      check('am Vortag gelaufen: Lauf nicht mehr in der Prognose', l(vortag).length === 0, vortag.open);
      await c.context.close();
      const d = await open(browser, '2027-01-04');
      const mo = await d.page.evaluate(() => window.plannedOpenUnitsKcal('2027-01-04'));
      check('Montag: ein Zirkel in der Prognose', mo.geplant.length === 1 && mo.geplant[0].typ === 'zirkel', mo);
      await d.context.close();
    }
  },
  async () => {
    log('G) Soll/Ist, Zuordnung von Hand, Gewicht');
    {
      const analysis = hf => ({ id: '61', data: { v: 1, activityId: '61', datum: '2027-01-05', indoor: false, distanzM: 10200, timerSek: 3060, paceSekKm: 300, gapSekKm: 292, hfVerwertbar: hf, hfAvg: hf ? 151 : null, hfMax: hf ? 172 : null,
        hfQuelle: hf ? 'brustgurt' : 'handgelenk', km: [], drift: null, vergleich: null, runden: [{ distM: 3000, sek: 960, paceSekKm: 320, gapSekKm: 318, hf: 140 }, { distM: 4000, sek: 1120, paceSekKm: 280, gapSekKm: 277, hf: 165 }] } });
      for (const hf of [true, false]) {
        const { context, page, consoleErrors } = await open(browser, '2027-01-05', { garmin: [run(61, '2027-01-05', 10.2), run(62, '2027-01-05', 5)], analysis: [analysis(hf)] });
        await page.click('.xp-unit[data-unit-id="hm27_w01_di"] .xp-open'); await page.waitForTimeout(200);
        const t = await page.evaluate(() => document.getElementById('plan-detail-body').innerText.replace(/\s+/g, ' '));
        check(`Detail (${hf ? 'Brustgurt' : 'Handgelenk'})`, /Distanz 10 km 10,2 km/.test(t) && /Pace – 5:00 \/km/.test(t) && /GAP 4:40 \(Tempoteil\) 4:52 \/km/.test(t) && /Runden.*4,00 4:40 4:37/.test(t)
          && (hf ? /Ø 151 · max 172/.test(t) : /kein verwertbarer Puls/.test(t)), t.slice(0, 330));
        if (hf) {
          await snap(page, 'detail');
          await page.selectOption('#plan-detail-entry', 'garmin_62'); await page.click('#plan-detail-save'); await page.waitForTimeout(150);
          check('von Hand umgehängt: 5 km = teilweise', (await units(page)).hm27_w01_di.startsWith('teilweise|Teilweise · 5 km'), (await units(page)).hm27_w01_di);
          await page.click('.xp-unit[data-unit-id="hm27_w01_di"] .xp-open'); await page.waitForTimeout(150);
          await page.selectOption('#plan-detail-status', 'erledigt'); await page.click('#plan-detail-save'); await page.waitForTimeout(150);
          check('Status von Hand', (await units(page)).hm27_w01_di.startsWith('erledigt'));
          const w = (await page.evaluate(() => window.__TEST_WRITES__)).filter(x => x.data?.manuell);
          check('gespeichert unter manuell, merge', w.length === 2 && w[1].merge && w[1].data.manuell.hm27_w01_di.entryId === 'garmin_62' && w[1].data.manuell.hm27_w01_di.status === 'erledigt', w[1]?.data.manuell);
        } else {
          await page.goBack(); await page.waitForTimeout(100);
          check('Zurück-Taste schließt das Detail', !(await page.isVisible('#plan-detail-modal')));
        }
        check('keine Konsolenfehler', consoleErrors.length === 0, consoleErrors);
        await context.close();
      }
      const { context, page } = await open(browser, '2027-01-12');
      await tab(page, 'gesamt'); await snap(page, 'gesamt');
      await page.evaluate(id => window.openPlanWeight(id), PLAN_ID);
      await page.fill('#plan-weight-input', '16'); await page.evaluate(() => window.savePlanWeight()); await page.waitForTimeout(150);
      await week(page, '2027-01-04'); const alt = await text(page);
      await week(page, '2027-01-11'); const neu = await page.evaluate(() => document.getElementById('plan-day-2027-01-13').textContent);
      const vor = await page.evaluate(() => document.getElementById('plan-day-2027-01-11').textContent);
      check('Gewicht: künftig 16 kg, frühere Tage 14 kg', /16 kg/.test(neu) && /14 kg/.test(vor) && !/16 kg/.test(alt));
      await context.close();
    }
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
