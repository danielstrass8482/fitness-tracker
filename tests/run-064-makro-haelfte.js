#!/usr/bin/env node
// 064 - Makromodell 'hybrid_064' (Daniel 09.12.2026 09:42): Protein unveraendert (150 g fix, mind. 1,8 g/kg),
// Fett = 33 % von base + 50 % von (daily + activity), KH = Rest; Kalorienziel unveraendert.
// Gilt ab 09.12.2026 (MACRO_064_VALID_FROM), Tage davor weiter 'hybrid_040a' (keine Rueckrechnung).
// Anzeige: KH "mind. X g" (floor 1.0, gruen ab Ziel), Fett-Hinweis ueber 40 %. Synthetische Daten, Writes geblockt.
const { chromium } = require('playwright');
const { installHarness, TEST_UID } = require('./stubs/harness.js');

const FIXED_TIME_ISO = '2026-12-09T17:00:00.000Z'; // Mi 09.12.2026 18:00 Europe/Berlin
const TODAY = '2026-12-09';
const MONDAY = '2026-12-07';
const W = 75.4;
const BASE_SETTINGS = { height: 180, age: 35, gender: 'male', weight: W, tdee: 2700 };
const U = p => `users/${TEST_UID}/${p}`;
const LAUF = { id: 'u_lauf', typ: 'laufen', typLabel: '', variant: '', distanzKm: 12.51, dauerMin: null, sets: null, pauseSec: null, notiz: 'Long Run' };

