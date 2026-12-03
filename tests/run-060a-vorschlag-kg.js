#!/usr/bin/env node
// 060a - Tagescheck-Planvorschlag und gewichtKg: Prompt + Plan-Zusammenfassung kennen das Feld, ein
// Vorschlag behaelt das Gewicht (mitgeliefert oder fuer dieselbe Uebung aus dem Original ergaenzt),
// ein anderes Gewicht gilt, eine reine Gewichtsaenderung wird nicht verworfen, "In Plan uebernehmen"
// schreibt das Gewicht mit. Playwright gegen die ECHTE index.html, Auth/Firestore/KI gestubbt,
// Viewport 360, Schreibzugriffe nur protokolliert. Pausiert-Regeln (034a) prueft run-034.
const { chromium } = require('playwright');
const { installHarness, TEST_UID } = require('./stubs/harness.js');

const FIXED = '2026-11-19T06:00:00.000Z'; // Do 19.11.2026 07:00 Berlin
const TODAY = '2026-11-19';
const MON = '2026-11-16';
const U = p => `users/${TEST_UID}/${p}`;
const SETTINGS = { height: 180, age: 35, gender: 'male', weight: 80, tdee: 2700 };
const EX = (typ, extra) => ({ typ, variant: '', mode: 'reps', holdSec: 0, wdh: 12, pauseSec: 0, perSide: false, ...(extra || {}) });
const ZIRKEL = { id: 'u_z', typ: 'zirkel', runden: 3, pauseSec: 60, prepSec: 0, sideSwitchSec: 5, notiz: 'ZK',
  uebungen: [EX('custom_curls', { gewichtKg: 12 }), EX('custom_press', { gewichtKg: 7.5 }), EX('pushups')] };
const KRAFT = { id: 'u_k', typ: 'pushups', typLabel: '', variant: '', distanzKm: null, dauerMin: null, sets: '12-12-12', pauseSec: 60, notiz: 'KRAFT', gewichtKg: 20 };

let ok = true;
const check = (n, c, d) => { console.log(`${c ? 'OK  ' : 'FAIL'} ${n}` + (d !== undefined ? ` (${JSON.stringify(d)})` : '')); if (!c) ok = false; };
const writes = (page, part) => page.evaluate(p => (window.__TEST_WRITES__ || []).filter(w => w.path.includes(p)), part);
const clearWrites = page => page.evaluate(() => { window.__TEST_WRITES__ = []; });
const kgs = u => (u?.uebungen || []).map(x => 'gewichtKg' in x ? x.gewichtKg : '-');
const errs = [];

function store(unit, stored) {
  const s = {
    [U('settings')]: [{ id: 'main', data: SETTINGS }],
    [U('trainingplans')]: [{ id: MON, data: { datum: MON, mo: [], di: [], mi: [], do: [unit], fr: [], sa: [], so: [] } }],
  };
  if (stored) s[U('dailyCheck')] = [{ id: TODAY, data: { date: TODAY, status: 'gelb', headline: 'Test', actions: ['Locker.'], reason: 'Test.',
    confidence: 'mittel', flags: { illness: false, alcohol: false }, planSuggestion: stored, suggestionStatus: 'offen', createdAt: '2026-11-19T05:30:00.000Z' } }];
  return s;
}
async function start(browser, st) {
  const page = await browser.newPage();
  await page.addInitScript(() => { window.__TEST_AI_RESPONSE__ = null; });
  const h = await installHarness(page, { fixedTimeIso: FIXED, store: st });
  errs.push(h.consoleErrors);
  return page;
}
async function showPlan(page) {
  await page.evaluate(() => { window.switchTab('training'); window.shiftPlanWeek(0); window.renderTrainingPlan(true); });
  await page.waitForTimeout(150);
}
async function adopt(page) {
  await showPlan(page);
  await clearWrites(page);
  await page.click('#training-plan-container button:has-text("In Plan übernehmen")');
  await page.waitForSelector('#plan-scope-modal', { state: 'visible' });
  await page.click('#plan-scope-options button:has-text("Ab dieser Woche dauerhaft")');
  await page.waitForTimeout(150);
  return (await writes(page, `trainingplans/${MON}`)).pop()?.data?.do?.[0];
}
// Tagescheck mit gestubbter KI-Antwort erzeugen; liefert Request + gespeicherten Vorschlag
async function generate(browser, unit, sugUnit) {
  const page = await start(browser, store(unit));
  const ai = { status: 'gelb', headline: 'Etwas müde', actions: ['Locker bleiben.'], reason: 'Test.', confidence: 'mittel',
    flags: { illness: false, alcohol: false }, planSuggestion: { originalUnitId: unit.id, reason: 'Weniger Umfang.', unit: sugUnit } };
  await page.evaluate(r => { window.__TEST_AI_RESPONSE__ = { content: [{ type: 'text', text: JSON.stringify(r) }], stop_reason: 'end_turn' }; }, ai);
  await clearWrites(page);
  await page.evaluate(() => window.regenerateDailyCheck());
  await page.waitForTimeout(500);
  const req = await page.evaluate(() => (window.__TEST_AI_CALLS__ || []).find(c => c.name === 'anthropicProxy')?.data);
  const saved = (await writes(page, `dailyCheck/${TODAY}`)).filter(w => w.data?.status).pop()?.data;
  return { page, req, suggestion: saved?.planSuggestion };
}

