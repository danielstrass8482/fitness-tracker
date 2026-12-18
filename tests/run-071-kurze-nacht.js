#!/usr/bin/env node
// 071 - Tagescheck: kurze Nacht aus Oura-Fallback (sleepSource 'fallback_sleep') wird übernommen und als
// Quelle (letzte_nacht.schlaf_quelle) an die KI gegeben; long_sleep-Nacht unverändert mit Quelle 'long_sleep';
// Oura-Karte zeigt die kurze Nacht. KI gestubbt, Playwright gegen die echte index.html, synthetische Daten.
const { chromium } = require('playwright');
const { installHarness, TEST_UID } = require('./stubs/harness.js');

const FIXED = '2026-12-18T09:30:00.000Z'; // Fr 18.12.2026 10:30 Berlin
const TODAY = '2026-12-18';
const U = p => `users/${TEST_UID}/${p}`;
const SETTINGS = { height: 180, age: 35, gender: 'male', weight: 80, tdee: 2700 };
const AI = { content: [{ type: 'text', text: JSON.stringify({ status: 'gelb', headline: 'Kurze Nacht', actions: ['Ruhig.'], reason: 'Test.', confidence: 'mittel', flags: { illness: false, alcohol: false }, planSuggestion: null }) }], stop_reason: 'end_turn' };

let ok = true;
const check = (n, c, d) => { console.log(`${c ? 'OK  ' : 'FAIL'} ${n}` + (d !== undefined ? ` (${JSON.stringify(d)})` : '')); if (!c) ok = false; };
const OURA = (d, extra) => ({ id: d, data: { date: d, sleepDurationSec: 7 * 3600, sleepScore: 75, readinessScore: 78, hrvAvg: 45, restingHr: 49, tempDeviation: 0.1, ouraComplete: true, ...(extra || {}) } });
const SHORT = OURA(TODAY, { sleepDurationSec: 8100, sleepScore: 53, readinessScore: 59, hrvAvg: 24, restingHr: 63, tempDeviation: 0.16, deepSleepSec: 1950, remSleepSec: 750, lightSleepSec: 5400, awakeSec: 2820, sleepEfficiency: 74, bedtimeStart: '2026-12-17T23:37:59.000+01:00', bedtimeEnd: '2026-12-18T02:39:59.000+01:00', sleepSource: 'fallback_sleep' });

async function payload(browser, oura) {
  const page = await browser.newPage();
  await page.addInitScript(() => { window.__TEST_AI_RESPONSE__ = null; });
  await installHarness(page, { fixedTimeIso: FIXED, store: { [U('settings')]: [{ id: 'main', data: SETTINGS }], [U('integrations')]: [{ id: 'oura', data: { connected: true, lastSyncAt: null } }], [U('oura_daily')]: oura } });
  await page.evaluate(r => { window.__TEST_AI_RESPONSE__ = r; }, AI);
  await page.evaluate(() => window.regenerateDailyCheck());
  await page.waitForTimeout(500);
  const req = await page.evaluate(() => (window.__TEST_AI_CALLS__ || []).find(c => c.name === 'anthropicProxy')?.data);
  return { page, req, p: JSON.parse(req.messages[0].content) };
}

(async () => {
  const browser = await chromium.launch();
  { // (a) kurze Nacht 2:15 h aus Fallback, mit Score -> Werte übernommen, Quelle markiert
    const { page, req, p } = await payload(browser, [SHORT, OURA('2026-12-17', { sleepSource: 'long_sleep' }), OURA('2026-12-16')]);
    const l = p.letzte_nacht;
    check('a: schlafdauer 2.25 h (kein Fragment-Filter, Score vorhanden)', l.schlafdauer_std === 2.25, l.schlafdauer_std);
    check('a: HRV/Ruhepuls/Phasen übernommen', l.hrv_ms === 24 && l.ruhepuls_bpm === 63 && l.tiefschlaf_std === 0.54 && l.schlaf_effizienz_prozent === 74 && l.bettzeit_beginn === '23:37', l);
    check('a: schlaf_quelle fallback_sleep', l.schlaf_quelle === 'fallback_sleep', l.schlaf_quelle);
    check('a: System-Prompt erklärt fallback_sleep', req.system.includes('schlaf_quelle="fallback_sleep"'));
    await page.waitForSelector('#oura-daily-card .fo-rec__cell', { timeout: 10000 });
    const card = await page.$eval('#oura-daily-card', el => el.textContent.replace(/\s+/g, ' '));
    check('a: Oura-Karte zeigt 2:15 h', /2:15 h/.test(card), card.slice(0, 160));
    await page.close();
  }
  { // (b) normale Nacht -> Quelle long_sleep; Altbestand ohne Feld -> null
    const { page, p } = await payload(browser, [OURA(TODAY, { sleepSource: 'long_sleep' })]);
    check('b: long_sleep-Nacht unverändert 7 h, Quelle long_sleep', p.letzte_nacht.schlafdauer_std === 7 && p.letzte_nacht.schlaf_quelle === 'long_sleep', p.letzte_nacht);
    await page.close();
    const r2 = await payload(browser, [OURA(TODAY)]);
    check('b: Altbestand ohne sleepSource -> schlaf_quelle null', r2.p.letzte_nacht.schlaf_quelle === null && r2.p.letzte_nacht.schlafdauer_std === 7, r2.p.letzte_nacht);
    await r2.page.close();
  }
  await browser.close();
  console.log(ok ? '\n071: alle Prüfungen grün' : '\n071: FEHLGESCHLAGEN');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
