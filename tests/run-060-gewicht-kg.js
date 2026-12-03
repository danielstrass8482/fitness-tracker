#!/usr/bin/env node
// 060 - Optionales Gewicht (kg) je Uebung: Einzeleintrag (Loggen-Formular), Plan-Kraft-Einheit +
// Plan-Zirkel-Uebung (Editor), Workout-Builder ("mit 12 kg"), Abhaken (Kraft + Zirkel, details[]),
// Live-Zirkel-Timer (Anzeige Planwert, details[].gewichtKg). Playwright gegen die ECHTE index.html,
// Auth/Firestore gestubbt (synthetische Daten), Viewport 360, Schreibzugriffe nur protokolliert.
// Leer = Feld fehlt; "12,5" -> 12.5; 0/negativ/Text -> deutscher Hinweis, kein Write; alte Eintraege
// ohne Feld unveraendert; Kalorien unveraendert (gleicher act_kcal_calc mit/ohne kg).
const { chromium } = require('playwright');
const { installHarness, TEST_UID } = require('./stubs/harness.js');

const FIXED = '2026-12-03T07:00:00.000Z'; // Do 03.12.2026 08:00 Berlin
const MON = '2026-11-30';
const U = p => `users/${TEST_UID}/${p}`;
const SETTINGS = { height: 180, age: 35, gender: 'male', weight: 80, tdee: 2700 };
const empty = { mo: [], di: [], mi: [], do: [], fr: [], sa: [], so: [] };
const KRAFT = { id: 'u_k', typ: 'pushups', typLabel: '', variant: '', distanzKm: null, dauerMin: null, sets: '12-12-12', pauseSec: 60, notiz: 'KRAFT' };
const ZIRKEL = { id: 'u_z', typ: 'zirkel', runden: 1, pauseSec: 0, prepSec: 0, sideSwitchSec: 5, notiz: 'ZK',
  uebungen: [{ typ: 'pushups', variant: '', mode: 'reps', holdSec: 0, wdh: 10, pauseSec: 0, perSide: false, gewichtKg: 12 }] };
const OLD = { id: 'old1', datum: '2026-12-01', typ: 'pushups', variant: 'regulaer', variantLabel: 'Regulär', sets: '10-10', notiz: 'alt 8kg', source: 'manual', timestamp: '2026-12-01T10:00:00' };
const store = plan => ({
  [U('settings')]: [{ id: 'main', data: SETTINGS }],
  [U('entries')]: [{ id: OLD.id, data: OLD }],
  [U('trainingplans')]: [{ id: MON, data: { datum: MON, ...empty, ...plan } }],
});

let ok = true;
const check = (n, c, d) => { console.log(`${c ? 'OK  ' : 'FAIL'} ${n}` + (d !== undefined ? ` (${JSON.stringify(d)})` : '')); if (!c) ok = false; };
const writes = async (page, part) => (await page.evaluate(() => window.__TEST_WRITES__ || [])).filter(w => w.path.includes(part));
const clearWrites = page => page.evaluate(() => { window.__TEST_WRITES__ = []; });
const toast = page => page.$eval('#toast', el => el.textContent.trim());
const HINT = 'Gewicht: bitte eine Zahl größer als 0 eingeben';
const shown = {};

async function logEntry(page, kg) {
  await page.evaluate(() => { window.switchTab('training'); });
  await page.click('button.sub-tab[data-subtab="training-log"]');
  await page.selectOption('#training-type', 'pushups');
  for (const i of [0, 1, 2]) await page.fill('#set-reps-' + i, '12');
  await page.fill('#training-gewicht', kg);
  await clearWrites(page);
  await page.evaluate(() => window.saveTrainingEntry());
  await page.waitForTimeout(100);
  return (await writes(page, '/entries/')).map(w => w.data);
}