let ok = true;
function check(name, cond, detail) {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}` + (detail !== undefined ? ` (${JSON.stringify(detail)})` : ''));
  if (!cond) ok = false;
}
// Referenzmodell 064 (unabhaengig von index.html)
function ref(b, d, a, w) {
  const P = Math.round(Math.max(150, 1.8 * w));
  const F = Math.round((0.33 * b + 0.5 * (d + a)) / 9);
  const C = Math.max(0, Math.round((b + d + a - 4 * P - 9 * F) / 4));
  return { protein: P, fat: F, carbs: C, proteinFloorApplied: 1.8 * w > 150 };
}
const log = (id, date, kcal, fat, carbs, protein) => ({ id, data: { id, name: 'Test ' + id, foodId: 'f_' + id, date, datum: date, meal: 'Mittags', amount: 100, kcal, protein: protein || 0, carbs: carbs || 0, fat, time: '12:00' } });
function store({ plan, entries, logEntries } = {}) {
  const e = [];
  const s = {
    [U('settings')]: [{ id: 'main', data: BASE_SETTINGS }],
    [U('trainingplans')]: [{ id: MONDAY, data: { datum: MONDAY, mo: e, di: e, mi: plan || e, do: e, fr: e, sa: e, so: e } }],
  };
  if (entries) s[U('entries')] = entries;
  if (logEntries) s[U('logEntries')] = logEntries;
  return s;
}
async function start(browser, st) {
  const page = await browser.newPage();
  await page.addInitScript(() => { window.__TEST_AI_RESPONSE__ = null; });
  const h = await installHarness(page, { fixedTimeIso: FIXED_TIME_ISO, store: st });
  return { page, h };
}
const ui = page => page.evaluate(() => {
  const kd = document.querySelector('[data-kpi-diff="kh"]');
  const vals = [...document.querySelectorAll('#diary-macro-line .fo-macro__value')];
  return {
    kh: document.getElementById('daily-carbs-goal').textContent,
    fett: document.getElementById('daily-fat-goal').textContent,
    p: document.getElementById('daily-protein-goal').textContent,
    khDiff: kd ? { text: kd.textContent.trim(), ok: kd.classList.contains('is-ok'), bad: kd.classList.contains('is-bad') } : null,
    khBar: (() => { const b = document.getElementById('bar-carbs').parentElement; return { ok: b.classList.contains('is-ok'), bad: b.classList.contains('is-bad') }; })(),
    makro: document.getElementById('diary-macro-line').textContent.replace(/\s+/g, ' ').trim(),
    khRow: vals[1] ? { text: vals[1].textContent.replace(/\s+/g, ' ').trim(), ok: vals[1].classList.contains('is-ok'), bad: vals[1].classList.contains('is-bad') } : null,
    fatHint: (() => { const e = document.getElementById('diary-fat-hint'); return { display: e.style.display, text: e.textContent }; })(),
  };
});
const de = n => n.toLocaleString('de-DE');
const state = (page, d = TODAY) => page.evaluate((d) => ({ m: window.calcMacroGoals(d), g: window.calcHistoricalKcalGoal(d), open: window.plannedOpenUnitsKcal(d) }), d);
const snapsFor = (page, d) => page.evaluate((d) => window.__TEST_WRITES__.filter(w => w.path.endsWith('/dailySnapshots/' + d)).map(w => w.data), d);
const AI_OK = { content: [{ type: 'text', text: JSON.stringify({ status: 'gruen', headline: 'ok', actions: ['x'], reason: 'y', confidence: 'mittel', flags: { illness: false, alcohol: false }, planSuggestion: null }) }], stop_reason: 'end_turn' };
async function dailyCheckCall(page) {
  await page.evaluate((r) => { window.__TEST_AI_RESPONSE__ = r; }, AI_OK);
  await page.evaluate(({ p, d }) => { window.__TEST_STORE__[p] = [{ id: d, data: { date: d, sleepDurationSec: 25200, sleepScore: 80, readinessScore: 78 } }]; }, { p: U('oura_daily'), d: TODAY });
  await page.evaluate(() => window.retryLoadAfterError());
  await page.waitForTimeout(400);
  await page.evaluate(() => { window.setSubjectiveStatus('fit'); window.saveSubjectiveStatusPending(); });
  await page.waitForTimeout(500);
  const calls = await page.evaluate(() => (window.__TEST_AI_CALLS__ || []).filter(c => c.name === 'anthropicProxy'));
  return calls[0] ? { payload: JSON.parse(calls[0].data.messages?.[0]?.content || '{}'), system: calls[0].data.system || '' } : null;
}

async function main() {
  const browser = await chromium.launch();

  // (1) Kontrollwerte aus der Spezifikation (macroSplit, Standardmodell = hybrid_064)
  {
    const { page, h } = await start(browser, store());
    const cases = [
      { name: '08.12.2026', b: 2286, d: 732, a: 1009, total: 4027, F: 180.5, C: 450.5 },
      { name: '24.11.2026', b: 2290, d: 446, a: 1049, total: 3785, F: 167.0, C: 420.5 },
      { name: '26.11.2026 (Ruhetag)', b: 2288, d: 433, a: 0, total: 2721, F: 107.9, C: 287.4 },
    ];
    const res = await page.evaluate(({ cs, W }) => cs.map(c => ({ ...c, r: window.macroSplit({ baseKcal: c.b, dailyKcal: c.d, activityKcal: c.a, weight: W }) })), { cs: cases, W });
    for (const c of res) {
      const sum = 4 * c.r.protein + 9 * c.r.fat + 4 * c.r.carbs;
      console.log(`     ${c.name}: total ${c.total} -> P ${c.r.protein} / F ${c.r.fat} / KH ${c.r.carbs} (Summe ${sum}, Abw. ${sum - c.total})`);
      check(`${c.name}: P 150 / F ${c.F} / KH ${c.C} (±1 g), Summe ±2 kcal, b+d+a = total`, c.b + c.d + c.a === c.total && c.r.protein === 150 && Math.abs(c.r.fat - c.F) <= 1 && Math.abs(c.r.carbs - c.C) <= 1 && Math.abs(sum - c.total) <= 2, c.r);
    }
    // Ruhetag mit daily 0: Fett nur 33 % der Basis
    const rest = await page.evaluate((W) => window.macroSplit({ baseKcal: 2300, dailyKcal: 0, activityKcal: 0, weight: W }), W);
    check('Ruhetag daily 0 / activity 0 (Basis 2.300): F = round(0,33·2300/9) = 84, KH = 236', rest.protein === 150 && rest.fat === 84 && rest.carbs === 236, rest);
    // Gewichts-Untergrenze: 90 kg -> 1,8·90 = 162 g > 150 g; KH um 12 g kleiner, Fett gleich
    const fl = await page.evaluate(() => [window.macroSplit({ baseKcal: 2286, dailyKcal: 732, activityKcal: 1009, weight: 90 }), window.macroSplit({ baseKcal: 2286, dailyKcal: 732, activityKcal: 1009, weight: 75.4 })]);
    check('90 kg: P 162 (Untergrenze), Fett gleich, KH 12 g kleiner', fl[0].protein === 162 && fl[0].proteinFloorApplied && fl[0].fat === fl[1].fat && fl[0].carbs === fl[1].carbs - 12, fl);
    // Prognose-Split: 900 kcal geplanter Lauf als Aktivitaet -> +50 g Fett, +112,5 g KH
    const fc = await page.evaluate((W) => [window.macroSplit({ baseKcal: 2286, dailyKcal: 732, activityKcal: 1009, weight: W }), window.macroSplit({ baseKcal: 2286, dailyKcal: 732, activityKcal: 1009 + 900, weight: W })], W);
    const dF = fc[1].fat - fc[0].fat, dC = fc[1].carbs - fc[0].carbs;
    console.log(`     Prognose +900 kcal: Fett +${dF} g, KH +${dC} g`);
    check('Prognose +900 kcal: Fett +50 g, KH +112,5 g (±1 g), Protein gleich', dF === 50 && Math.abs(dC - 112.5) <= 1 && fc[1].protein === fc[0].protein, { dF, dC });
    // 1.000 Zufallsfaelle: Summe und Referenz
    let seed = 64; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const cs = Array.from({ length: 1000 }, () => [1800 + Math.round(rnd() * 800), Math.round(rnd() * 900), Math.round(rnd() * 1500)]);
    const rr = await page.evaluate(({ cs, W }) => cs.map(([b, d, a]) => ({ b, d, a, ...window.macroSplit({ baseKcal: b, dailyKcal: d, activityKcal: a, weight: W }) })), { cs, W });
    const devs = rr.map(x => 4 * x.protein + 9 * x.fat + 4 * x.carbs - (x.b + x.d + x.a));
    check('1.000 Faelle: |4P+9F+4C − G| <= 2 kcal', devs.every(v => Math.abs(v) <= 2), [Math.min(...devs), Math.max(...devs)]);
    check('1.000 Faelle: macroSplit = Referenzformel 064', rr.every(x => { const q = ref(x.b, x.d, x.a, W); return q.protein === x.protein && q.fat === x.fat && q.carbs === x.carbs; }));
    // Modellwahl nach Datum ueber calcMacroGoals (calcHistoricalKcalGoal gestubbt mit den Werten vom 08.12.)
    const byDate = await page.evaluate(() => {
      const orig = window.calcHistoricalKcalGoal;
      window.calcHistoricalKcalGoal = () => ({ base: 2286, activity: 1009, daily: 732, total: 4027 });
      try { return ['2026-12-08', '2026-12-09', '2026-12-10'].map(d => { const m = window.calcMacroGoals(d); return { d, model: m.model, fat: m.fat, carbs: m.carbs }; }); }
      finally { window.calcHistoricalKcalGoal = orig; }
    });
    console.log('     Modell je Datum:', JSON.stringify(byDate));
    check('08.12. (vor Release) -> hybrid_040a (F 144 / KH 533, wie bisher)', byDate[0].model === 'hybrid_040a' && byDate[0].fat === Math.round((0.33 * 3018 + 0.3 * 1009) / 9) && byDate[0].carbs === Math.round((4027 - 600 - 9 * byDate[0].fat) / 4), byDate[0]);
    check('09.12. (Release-Tag) und 10.12. -> hybrid_064 (F 181 / KH 450)', byDate[1].model === 'hybrid_064' && byDate[1].fat === 181 && byDate[1].carbs === 450 && byDate[2].model === 'hybrid_064', byDate.slice(1));
    const st = await page.evaluate(() => ['settings-carbs', 'settings-fat'].map(id => document.getElementById(id).textContent));
    check('Einstellungen: "Rest (Mindestziel)" / "33 % der Basis + 50 % von Schritten und Aktivität"', st[0] === 'Rest (Mindestziel)' && st[1] === '33 % der Basis + 50 % von Schritten und Aktivität', st);
    check('Konsole sauber', h.consoleErrors.length === 0, h.consoleErrors.slice(0, 3));
    await page.close();
  }

  // (2) Heute KH unter Ziel -> rot; Anzeige "mind."; Snapshot hybrid_064
  {
    const { page, h } = await start(browser, store({ logEntries: [log('a', TODAY, 1500, 40, 100, 120)] }));
    await page.evaluate(() => window.switchTab('ernaehrung')); await page.waitForTimeout(200);
    const { m, g } = await state(page);
    const r = ref(g.base, g.daily, g.activity, W);
    console.log(`     Heute: Ziel ${g.total} (base ${g.base} / daily ${g.daily} / activity ${g.activity}) -> P ${m.protein} / F ${m.fat} / KH ${m.carbs}, Modell ${m.model}`);
    check('Heute: calcMacroGoals = Referenz 064 auf calcHistoricalKcalGoal, model hybrid_064', m.model === 'hybrid_064' && m.protein === r.protein && m.fat === r.fat && m.carbs === r.carbs, [m, r]);
    const u = await ui(page);
    check('Kachel: "mind. X g Kohlenhydrate"; Protein/Fett unveraendert "Ziel X g …"', u.kh === `mind. ${de(m.carbs)} g Kohlenhydrate` && u.p === `Ziel ${de(m.protein)} g Protein` && u.fett === `Ziel ${de(m.fat)} g Fett`, u);
    check('Tagebuch-Zeile: KH "100 / mind. X g", rot', u.khRow && u.khRow.text === `100 / mind. ${de(m.carbs)} g` && u.khRow.bad, u.khRow);
    check('Kachel KH unter Ziel: Differenz rot, Balken rot', u.khDiff && u.khDiff.bad && u.khBar.bad, [u.khDiff, u.khBar]);
    if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/064-kh-unter-ziel-tagebuch.png' });
    const snaps = await snapsFor(page, TODAY);
    const last = snaps[snaps.length - 1];
    check('Snapshot heute: makro_modell hybrid_064, goal_* = Ziele', last && last.makro_modell === 'hybrid_064' && last.goal_protein_g === m.protein && last.goal_fat_g === m.fat && last.goal_carbs_g === m.carbs, last && { makro_modell: last.makro_modell, p: last.goal_protein_g, f: last.goal_fat_g, c: last.goal_carbs_g });
    check('Konsole sauber', h.consoleErrors.length === 0, h.consoleErrors.slice(0, 3));
    await page.close();
  }

  // (3) Heute KH genau am Ziel und weit darueber -> gruen, kein Warnhinweis
  {
    for (const variant of ['gleich', 'drueber']) {
      const probe = await start(browser, store());
      const { m } = await state(probe.page);
      await probe.page.close();
      const carbs = variant === 'gleich' ? m.carbs : m.carbs + 200;
      const { page } = await start(browser, store({ logEntries: [log('b', TODAY, 2400, 60, carbs, 150)] }));
      await page.evaluate(() => window.switchTab('ernaehrung')); await page.waitForTimeout(200);
      const u = await ui(page);
      check(`KH ${variant} Ziel (${carbs} g / mind. ${m.carbs} g): Tagebuch gruen, Kachel-Differenz gruen, Balken gruen`, u.khRow && u.khRow.ok && !u.khRow.bad && u.khDiff.ok && u.khBar.ok && u.khRow.text === `${de(carbs)} / mind. ${de(m.carbs)} g`, [u.khRow, u.khDiff, u.khBar]);
      if (variant === 'drueber' && process.env.SHOT_DIR) {
        await page.screenshot({ path: process.env.SHOT_DIR + '/064-kh-ueber-ziel-tagebuch.png' });
        await page.evaluate(() => window.switchTab('uebersicht')); await page.waitForTimeout(300);
        await page.screenshot({ path: process.env.SHOT_DIR + '/064-kh-ueber-ziel-uebersicht.png' });
      }
      await page.close();
    }
  }

  // (4) Prognose mit geplantem Lauf: KH-Label "mit geplantem Lauf mind. ~X g (Prognose)", Split 50/50
  {
    const { page, h } = await start(browser, store({ plan: [LAUF] }));
    const { m, g, open } = await state(page);
    const fr = ref(g.base, g.daily, g.activity + open.kcal, W);
    check('Prognose: forecast = Referenz 064 mit offener Einheit als Aktivitaet', m.forecast && open.kcal > 0 && m.forecast.fat === fr.fat && m.forecast.carbs === fr.carbs && m.forecast.protein === fr.protein, [m.forecast, fr, open.kcal]);
    const dF = 9 * (m.forecast.fat - m.fat), dC = 4 * (m.forecast.carbs - m.carbs);
    check(`Prognose: ${open.kcal} kcal ~50 % Fett / ~50 % KH (je ±9 kcal)`, Math.abs(dF - 0.5 * open.kcal) <= 9 && Math.abs(dC - 0.5 * open.kcal) <= 9, { dF, dC });
    const u = await ui(page);
    check('Prognose: KH-Kachel "mind. X g Kohlenhydrate · mit geplantem Lauf mind. ~Y g (Prognose)"', u.kh === `mind. ${de(m.carbs)} g Kohlenhydrate · mit geplantem Lauf mind. ~${de(m.forecast.carbs)} g (Prognose)`, u.kh);
    check('Prognose: Fett-Kachel ohne "mind."', u.fett === `Ziel ${de(m.fat)} g Fett · mit geplantem Lauf ~${de(m.forecast.fat)} g (Prognose)`, u.fett);
    check('Prognose: Tagebuch KH-Hinweis mit "mind. ~"', u.makro.includes(`mit geplantem Lauf mind. ~${de(m.forecast.carbs)} g (Prognose)`), u.makro);
    if (process.env.SHOT_DIR) {
      await page.evaluate(() => window.switchTab('uebersicht')); await page.waitForTimeout(300);
      await page.screenshot({ path: process.env.SHOT_DIR + '/064-prognose-uebersicht.png' });
    }
    const snaps = await snapsFor(page, TODAY);
    const last = snaps[snaps.length - 1];
    check('Prognose: Snapshot forecast-Felder = 064-Prognose', last && last.makro_modell === 'hybrid_064' && last.goal_carbs_forecast_g === fr.carbs && last.goal_fat_forecast_g === fr.fat, last && { c: last.goal_carbs_forecast_g, f: last.goal_fat_forecast_g });
    const dc = await dailyCheckCall(page);
    const p = dc ? dc.payload : {};
    check('Tagescheck: makroziele_heute = 064-Ziele, Hinweis nennt hybrid_064, 50 %, MINDESTZIEL', p.makroziele_heute && p.makroziele_heute.fett_g === m.fat && p.makroziele_heute.kohlenhydrate_g === m.carbs && /hybrid_064/.test(p.makroziele_heute.hinweis) && /50 %/.test(p.makroziele_heute.hinweis) && /MINDESTZIEL/.test(p.makroziele_heute.hinweis), p.makroziele_heute);
    check('Tagescheck: makro_prognose 064, Hinweis 50 % Fett + Mindestziel', p.makro_prognose && p.makro_prognose.aktiv && p.makro_prognose.kohlenhydrate_g === fr.carbs && /50 % Fett/.test(p.makro_prognose.hinweis) && /Mindestziel/.test(p.makro_prognose.hinweis), p.makro_prognose);
    check('Tagescheck: System-Prompt nennt Kohlenhydrate als Mindestziel', dc && /Kohlenhydrate sind ein Mindestziel/.test(dc.system) && /Mindestmenge laut Prognose/.test(dc.system), null);
    check('Konsole sauber', h.consoleErrors.length === 0, h.consoleErrors.slice(0, 3));
    await page.close();
  }

  // (5) Fett-Hinweis: heute 39 % -> keiner; 41 % -> "(über 40 %)"; Vortag 38 % -> keiner
  {
    const { page } = await start(browser, store({ logEntries: [log('c', TODAY, 2400, Math.round(0.39 * 2400 / 9 * 10) / 10), log('d', '2026-12-08', 2000, Math.round(0.38 * 2000 / 9 * 10) / 10)] }));
    await page.evaluate(() => window.switchTab('ernaehrung')); await page.waitForTimeout(200);
    const t = await ui(page);
    check('heute Fett 39 % -> kein Hinweis', t.fatHint.display === 'none', t.fatHint);
    await page.evaluate(() => window.changeDate(-1)); await page.waitForTimeout(250);
    const y = await ui(page);
    check('Vortag Fett 38 % (früher > 35 % = Hinweis) -> kein Hinweis', y.fatHint.display === 'none', y.fatHint);
    await page.close();
  }
  {
    const { page } = await start(browser, store({ logEntries: [log('e', TODAY, 2400, Math.round(0.41 * 2400 / 9 * 10) / 10)] }));
    await page.evaluate(() => window.switchTab('ernaehrung')); await page.waitForTimeout(200);
    const t = await ui(page);
    check('heute Fett 41 % -> "Fettanteil heute 41 % (über 40 %)"', t.fatHint.display === 'block' && t.fatHint.text === 'Fettanteil heute 41 % (über 40 %)', t.fatHint);
    if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/064-fetthinweis-heute.png' });
    await page.close();
  }

  // (6) Keine Rueckrechnung: "Tageswerte neu berechnen (letzte 30 Tage)" schreibt Tage vor 09.12. mit hybrid_040a
  {
    const { page } = await start(browser, store());
    await page.evaluate(() => { window.__TEST_WRITES__.length = 0; });
    await page.evaluate(() => window.recalcLast30DailySnapshots());
    await page.waitForTimeout(500);
    const w = await page.evaluate(() => window.__TEST_WRITES__.filter(x => /dailySnapshots\//.test(x.path)).map(x => ({ d: x.path.split('/').pop(), m: x.data.makro_modell })));
    const bad = w.filter(x => x.d < TODAY && x.m !== 'hybrid_040a');
    check(`Neuberechnung 30 Tage: ${w.length} Writes, alle Tage < ${TODAY} mit hybrid_040a`, w.length === 30 && bad.length === 0, bad.slice(0, 3));
    await page.close();
  }

  await browser.close();
  if (!ok) { console.log('FAIL'); process.exit(1); }
  console.log('PASS');
}
main().catch(e => { console.error(e); process.exit(1); });
