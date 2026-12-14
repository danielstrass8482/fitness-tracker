#!/usr/bin/env node
// 069 NB1 - Plan bleibt aktuell: Wochenwechsel bei offener App (Fall B) und im IndexedDB-Cache
// liegende Folgewochen (Fall C). Echte index.html, Auth/Firestore gestubbt, nur synthetische Daten.
const { chromium } = require('playwright');
const { installHarness, TEST_UID } = require('./stubs/harness.js');

const SUNDAY = '2026-11-15T19:00:00.000Z'; // So 20:00 Berlin (Woche 09.11.)
const MONDAY = '2026-11-16T04:50:00.000Z'; // Mo 05:50 Berlin (Woche 16.11.)
const PLANS = `users/${TEST_UID}/trainingplans`;

function planDoc(monday, wdh) {
  const unit = day => [{ id: 'z-' + day, typ: 'zirkel', runden: 5, pauseSec: 60, notiz: '',
    uebungen: [{ typ: 'pushups', variant: 'Weit', mode: 'reps', wdh, holdSec: 0, pauseSec: 0, perSide: false }] }];
  return { id: monday, data: { datum: monday, mo: unit('mo'), mi: unit('mi'), fr: unit('fr') } };
}
function buildStore(plans) {
  return {
    [`users/${TEST_UID}/settings`]: [{ id: 'main', data: { height: 180, age: 35, gender: 'male', weight: 80, tdee: 2700 } }],
    [PLANS]: plans,
  };
}
const OLD_NEW = () => [planDoc('2026-11-02', 20), planDoc('2026-11-16', 25)];

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? '  OK  ' : '  ROT '} ${name}${detail === undefined ? '' : ' -> ' + JSON.stringify(detail)}`);
  if (!ok) failed++;
}

async function open(browser, time, plans) {
  const context = await browser.newContext({ timezoneId: 'Europe/Berlin' });
  const page = await context.newPage();
  const { consoleErrors } = await installHarness(page, { fixedTimeIso: time, store: buildStore(plans) });
  await page.click('.tab[data-tab="training"]');
  await page.waitForTimeout(150);
  return { context, page, consoleErrors };
}
// Angezeigte Planwoche: Kopfzeile + alle Wiederholungsziele
const view = page => page.evaluate(() => {
  const c = document.getElementById('training-plan-container');
  return {
    week: (c.textContent.match(/KW \d+/) || [''])[0],
    reps: [...new Set(c.textContent.match(/\d+× Push-ups/g) || [])],
  };
});
const planReads = page => page.evaluate(p => (window.__TEST_READS__ || {})[p]?.calls || 0, PLANS);
async function resume(page) {
  await page.evaluate(() => {
    window.dispatchEvent(new Event('pageshow'));
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(200);
}
const timerText = page => page.evaluate(() => document.getElementById('zirkel-timer-body').textContent);

(async () => {
  const browser = await chromium.launch();

  console.log('B) geladen So, fortgesetzt Mo ohne Neuladen');
  {
    const { context, page, consoleErrors } = await open(browser, SUNDAY, OLD_NEW());
    check('Sonntag: KW 46 mit 20x', (await view(page)).reps.join() === '20× Push-ups', await view(page));
    const before = await planReads(page);
    await page.clock.setSystemTime(new Date(MONDAY));
    await resume(page);
    const v = await view(page);
    check('Montag nach Rueckkehr: KW 47 mit 25x', v.week === 'KW 47' && v.reps.join() === '25× Push-ups', v);
    const perResume = (await planReads(page)) - before;
    check('genau 1 Plan-Abfrage je Rueckkehr', perResume === 1, perResume);
    await resume(page);
    check('zweite Rueckkehr gedrosselt', (await planReads(page)) - before === 1, (await planReads(page)) - before);
    await page.evaluate(() => window.openZirkelPicker());
    await page.waitForTimeout(100);
    await page.evaluate(() => window.startZirkelFromPicker());
    check('Picker startet 25x', /25×/.test(await timerText(page)) && !/20×/.test(await timerText(page)));
    check('keine Konsolenfehler', consoleErrors.length === 0, consoleErrors);
    await context.close();
  }

  console.log('B2) Wochenwechsel ohne jedes Ereignis, Aufruf direkt');
  for (const [name, call, read] of [
    ['openZirkelTimer', () => window.openZirkelTimer('2026-11-16', 'z-mo'), () => document.getElementById('zirkel-timer-body').textContent],
    ['openPlanComplete', () => window.openPlanComplete('2026-11-16', 'z-mo'), () => document.getElementById('plan-complete-zirkel-list').textContent],
    ['openZirkelPicker', async () => { await window.openZirkelPicker(); await window.startZirkelFromPicker(); }, () => document.getElementById('zirkel-timer-body').textContent],
  ]) {
    const { context, page } = await open(browser, SUNDAY, OLD_NEW());
    await page.clock.setSystemTime(new Date(MONDAY));
    await page.evaluate(call);
    await page.waitForTimeout(200);
    const text = await page.evaluate(read);
    check(`${name}: 25x, nicht 20x`, /25×/.test(text) && !/20×/.test(text));
    await context.close();
  }

  console.log('C) Folgewoche im IndexedDB-Cache, Server geaendert, Neuladen');
  {
    const { context, page, consoleErrors } = await open(browser, MONDAY, [planDoc('2026-11-02', 20)]);
    await page.evaluate(() => window.shiftPlanWeek(1));
    await page.waitForTimeout(200);
    check('vorher: Folgewoche 20x', (await view(page)).reps.join() === '20× Push-ups', await view(page));
    await page.evaluate(() => window.shiftPlanWeek(-2));
    await page.waitForTimeout(200);
    // Server-Aenderung: neue Version ab der laufenden Woche (wirkt auch auf die Folgewoche)
    await context.addInitScript(({ path, doc }) => { window.__TEST_STORE__[path].push(doc); }, { path: PLANS, doc: planDoc('2026-11-16', 25) });
    await page.reload();
    await page.waitForSelector('#app-container.show');
    await page.waitForTimeout(500);
    await page.click('.tab[data-tab="training"]');
    await page.waitForTimeout(200);
    check('laufende Woche 25x', (await view(page)).reps.join() === '25× Push-ups', await view(page));
    await page.evaluate(() => window.shiftPlanWeek(1));
    await page.waitForTimeout(300);
    check('Folgewoche 25x', (await view(page)).reps.join() === '25× Push-ups', await view(page));
    await page.evaluate(() => window.shiftPlanWeek(-2));
    await page.waitForTimeout(300);
    check('vergangene Woche bleibt 20x', (await view(page)).reps.join() === '20× Push-ups', await view(page));
    const n = await planReads(page);
    for (const d of [2, -2, 1, -1]) { await page.evaluate(x => window.shiftPlanWeek(x), d); await page.waitForTimeout(150); }
    await page.evaluate(x => window.shiftPlanWeek(x), 1);
    await page.waitForTimeout(150);
    const m = await planReads(page);
    await page.evaluate(() => { window.shiftPlanWeek(1); window.shiftPlanWeek(-1); });
    await page.waitForTimeout(150);
    check('bereits gepruefte Wochen werden nicht erneut gelesen', (await planReads(page)) === m, { n, m });
    check('keine Konsolenfehler', consoleErrors.length === 0, consoleErrors);
    await context.close();
  }

  console.log('Schutz: laufender Timer und offener Editor bleiben unveraendert');
  {
    const { context, page } = await open(browser, SUNDAY, OLD_NEW());
    await page.evaluate(() => window.openZirkelTimer('2026-11-13', 'z-fr'));
    await page.waitForTimeout(100);
    await page.clock.setSystemTime(new Date(MONDAY));
    await resume(page);
    check('Timer behaelt 20x', /20×/.test(await timerText(page)) && !/25×/.test(await timerText(page)));
    await context.close();
  }
  {
    const { context, page } = await open(browser, SUNDAY, OLD_NEW());
    await page.evaluate(() => window.openPlanEditor());
    await page.evaluate(() => document.querySelector('#training-plan-container').setAttribute('data-probe', '1'));
    const before = await page.evaluate(() => document.querySelector('#training-plan-container').innerHTML);
    await page.clock.setSystemTime(new Date(MONDAY));
    await resume(page);
    const after = await page.evaluate(() => document.querySelector('#training-plan-container').innerHTML);
    check('Editor-DOM unveraendert', before === after);
    await context.close();
  }

  console.log('Offline: Cache-Stand bleibt, kein Fehler');
  {
    const { context, page, consoleErrors } = await open(browser, SUNDAY, OLD_NEW());
    await context.setOffline(true);
    await page.clock.setSystemTime(new Date(MONDAY));
    await resume(page);
    await page.evaluate(() => window.renderTrainingPlan(true));
    const v = await view(page);
    check('offline: Plan sichtbar (Cache-Stand 20x)', v.week === 'KW 47' && v.reps.join() === '20× Push-ups', v);
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(200);
    check('wieder online: 25x', (await view(page)).reps.join() === '25× Push-ups', await view(page));
    check('keine Konsolenfehler', consoleErrors.length === 0, consoleErrors);
    await context.close();
  }

  await browser.close();
  console.log(failed ? `\n${failed} Pruefung(en) ROT` : '\nOK: alle Pruefungen gruen');
  process.exit(failed ? 1 : 0);
})();
