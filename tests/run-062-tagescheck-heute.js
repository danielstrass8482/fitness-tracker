#!/usr/bin/env node
// 062 - Tagescheck-Payload: heute erfasste Einheiten + Uhrzeit, erledigt-Markierung in plan_heute,
// Makros der Vortage, Belastungs-Verhältnis, Schlafphasen/Bettzeit/Atemfrequenz (nur vorhandene Felder).
// KI gestubbt, Playwright gegen die echte index.html.
const { chromium } = require('playwright');
const { installHarness, TEST_UID } = require('./stubs/harness.js');

const FIXED = '2026-11-19T06:00:00.000Z'; // Do 19.11.2026 07:00 Berlin
const TODAY = '2026-11-19', MON = '2026-11-16';
const U = p => `users/${TEST_UID}/${p}`;
const SETTINGS = { height: 180, age: 35, gender: 'male', weight: 80, tdee: 2700 };
const LAUF = { id: 'u_lauf', typ: 'laufen', typLabel: '', variant: '', distanzKm: 10, dauerMin: 60, sets: null, pauseSec: null, notiz: 'Long Run' };
const log = (id, date, kcal, p, c, f) => ({ id, data: { id, name: 'T' + id, foodId: 'f' + id, date, datum: date, meal: 'Mittags', amount: 100, kcal, protein: p, carbs: c, fat: f, time: '12:00' } });
const AI = { content: [{ type: 'text', text: JSON.stringify({ status: 'gruen', headline: 'Gut', actions: ['Essen.'], reason: 'Test.', confidence: 'mittel', flags: { illness: false, alcohol: false }, planSuggestion: null }) }], stop_reason: 'end_turn' };

let ok = true;
const check = (n, c, d) => { console.log(`${c ? 'OK  ' : 'FAIL'} ${n}` + (d !== undefined ? ` (${JSON.stringify(d)})` : '')); if (!c) ok = false; };

function store({ trainings, oura }) {
  const e = [];
  const s = {
    [U('settings')]: [{ id: 'main', data: SETTINGS }],
    [U('trainingplans')]: [{ id: MON, data: { datum: MON, mo: e, di: e, mi: e, do: [LAUF], fr: e, sa: e, so: e } }],
    [U('oura_daily')]: oura || [],
    [U('logEntries')]: [log('a', '2026-11-18', 2200, 120, 250, 70), log('b', '2026-11-17', 1900, 100, 200, 60)],
  };
  if (trainings) s[U('entries')] = trainings;
  return s;
}
async function payload(browser, st) {
  const page = await browser.newPage();
  await page.addInitScript(() => { window.__TEST_AI_RESPONSE__ = null; });
  await installHarness(page, { fixedTimeIso: FIXED, store: st });
  await page.evaluate(r => { window.__TEST_AI_RESPONSE__ = r; }, AI);
  await page.evaluate(() => window.regenerateDailyCheck());
  await page.waitForTimeout(500);
  const req = await page.evaluate(() => (window.__TEST_AI_CALLS__ || []).find(c => c.name === 'anthropicProxy')?.data);
  return { page, req, p: JSON.parse(req.messages[0].content) };
}
const RUN = (id, datum, extra) => ({ id, data: { id, datum, typ: 'laufen', distanz: 8, zeit: '00:50:00', kalorien: 600, ...(extra || {}) } });
const OURA = (d, extra) => ({ id: d, data: { date: d, sleepDurationSec: 7.5 * 3600, sleepScore: 80, readinessScore: 78, hrvAvg: 50, restingHr: 52, tempDeviation: 0.1, ...(extra || {}) } });