(async () => {
  const browser = await chromium.launch();
  const zk = (ex, extra) => ({ typ: 'zirkel', runden: 2, pauseSec: 60, prepSec: 0, sideSwitchSec: 5, uebungen: ex, notiz: 'ZK', ...(extra || {}) });

  { // Vorschlag liefert das Gewicht mit
    const { page, req, suggestion } = await generate(browser, ZIRKEL, zk([EX('custom_curls', { gewichtKg: 12 }), EX('custom_press', { gewichtKg: 7.5 }), EX('pushups')]));
    const plan = JSON.parse(req.messages[0].content).plan_heute[0];
    check('Prompt beschreibt gewichtKg (Zirkel + Kraft)', req.system.includes('perSide, gewichtKg?}') && req.system.includes('pauseSec, gewichtKg?, notiz}') && req.system.includes('gib es unverändert mit'));
    check('plan_heute enthält gewichtKg nur wo vorhanden', JSON.stringify(kgs(plan)) === '[12,7.5,"-"]', plan.uebungen);
    check('Vorschlag mit kg -> gespeicherter Payload behält kg', JSON.stringify(kgs(suggestion?.unit)) === '[12,7.5,"-"]', kgs(suggestion?.unit));
    const u = await adopt(page);
    check('Übernehmen: Planversion mit gewichtKg', u?.runden === 2 && JSON.stringify(kgs(u)) === '[12,7.5,"-"]', u);
    await page.close();
  }
  { // Vorschlag ohne Gewicht (andere Reihenfolge, neue Uebung)
    const { page, suggestion } = await generate(browser, ZIRKEL, zk([EX('custom_press'), EX('custom_neu'), EX('custom_curls')]));
    check('Vorschlag ohne kg -> Originalgewicht je Übung ergänzt, neue Übung ohne', JSON.stringify(kgs(suggestion?.unit)) === '[7.5,"-",12]', suggestion?.unit?.uebungen);
    await showPlan(page);
    const txt = await page.evaluate(() => document.getElementById('training-plan-container').textContent);
    check('Vorschlagszeile zeigt die Gewichte', txt.includes('7,5 kg') && txt.includes('12 kg'));
    const u = await adopt(page);
    check('Übernehmen: Gewichte erhalten', JSON.stringify(kgs(u)) === '[7.5,"-",12]', u?.uebungen);
    check('Nach Übernahme Vorschlagszeile weg', !(await page.evaluate(() => document.getElementById('training-plan-container').innerText)).includes('In Plan übernehmen'));
    await page.close();
  }
  { // Reine Gewichtsaenderung ist eine echte Aenderung
    const { page, suggestion } = await generate(browser, ZIRKEL, { ...zk([EX('custom_curls', { gewichtKg: 9 }), EX('custom_press'), EX('pushups')]), runden: 3 });
    check('Nur anderes Gewicht -> Vorschlag bleibt, neues Gewicht gilt', JSON.stringify(kgs(suggestion?.unit)) === '[9,7.5,"-"]', suggestion);
    await page.close();
  }
  { // Identisch bis auf fehlende kg -> weiterhin wertlos, verworfen (Verhalten wie vor 060a)
    const { page, suggestion } = await generate(browser, ZIRKEL, { ...zk([EX('custom_curls'), EX('custom_press'), EX('pushups')]), runden: 3 });
    check('Unveränderter Zirkel ohne kg im Vorschlag -> verworfen', suggestion === null, suggestion);
    await page.close();
  }
  { // Gleiche Uebung zweimal: Zuordnung der Reihe nach; andere Variante = andere Uebung
    const orig = { ...ZIRKEL, uebungen: [EX('custom_curls', { gewichtKg: 8 }), EX('custom_curls', { gewichtKg: 10 })] };
    const { page, suggestion } = await generate(browser, orig, zk([EX('custom_curls'), EX('custom_curls'), EX('custom_curls'), EX('custom_curls', { variant: 'Hammer' })]));
    check('Doppelte Übung der Reihe nach, Variante ohne Original ohne kg', JSON.stringify(kgs(suggestion?.unit)) === '[8,10,10,"-"]', kgs(suggestion?.unit));
    await page.close();
  }
  { // Kraft-Einzeleinheit
    const { page, req, suggestion } = await generate(browser, KRAFT, { typ: 'pushups', sets: '10-10', pauseSec: 60, notiz: 'leichter' });
    check('plan_heute Kraft enthält gewichtKg', JSON.parse(req.messages[0].content).plan_heute[0].gewichtKg === 20);
    check('Kraft-Vorschlag ohne kg -> 20 kg ergänzt', suggestion?.unit?.gewichtKg === 20, suggestion?.unit);
    const u = await adopt(page);
    check('Übernehmen Kraft: sets neu, gewichtKg 20', u?.sets === '10-10' && u?.gewichtKg === 20, u);
    await page.close();
  }
  { // Anderer Uebungstyp bekommt kein fremdes Gewicht
    const { page, suggestion } = await generate(browser, KRAFT, { typ: 'custom_press', sets: '10-10', pauseSec: 60 });
    check('Andere Übung -> kein übernommenes Gewicht', !!suggestion && !('gewichtKg' in suggestion.unit), suggestion?.unit);
    await page.close();
  }
  { // Aelterer gespeicherter Vorschlag ohne gewichtKg: Uebernahme behaelt das Originalgewicht
    const stored = { originalUnitId: 'u_z', reason: 'Alt.', unit: { id: 'pu_s', ...zk([EX('custom_curls'), EX('custom_press'), EX('pushups')]), dauerMin: 5 } };
    const page = await start(browser, store(ZIRKEL, stored));
    const u = await adopt(page);
    check('Gespeicherter Vorschlag ohne kg -> Übernahme behält 12 / 7,5', u?.runden === 2 && JSON.stringify(kgs(u)) === '[12,7.5,"-"]', u);
    await page.close();
  }

  await browser.close();
  const all = errs.flat();
  check('keine unbekannten Konsolenfehler', all.length === 0, all);
  console.log(ok ? '\n060a: alle Prüfungen grün' : '\n060a: FEHLGESCHLAGEN');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