(async () => {
  const browser = await chromium.launch();
  const errs = [];
  const newPage = async plan => {
    const page = await browser.newPage();
    await page.addInitScript(() => { window.__NATIVE__ = []; window.alert = m => window.__NATIVE__.push(m); window.confirm = m => { window.__NATIVE__.push(m); return false; }; });
    const h = await installHarness(page, { fixedTimeIso: FIXED, store: store(plan) });
    errs.push(h.consoleErrors);
    return page;
  };

  // ── 1. Einzeleintrag (Loggen-Formular) ──
  {
    const page = await newPage({});
    check('Formular: Feld "Gewicht (kg, optional)" vorhanden', (await page.textContent('label[for="training-gewicht"]')).trim() === 'Gewicht (kg, optional)');
    const w12 = await logEntry(page, '12');
    shown.log12 = w12[0];
    check('Bizeps-Beispiel: 12 kg -> payload gewichtKg 12 (Zahl)', w12.length === 1 && w12[0].gewichtKg === 12, w12[0]);
    const w0 = await logEntry(page, '');
    shown.logEmpty = w0[0];
    check('ohne kg -> Feld fehlt', w0.length === 1 && !('gewichtKg' in w0[0]), w0[0] && Object.keys(w0[0]));
    check('Kalorien unverändert (act_kcal_calc mit/ohne kg gleich)', w12[0].act_kcal_calc === w0[0].act_kcal_calc && w0[0].act_kcal_calc > 0, [w12[0].act_kcal_calc, w0[0].act_kcal_calc]);
    const w125 = await logEntry(page, '12,5');
    check('Dezimalkomma "12,5" -> 12.5', w125.length === 1 && w125[0].gewichtKg === 12.5, w125[0]?.gewichtKg);
    for (const bad of ['0', '-3', 'abc']) {
      const wb = await logEntry(page, bad);
      const t = await toast(page);
      check(`ungültig "${bad}" -> kein Write + Hinweis`, wb.length === 0 && t.includes(HINT), t);
    }
    // Anzeige in "Letzte Einträge"
    await page.fill('#training-gewicht', '');
    const rows = await page.$$eval('#training-history .fo-row', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
    check('Liste zeigt "· 12,5 kg" und "· 12 kg"', rows.some(r => r.includes('· 12,5 kg')) && rows.some(r => r.includes('· 12 kg')), rows.slice(0, 5));
    const oldRow = rows.find(r => r.includes('alt 8kg'));
    check('Alter Eintrag ohne Feld: keine kg-Angabe, sonst unverändert', !!oldRow && !(await page.$$eval('#training-history .fo-row', els => els.some(e => e.innerText.includes('alt 8kg') && e.querySelector('.training-gewicht')))), oldRow);
    // Bearbeiten: Wert vorbelegt, Leeren entfernt das Feld
    const id = w12[0].id;
    await page.evaluate(i => window.editTraining(i), id);
    check('Bearbeiten: Feld mit "12" vorbelegt', (await page.inputValue('#training-gewicht')) === '12');
    await page.fill('#training-gewicht', '');
    await clearWrites(page);
    await page.evaluate(() => window.saveTrainingEntry());
    await page.waitForTimeout(100);
    const we = (await writes(page, '/entries/')).map(w => w.data);
    check('Bearbeiten + leeren -> gleiche id, gewichtKg entfernt', we.length === 1 && we[0].id === id && !('gewichtKg' in we[0]), we[0]);
    check('Bearbeiten alter Eintrag ohne kg: payload ohne gewichtKg', await (async () => {
      await page.evaluate(() => window.editTraining('old1'));
      const v = await page.inputValue('#training-gewicht');
      await clearWrites(page);
      await page.evaluate(() => window.saveTrainingEntry());
      await page.waitForTimeout(100);
      const w = (await writes(page, '/entries/old1'))[0]?.data;
      return v === '' && w && !('gewichtKg' in w) && w.sets === '10-10' && w.notiz === 'alt 8kg';
    })());
    check('kein horizontaler Überlauf (360 px)', await page.evaluate(() => document.documentElement.scrollWidth <= 360));
    check('kein window.alert/confirm', (await page.evaluate(() => window.__NATIVE__)).length === 0);
    await page.close();
  }

  // ── 2. Plan-Editor: Kraft-Einheit + Zirkel-Übung ──
  {
    const page = await newPage({ mo: [KRAFT], do: [ZIRKEL] });
    await page.evaluate(() => { window.switchTab('training'); window.openPlanEditor(); });
    await page.waitForTimeout(100);
    await page.evaluate(() => document.querySelectorAll('#training-plan-container details').forEach(d => { d.open = true; }));
    const zIn = page.locator('.zirkel-gewicht-input').first();
    const kIn = page.locator('.plan-gewicht-input').first();
    check('Editor: Zirkel-Übung zeigt Planwert "12"', (await zIn.inputValue()) === '12');
    check('Editor: Kraft-Einheit kg-Feld leer', (await kIn.inputValue()) === '');
    await kIn.fill('abc');
    await clearWrites(page);
    await page.evaluate(() => window.planEditorSave());
    await page.waitForTimeout(100);
    check('Editor: ungültiges kg -> Hinweis, kein Write', (await writes(page, 'trainingplans')).length === 0 && (await toast(page)).includes(HINT), await toast(page));
    await kIn.fill('20');
    await zIn.fill('12,5');
    check('Editor 360 px: kein horizontaler Überlauf', await page.evaluate(() => document.documentElement.scrollWidth <= 360));
    await page.evaluate(() => { window.planEditorSave(); });
    await page.waitForSelector('#plan-scope-modal', { state: 'visible' });
    await page.click('#plan-scope-options button:has-text("Ab dieser Woche dauerhaft")');
    await page.waitForTimeout(150);
    const pw = (await writes(page, `trainingplans/${MON}`)).filter(w => w.type === 'set').pop()?.data;
    shown.plan = { mo: pw?.mo, do: pw?.do };
    check('Plan-Version: Kraft gewichtKg 20', pw?.mo?.[0]?.gewichtKg === 20, pw?.mo?.[0]);
    check('Plan-Version: Zirkel-Übung gewichtKg 12.5', pw?.do?.[0]?.uebungen?.[0]?.gewichtKg === 12.5, pw?.do?.[0]?.uebungen?.[0]);
    check('Plan-Version: keine Hilfsfelder (_gewichtKg*)', !JSON.stringify(pw).includes('_gewichtKg'));
    const txt = await page.evaluate(() => document.getElementById('training-plan-container').innerText);
    check('Plan-Ansicht: "3 × 12 Wdh · 20 kg"', txt.includes('3 × 12 Wdh · 20 kg'), txt.slice(0, 300));
    await page.close();
  }

  // ── 3. Abhaken (Kraft vorbelegt mit Planwert; Zirkel details[] = Planwert) ──
  {
    const page = await newPage({ mo: [{ ...KRAFT, gewichtKg: 20 }], do: [ZIRKEL] });
    await page.evaluate(() => window.switchTab('training'));
    await page.evaluate(() => window.openPlanComplete('2026-11-30', 'u_k'));
    check('Abhaken Kraft: kg mit Planwert 20 vorbelegt', (await page.inputValue('#plan-complete-gewicht')) === '20');
    await page.fill('#plan-complete-gewicht', '22,5');
    await clearWrites(page);
    await page.evaluate(() => window.savePlanComplete());
    await page.waitForTimeout(100);
    const wk = (await writes(page, '/entries/'))[0]?.data;
    check('Abhaken Kraft: Eintrag gewichtKg 22.5, source plan', wk?.gewichtKg === 22.5 && wk.source === 'plan', wk);
    await page.evaluate(() => window.openPlanComplete('2026-12-03', 'u_z'));
    check('Abhaken Zirkel: Liste zeigt "10× · 12 kg"', (await page.textContent('#plan-complete-zirkel-list')).includes('10× · 12 kg'));
    await clearWrites(page);
    await page.evaluate(() => window.savePlanComplete());
    await page.waitForTimeout(100);
    const wz = (await writes(page, '/entries/'))[0]?.data;
    shown.zirkelManual = { uebungen: wz?.uebungen, details: wz?.details };
    check('Abhaken Zirkel: uebungen[0].gewichtKg 12 + details[0].gewichtKg 12', wz?.uebungen?.[0]?.gewichtKg === 12 && wz?.details?.[0]?.gewichtKg === 12, shown.zirkelManual);
    await page.close();
  }

  // ── 4. Live-Zirkel-Timer: zeigt Planwert, details[].gewichtKg ──
  {
    const page = await newPage({ do: [ZIRKEL] });
    await page.evaluate(() => { window.switchTab('training'); window.openZirkelTimer('2026-12-03', 'u_z'); });
    await page.waitForTimeout(100);
    check('Timer-Intro zeigt "10× · 12 kg"', (await page.textContent('#zirkel-timer-modal')).includes('10× · 12 kg'));
    await page.evaluate(() => window.zirkelTimerBegin());
    await page.waitForTimeout(50);
    check('Timer läuft: Mitte "10 Wdh. · 12 kg"', (await page.textContent('#zirkel-timer-modal')).includes('10 Wdh. · 12 kg'));
    await page.clock.runFor(20000);
    await page.evaluate(() => window.zirkelTimerRepDone());
    await page.waitForTimeout(50);
    await clearWrites(page);
    await page.evaluate(() => window.saveZirkelTimer());
    await page.waitForTimeout(100);
    const wt = (await writes(page, '/entries/'))[0]?.data;
    shown.zirkelTimer = { details: wt?.details };
    check('Timer gespeichert: details[0].gewichtKg 12, uebungen[0].gewichtKg 12', wt?.details?.length === 1 && wt.details[0].gewichtKg === 12 && wt.uebungen[0].gewichtKg === 12, wt?.details);
    await page.close();
  }

  // ── 5. Workout-Builder "mit 12 kg" ──
  {
    const page = await newPage({ mo: [KRAFT] });
    await page.evaluate(() => { window.switchTab('training'); window.shiftPlanWeek(0); window.renderTrainingPlan(true); window.openWorkoutBuilder(); });
    const ai = { summary: 'Bizeps-Curls 3×12 mit 12 kg', changes: [
      { week: MON, op: 'update', day: 'Mo', unitId: 'u_k', unit: { typ: 'pushups', sets: '12-12-12', pauseSec: 60, gewichtKg: 12, notiz: 'KRAFT' } },
      { week: MON, op: 'add', day: 'Fr', unitId: null, unit: { typ: 'zirkel', runden: 2, pauseSec: 60, prepSec: 0, sideSwitchSec: 5, uebungen: [{ typ: 'pushups', variant: '', mode: 'reps', holdSec: 0, wdh: 12, pauseSec: 0, perSide: false, gewichtKg: '12,5' }], notiz: 'ZB' } } ],
      gueltigkeit: { [MON]: 'ab_dieser_woche' }, questions: [] };
    await page.evaluate(r => { window.__TEST_AI_RESPONSE__ = { content: [{ type: 'text', text: JSON.stringify(r) }], stop_reason: 'end_turn' }; }, ai);
    await page.fill('#workout-builder-text', 'Montag Bizeps-Curls 3×12 mit 12 kg');
    await page.evaluate(() => window.generateWorkoutBuilderSuggestion());
    await page.waitForTimeout(150);
    const sys = await page.evaluate(() => window.__TEST_AI_CALLS__[0].data.system);
    check('Builder-Prompt beschreibt gewichtKg', sys.includes('gewichtKg') && sys.includes('mit 12 kg'));
    const prev = await page.textContent('#workout-builder-preview');
    check('Builder-Vorschau zeigt "12 kg" (Kraft) und "12× · 12,5 kg" (Zirkel)', prev.includes('12-12-12 Wdh · 12 kg') && prev.includes('12× · 12,5 kg'), prev.replace(/\s+/g, ' ').slice(0, 400));
    await clearWrites(page);
    await page.click('#workout-builder-apply-btn');
    await page.waitForTimeout(150);
    const bw = (await writes(page, `trainingplans/${MON}`)).filter(w => w.type === 'set').pop()?.data;
    shown.builder = { mo: bw?.mo, fr: bw?.fr };
    check('Builder-Payload: Mo gewichtKg 12, Fr Zirkel-Übung gewichtKg 12.5', bw?.mo?.[0]?.gewichtKg === 12 && bw?.fr?.[0]?.uebungen?.[0]?.gewichtKg === 12.5, shown.builder);
    await page.close();
  }

  await browser.close();
  const allErrs = errs.flat();
  check('keine unbekannten Konsolenfehler', allErrs.length === 0, allErrs);
  if (process.env.SHOW) console.log(JSON.stringify(shown, null, 1));
  console.log(ok ? '\n060: alle Prüfungen grün' : '\n060: FEHLGESCHLAGEN');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