(async () => {
  const browser = await chromium.launch();
  { // (a) Morgen, Lauf geplant, nicht erledigt; Oura ohne Phasenfelder
    const { page, req, p } = await payload(browser, store({ trainings: [RUN('r1', '2026-11-18'), RUN('r2', '2026-11-10')], oura: [OURA(TODAY)] }));
    check('a: uhrzeit_jetzt 07:00', p.uhrzeit_jetzt === '07:00', p.uhrzeit_jetzt);
    check('a: heute_erfasst leer', Array.isArray(p.heute_erfasst) && p.heute_erfasst.length === 0, p.heute_erfasst);
    check('a: plan_heute erledigt=false', p.plan_heute[0]?.erledigt === false, p.plan_heute);
    check('a: makro_prognose aktiv', p.makro_prognose.aktiv === true);
    check('c: fehlende Oura-Phasenfelder -> null', p.letzte_nacht.tiefschlaf_std === null && p.letzte_nacht.bettzeit_beginn === null && p.letzte_nacht.atemfrequenz_pro_min === null && p.letzte_nacht.schlaf_effizienz_prozent === null, p.letzte_nacht);
    check('c: Atem-Baseline vorhanden, leer', p.baselines.atemfrequenz.baseline_28t === null);
    const n = p.ernaehrung_letzte_3_tage.find(x => x.datum === '2026-11-18');
    check('3: Makros Ist + Ziel', n && n.protein_g === 120 && n.kohlenhydrate_g === 250 && n.fett_g === 70 && n.protein_ziel_g > 0 && n.kohlenhydrate_ziel_g >= 0 && n.fett_ziel_g > 0, n);
    check('4: belastung 7d = Lauf gestern, Verhältnis gesetzt', p.belastung.aktivitaets_kcal_letzte_7_tage > 0 && p.belastung.verhaeltnis_7_zu_28 > 0 && /KEINE Garmin/.test(p.belastung.hinweis), p.belastung);
    check('2: System-Prompt kennt erledigt', req.system.includes('erledigt=true') && req.system.includes('uhrzeit_jetzt'));
    await page.close();
  }
  { // (b) Lauf heute erfasst; volle Oura-Felder
    const full = { deepSleepSec: 5400, remSleepSec: 6300, lightSleepSec: 14400, awakeSec: 1800, sleepEfficiency: 91, respiratoryRate: 14.6, sleepLatencySec: 600, bedtimeStart: '2026-11-18T23:12:00+01:00' };
    const { page, p } = await payload(browser, store({ trainings: [RUN('r3', TODAY, { garminTime: '06:15:00' })], oura: [OURA(TODAY, full), OURA('2026-11-18', { respiratoryRate: 14, sleepScore: 80, readinessScore: 70 })] }));
    check('b: heute_erfasst enthält Lauf mit Startzeit', p.heute_erfasst.length === 1 && p.heute_erfasst[0].typ === 'laufen' && p.heute_erfasst[0].startzeit === '06:15', p.heute_erfasst);
    check('b: plan_heute erledigt=true', p.plan_heute[0]?.erledigt === true, p.plan_heute);
    check('b: makro_prognose konsistent (keine offene Einheit)', p.makro_prognose.aktiv === false, p.makro_prognose);
    const l = p.letzte_nacht;
    check('5: Phasen/Bettzeit/Atem', l.tiefschlaf_std === 1.5 && l.remschlaf_std === 1.75 && l.leichtschlaf_std === 4 && l.wachzeit_min === 30 && l.schlaf_effizienz_prozent === 91 && l.bettzeit_beginn === '23:12' && l.atemfrequenz_pro_min === 14.6 && l.einschlafzeit_min === 10, l);
    check('5: Atem-Baseline 14', p.baselines.atemfrequenz.baseline_28t === 14, p.baselines.atemfrequenz);
    await page.close();
  }
  { // (d) NB1: Fragment-Nacht (kein sleepScore/readinessScore, 840 s) mit allen Phasenfeldern
    const stages = { deepSleepSec: 72, remSleepSec: 0, lightSleepSec: 792, awakeSec: 120, sleepEfficiency: 88, respiratoryRate: 15.2, sleepLatencySec: 600, bedtimeStart: '2026-11-18T23:12:00+01:00' };
    const frag = OURA(TODAY, { ...stages, sleepDurationSec: 840, sleepScore: null, readinessScore: null });
    const { page, p } = await payload(browser, store({ oura: [frag, OURA('2026-11-18', { respiratoryRate: 14 })] }));
    const l = p.letzte_nacht;
    const keys = ['schlafdauer_std', 'tiefschlaf_std', 'remschlaf_std', 'leichtschlaf_std', 'wachzeit_min', 'schlaf_effizienz_prozent', 'einschlafzeit_min', 'bettzeit_beginn', 'atemfrequenz_pro_min'];
    check('d: Fragment -> Schlaf-/Morgenfelder null', keys.every(k => l[k] === null), l);
    check('d: Atem-Abweichung null, Baseline bleibt', p.baselines.atemfrequenz.abweichung_heute === null && p.baselines.atemfrequenz.baseline_28t === 14, p.baselines.atemfrequenz);
    check('d: Bestandsfelder unverändert', l.hrv_ms === 50 && l.ruhepuls_bpm === 52 && l.temperaturabweichung_c === 0.1, l);
    await page.close();
  }
  await browser.close();
  console.log(ok ? '\n062: alle Prüfungen grün' : '\n062: FEHLGESCHLAGEN');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
